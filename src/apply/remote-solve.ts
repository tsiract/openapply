import type { ElementHandle, Frame, Page } from "playwright";
import { openPage } from "./browser.js";
import { detectCaptcha } from "./captcha.js";
import { primaryKind, setCaptchaStatus } from "../captchas.js";

/**
 * Solving a challenge from the phone, without OpenApply ever solving it. The Mac's browser shows the challenge; this
 * module screenshots the viewport and hands the picture to the phone PWA (src/server/http.ts routes). The user taps
 * the cells they would click — or drags the slider, or types the text — on the phone, and every one of those taps comes
 * back here and is replayed as the *same* pointer or keyboard event in the Mac's browser at the same page coordinates.
 * OpenApply relays the user's own input; it never reads the challenge, guesses an answer, or forges a token.
 *
 * The screenshot captures composited pixels, so it includes Google's reCAPTCHA even though it renders in a
 * cross-origin iframe. Input events are not restricted by the same-origin policy, so a click at a page coordinate
 * lands in that iframe. Only the challenge itself is shot (not the whole screen); `crop` records where that picture
 * sits in the viewport, and the client works in fractions of it and maps a tap back through `crop`. Coordinates are
 * viewport CSS px, the same space as page.mouse.
 */

export type SolveMode = "point" | "text";

export interface SolveBox { x: number; y: number; width: number; height: number }

/** One capture of the browser, ready for the phone to tap on. */
export interface ChallengeShot {
  jobId: string;
  /** recaptcha | hcaptcha | turnstile | cloudflare | other. */
  kind: string;
  url: string;
  /** point: tap cells / drag a slider. text: type the answer. */
  mode: SolveMode;
  /** base64 JPEG of just the challenge, as it looks right now. */
  image: string;
  mediaType: "image/jpeg";
  /** The viewport in CSS px, for reference; taps map through `crop`, not this. */
  viewport: { width: number; height: number };
  /** Where the picture sits in the viewport: a tap at fraction (fx, fy) maps to
   *  (crop.x + fx * crop.width, crop.y + fy * crop.height). It is the whole viewport for a whole-page wall. */
  crop: SolveBox;
  /** One line telling the user what to do. */
  hint: string;
}

/** The user's own input, in viewport CSS px. */
export type SolveAction =
  | { kind: "click"; x: number; y: number }
  | { kind: "move"; x: number; y: number }
  | { kind: "drag"; x1: number; y1: number; x2: number; y2: number }
  | { kind: "text"; value: string }
  | { kind: "verify" };

export interface SolveResult {
  /** Whether an interactive challenge is still on the page after replaying the actions. */
  interactive: boolean;
  /** True when the challenge is gone: the revisit list is marked solved. */
  cleared: boolean;
  kind: string;
  kinds: string[];
  mode: SolveMode;
}

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const point = (v: Record<string, unknown>): boolean => num(v.x) && num(v.y);

/** Check the phone's payload before a browser is touched. A bad shape is a 400, not a 409. */
export function validateActions(raw: unknown): SolveAction[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new Error("actions must be a non-empty array");
  if (raw.length > 64) throw new Error("too many actions in one request (max 64)");
  return raw.map((a, i) => {
    const at = `action ${i + 1}`;
    if (!a || typeof a !== "object") throw new Error(`${at} is not an object`);
    const o = a as Record<string, unknown>;
    switch (o.kind) {
      case "click": case "move":
        if (!point(o)) throw new Error(`${at} (${o.kind}) needs numeric x and y`);
        return { kind: o.kind, x: o.x as number, y: o.y as number };
      case "drag":
        if (!num(o.x1) || !num(o.y1) || !num(o.x2) || !num(o.y2)) throw new Error(`${at} (drag) needs numeric x1, y1, x2 and y2`);
        return { kind: "drag", x1: o.x1, y1: o.y1, x2: o.x2, y2: o.y2 };
      case "text":
        if (typeof o.value !== "string" || !o.value.trim()) throw new Error(`${at} (text) needs a non-empty value`);
        return { kind: "text", value: o.value };
      case "verify":
        return { kind: "verify" };
      default:
        throw new Error(`${at} has an unknown kind (expected click, move, drag, text or verify)`);
    }
  });
}

// ---- replay: the slice of Playwright the actions need, so it is testable without a browser ----

interface SolveLocator { count(): Promise<number>; fill(value: string): Promise<unknown>; click(options?: { timeout?: number }): Promise<unknown> }
export interface SolveFrame { locator(selector: string): { first(): SolveLocator } }
export interface SolvePage {
  bringToFront(): Promise<unknown>;
  mouse: {
    move(x: number, y: number, options?: { steps?: number }): Promise<unknown>;
    click(x: number, y: number): Promise<unknown>;
    down(): Promise<unknown>;
    up(): Promise<unknown>;
  };
  keyboard: { type(text: string): Promise<unknown> };
}

const TEXT_SELECTORS = ['input[type="text"]', 'input[type="email"]', 'input[type="tel"]', "textarea", '[contenteditable="true"]'];
const VERIFY_SELECTORS = ["#recaptcha-verify-button", 'button[type="submit"]', ".rc-button-default", ".button-submit",
  'button:has-text("Verify")', 'button:has-text("Next")', 'button:has-text("Submit")'];

/** Replay the user's taps/drags/typing into the browser. The only input that ever lands is the user's own. */
export async function applyActionsToPage(page: SolvePage, actions: SolveAction[], frame?: SolveFrame): Promise<void> {
  await page.bringToFront().catch(() => {});
  for (const a of actions) {
    switch (a.kind) {
      case "click": await page.mouse.click(a.x, a.y); break;
      case "move": await page.mouse.move(a.x, a.y); break;
      case "drag":
        await page.mouse.move(a.x1, a.y1);
        await page.mouse.down();
        await page.mouse.move(a.x2, a.y2, { steps: 15 });
        await page.mouse.up();
        break;
      case "text": await typeText(page, a.value, frame); break;
      case "verify": await clickFirst(frame, VERIFY_SELECTORS); break;
    }
  }
}

async function typeText(page: SolvePage, value: string, frame?: SolveFrame): Promise<void> {
  if (frame) for (const sel of TEXT_SELECTORS) {
    const l = frame.locator(sel).first();
    if (await l.count().catch(() => 0)) { await l.fill(value); return; }
  }
  // Nothing typed-into in the challenge iframe (or no frame): let the focused element take the keystrokes.
  await page.keyboard.type(value);
}

async function clickFirst(frame: SolveFrame | undefined, selectors: string[]): Promise<boolean> {
  if (!frame) return false;
  for (const sel of selectors) {
    const l = frame.locator(sel).first();
    if (await l.count().catch(() => 0)) { await l.click({ timeout: 4000 }).catch(() => {}); return true; }
  }
  return false;
}

// ---- the challenge on the page ----

const FRAME_RULES: Array<[string, RegExp]> = [
  ["recaptcha", /recaptcha\/(api2|enterprise)\/(anchor|bframe)|google\.com\/recaptcha|recaptcha\.net\/recaptcha/],
  ["hcaptcha", /hcaptcha\.com/],
  ["turnstile", /challenges\.cloudflare\.com/],
];

interface ChallengeTarget { element: ElementHandle | null; frame?: SolveFrame; mode: SolveMode }

/**
 * The interactive challenge's iframe, its frame (for typing/verify), and whether it takes text. The bframe — the
 * actual grid — outranks the anchor checkbox; among equals the biggest wins. A whole-page wall (Cloudflare) has no
 * iframe, so the target is empty and the user simply taps somewhere on the picture.
 */
async function locateChallenge(page: Page): Promise<ChallengeTarget> {
  let best: { element: ElementHandle; frame: Frame; rank: number } | undefined;
  for (const frame of page.frames()) {
    const element = await frame.frameElement().catch(() => null);
    if (!element) continue; // the main frame has no iframe element
    const src = (await element.getAttribute("src").catch(() => null)) ?? "";
    if (!FRAME_RULES.some(([, re]) => re.test(src))) continue;
    if (/[?&]size=invisible/.test(src)) continue; // a background/invisible check has nothing to tap
    const rect = await element.boundingBox().catch(() => null);
    if (!rect || rect.width < 30 || rect.height < 30) continue; // hidden or collapsed
    const rank = (/bframe/.test(src) ? 1e9 : 0) + rect.width * rect.height;
    if (!best || rank > best.rank) best = { element, frame, rank };
  }
  if (!best) return { element: null, mode: "point" };
  const hasText = await best.frame.evaluate(() => !!document.querySelector('input[type="text"], input[type="email"], input[type="tel"], textarea, [contenteditable="true"]')).catch(() => false);
  return { element: best.element, frame: best.frame as unknown as SolveFrame, mode: hasText ? "text" : "point" };
}

/** The hint the phone shows above the picture. */
function hintFor(mode: SolveMode): string {
  return mode === "text"
    ? "Type what the challenge asks for, then send. OpenApply types it into your Mac's browser for you."
    : "Tap the cells you would click — or drag the slider — on your Mac. OpenApply replays the same clicks there.";
}

/**
 * Screenshot the browser for the phone. Throws with a plain message when no page is open or no challenge is up,
 * so the card can say why and offer to reopen the form.
 */
export async function captureChallenge(jobId: string): Promise<ChallengeShot> {
  const page = openPage(jobId);
  if (!page) throw new Error("No browser is open for this job. Reopen the form, then try again.");
  const state = await detectCaptcha(page);
  if (!state.interactive) throw new Error("No interactive challenge is on the page right now.");
  const viewport = page.viewportSize() ?? await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight })).catch(() => ({ width: 1280, height: 900 }));
  const target = await locateChallenge(page);
  // Shoot just the challenge, not the whole screen: the phone shows a picture of the widget alone, and a tap on it
  // maps back into the viewport through `crop`. `element.screenshot` composites cross-origin iframes like the rest.
  let shot: Buffer | undefined;
  let crop: SolveBox = { x: 0, y: 0, width: viewport.width, height: viewport.height };
  if (target.element) {
    await target.element.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
    const rect = await target.element.boundingBox().catch(() => null);
    if (rect && rect.width >= 1 && rect.height >= 1) {
      const elShot = await target.element.screenshot({ type: "jpeg", quality: 80 }).catch(() => undefined);
      if (elShot) { shot = elShot; crop = { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) }; }
    }
  }
  // A whole-page wall (Cloudflare) has no iframe to shoot, so the picture is the viewport itself.
  if (!shot) shot = await page.screenshot({ type: "jpeg", quality: 80 }).catch(() => undefined);
  if (!shot) throw new Error("The browser did not return a screenshot. Is its window still open?");
  try { setCaptchaStatus(jobId, "solving"); } catch { /* not in the revisit list: still solvable */ }
  return {
    jobId, kind: primaryKind(state.kinds), url: page.url(), mode: target.mode,
    image: shot.toString("base64"), mediaType: "image/jpeg", viewport, crop, hint: hintFor(target.mode),
  };
}

/**
 * Replay the phone's actions, then read the page again. When the challenge is gone the revisit list is marked solved.
 * A tap that clears one reCAPTCHA grid round usually reveals the next, so the phone calls capture again and the user
 * keeps going until `cleared`.
 */
export async function applySolveActions(jobId: string, rawActions: unknown): Promise<SolveResult> {
  const page = openPage(jobId);
  if (!page) throw new Error("No browser is open for this job. Reopen the form, then try again.");
  const actions = validateActions(rawActions);
  const pre = await detectCaptcha(page);
  const target = pre.interactive ? await locateChallenge(page) : undefined;
  await applyActionsToPage(page, actions, target?.frame);
  await page.waitForTimeout(600); // let the widget paint the result before it is read again
  const state = await detectCaptcha(page);
  const cleared = !state.interactive;
  if (cleared) { try { setCaptchaStatus(jobId, "solved"); } catch { /* not in the revisit list */ } }
  return { interactive: state.interactive, cleared, kind: primaryKind(state.kinds), kinds: state.kinds, mode: target?.mode ?? "point" };
}
