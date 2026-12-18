import { createServer as createHttpServer, type IncomingMessage, type Server as HttpServer, type ServerResponse } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import type { AddressInfo } from "node:net";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { networkInterfaces, tmpdir } from "node:os";
import { readFile } from "node:fs/promises";
import { basename, extname, join, resolve, sep } from "node:path";
import { getJobFull } from "../details.js";
import { addEvent, getApplication, getJob, jobStats, kvGet, kvSet, listApplications, listEvents, searchJobs } from "../db.js";
import { packPath, paths, pkgRoot } from "../paths.js";
import { approve, currentFill, describeEvent, pipeline, saveJob, updateStatus, voidFill } from "../track.js";
import { getRun, startDraft, startFill, startSubmit, startWhyUs, type RunDeps } from "../runs.js";
import { isWhyUs, whyUsQuestions } from "../whyus-check.js";
import { norm } from "../apply/fieldmap.js";
import { exclusive } from "../lock.js";
import { autoSyncRunning } from "../autosync.js";
import { postingAge, type PostingAge } from "../age.js";
import { loadPack, packOpenTodos, packProblems, packTodos, pipelineTodos } from "../tailor.js";
import { recordVoice } from "../voice.js";
import type { Outreach } from "../types.js";
import { findEverywhere } from "../find.js";
import { focusedSearch, type FocusSort } from "../focus.js";
import { euTags } from "../eu.js";
import { levelAbove, matchScores, placeNames, readPlace, relevanceWeight } from "../search.js";
import { appliedRows, assertNotDuplicate, DuplicateApplicationError, priorFields } from "../prior.js";
import { companyWebsite } from "../website.js";
import { loadResume } from "../profile.js";
import { loadStrategy } from "../strategy.js";
import { listCaptchas, pendingCaptchas, setCaptchaStatus, type CaptchaStatus } from "../captchas.js";
import { listSubscriptions, pushStatus, sendPush, setPushEnabled, subscribePush, unsubscribePush } from "../pwa.js";
import { ask, askConfig, askConfigView, askOutreach, askStatus, applyMode, clearAskThread, compactMessages, loadAskThread, panelDraft, saveAskConfig, saveAskThread, saveFileConfig, askStrategy, validateMessages, validateThread, type AskDeps, type AskEvent, type AskMessage } from "../ask.js";
import type { ApplicationStatus, Job, JobFilters } from "../types.js";

export interface ServerOptions {
  /** Static dashboard directory (default: <pkgRoot>/ui). */
  uiDir?: string;
  /** Module loader, overridable in tests to simulate missing modules. */
  importer?: (name: string) => Promise<any>;
  /** Spawn and engine stand-ins for the draft/fill runs (tests). */
  runDeps?: RunDeps;
  /** Provider stand-ins for the Ask panel (tests). */
  askDeps?: AskDeps;
  /**
   * Extra Host names the dashboard accepts, on top of 127.0.0.1 and localhost. A phone on the same Tailnet reaches
   * the server by its tailnet name, which the DNS-rebinding guard would otherwise refuse. Give a bare host
   * ("myhost.tailnet.ts.net") or host:port. OPENAPPLY_ALLOW_HOSTS (comma-separated) does the same.
   */
  allowHosts?: string[];
}

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const notReady = () => new HttpError(503, "module not ready");

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".pdf": "application/pdf",
  ".json": "application/json; charset=utf-8", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
};
const PACK_FILES = new Set(["resume.pdf", "cover-letter.pdf", "pack.json"]);
const MAX_BODY = 1_000_000;
/** A resume upload: up to 5 MB of file, sent base64 in JSON (a third larger). */
const MAX_RESUME = 5_000_000;
const RESUME_TYPES = new Set([".pdf", ".docx", ".tex", ".md", ".txt", ".json"]);

let syncing = false;
let lastReport: unknown;
let lastSyncError: string | undefined;

/** A job row for the dashboard: description cut to 400 characters, plus the server's posting age (the UI only renders it). */
const trunc = (j: Job): Job & { age: PostingAge } => ({ ...j, description: j.description.length > 400 ? j.description.slice(0, 400) : j.description, age: postingAge(j) });

function send(res: ServerResponse, status: number, body: unknown): void {
  const data = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(data);
}

async function readBody(req: IncomingMessage, max = MAX_BODY): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > max) throw new HttpError(413, "Body too large");
    chunks.push(c as Buffer);
  }
  if (!size) return {};
  let body: unknown;
  try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw new HttpError(400, "Body must be valid JSON"); }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "Body must be a JSON object");
  return body;
}

function num(q: URLSearchParams, key: string): number | undefined {
  const v = q.get(key);
  if (v === null || v === "") return undefined;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0) throw new HttpError(400, `${key} must be a non-negative integer`);
  return n;
}

/** RFC 6266: an ASCII-safe filename plus the exact name as RFC 5987 UTF-8, so any name is a valid header. */
function contentDisposition(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]|["\\]/g, "_");
  const utf8 = encodeURIComponent(name).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `inline; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}

/**
 * The file a /files/packs request may read: the fixed names plus the PDFs pack.json points to (a pack saved
 * with resume_pdf keeps the user's file name). Plain names only, never '.', '..' or a path, and inside the folder.
 */
export async function packFile(jobId: string, name: string): Promise<string | undefined> {
  const dir = resolve(packPath(jobId));
  const allowed = new Set(PACK_FILES);
  try {
    const pack = JSON.parse(await readFile(join(dir, "pack.json"), "utf8"));
    for (const p of [pack.resumePdf, pack.coverLetterPdf]) if (typeof p === "string" && p) allowed.add(basename(p));
  } catch { /* no pack.json: fixed names only */ }
  if (!name || !allowed.has(name) || name === "." || name === ".." || /[/\\\0]/.test(name)) return undefined;
  const file = resolve(dir, name);
  return file.startsWith(dir + sep) ? file : undefined;
}

async function sendFile(res: ServerResponse, file: string, disposition = false): Promise<void> {
  if (!existsSync(file) || !statSync(file).isFile()) throw new HttpError(404, "Not found");
  const headers: Record<string, string> = {
    "content-type": TYPES[extname(file).toLowerCase()] ?? "application/octet-stream",
    "x-content-type-options": "nosniff",
  };
  if (disposition) headers["content-disposition"] = contentDisposition(basename(file));
  // the dashboard's own files are re-checked on every load, so a restart after an update is picked up at once
  else headers["cache-control"] = "no-cache";
  res.writeHead(200, headers);
  res.end(await readFile(file));
}

function askMessages(body: { messages?: unknown }): AskMessage[] {
  try { return validateMessages(body.messages); } catch (e) { throw new HttpError(400, (e as Error).message); }
}

/**
 * Stream an Ask reply as JSON lines ({"text"} chunks, then {"done":true} or {"error"}). Nothing is saved.
 * Closing the request stops the model.
 */

/**
 * What a dashboard change to an outreach row teaches Ask about how the user writes: a draft they rewrote (not one
 * Ask wrote and they saved as is) and a message they marked sent.
 */
function learnOutreach(before: Outreach | undefined, after: Outreach, patch: { message?: unknown; status?: unknown; nudge?: unknown; followedUp?: unknown }, source: unknown): void {
  if (!before) return;
  const about = `${before.channel} to ${before.person}${before.role ? ` (${before.role})` : ""} at ${before.company}`;
  // a nudge the user rewrote by hand, and a nudge they sent, teach the same voice as a first message
  if (typeof patch.nudge === "string" && patch.nudge.trim() && source !== "ask" && patch.nudge.trim() !== (before.nudge ?? "").trim()) {
    recordVoice({ kind: "outreach", ref: `${before.id}:nudge${before.followUps + 1}`, about: `nudge, ${about}`, before: before.nudge, after: patch.nudge, how: "edited" });
  }
  const sentNudge = patch.followedUp ? after.nudgesSent?.at(-1) : undefined;
  if (sentNudge?.text) recordVoice({ kind: "outreach", ref: `${before.id}:nudge${sentNudge.n}`, about: `nudge, ${about}`, after: sentNudge.text, how: "sent" });
  if (typeof patch.message === "string" && source !== "ask" && patch.message.trim() !== (before.message ?? "").trim()) {
    recordVoice({ kind: "outreach", ref: String(before.id), about, before: before.message, after: patch.message, how: "edited" });
  }
  if (patch.status === "sent" && before.status === "draft" && after.message) {
    recordVoice({ kind: "outreach", ref: String(before.id), about, after: after.message, how: "sent" });
  }
}
async function streamAsk(res: ServerResponse, deps: AskDeps | undefined, run: (signal: AbortSignal, onEvent: (e: AskEvent) => void) => AsyncIterable<string | object>): Promise<void> {
  const status = askStatus(deps);
  if (!status.available) throw new HttpError(503, status.reason ?? "Ask is not set up");
  const abort = new AbortController();
  res.on("close", () => abort.abort());
  res.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" });
  const line = (o: object) => { res.write(JSON.stringify(o) + "\n"); };
  try {
    // a plain string is reply text; an object is an event of its own (a tool-call status, a token count, the voice
    // panel's progress and its final reply). The provider raises them through onEvent, off the text stream.
    for await (const ev of run(abort.signal, e => line(e))) line(typeof ev === "string" ? { text: ev } : ev);
    line({ done: true });
  } catch (e) {
    if (!abort.signal.aborted) line({ error: e instanceof Error ? e.message : String(e) });
  }
  res.end();
}

/** Why a fill stopped, in one plain line with what to do, keyed on the submit step's own wording (apply/engine.ts). */
const STOP_REASONS: [RegExp, string][] = [
  [/Could not click submit/i, "The Submit button could not be clicked. Open the form and submit it yourself, or re-fill."],
  [/form did not submit\. Errors shown/i, "The form showed errors and did not submit. Open it, fix the marked fields and submit, or re-fill."],
  [/No confirmation seen/i, "No confirmation appeared after Submit. Check the open form before retrying: it may have gone in."],
  [/normal browser/i, "The site turned away the automated window. Apply in your normal browser, then mark it submitted."],
  [/CAPTCHA/i, "A CAPTCHA is on the form. Complete it and submit in the open browser window."],
];

export async function startServer(
  port = 4646, opts: ServerOptions = {},
): Promise<{ url: string; lan: string[]; port: number; close(): Promise<void> }> {
  const uiDir = resolve(opts.uiDir ?? join(pkgRoot, "ui"));
  const BUILD = new Date().toISOString();
  const load = opts.importer ?? ((name: string) => import(name));
  let actualPort = port;
  // Where the dashboard listens: loopback by default, else OPENAPPLY_BIND (e.g. 0.0.0.0 for the LAN).
  const bind = (process.env.OPENAPPLY_BIND ?? "").trim() || "127.0.0.1";
  // TLS is opt-in: give both a PEM cert and its key and the dashboard serves https itself (the README's Tailscale
  // section shows `tailscale cert`, whose output files are exactly these). Empty means plain http.
  const tlsCert = (process.env.OPENAPPLY_TLS_CERT ?? "").trim();
  const tlsKey = (process.env.OPENAPPLY_TLS_KEY ?? "").trim();
  const tls = tlsCert !== "" && tlsKey !== "";

  /** Dynamic import of a sibling module; any failure means "not ready". */
  async function mod(name: string): Promise<any> {
    try { return await load(`../${name}.js`); } catch { throw notReady(); }
  }
  async function fn<T extends (...a: any[]) => any>(name: string, exp: string): Promise<T> {
    const f = (await mod(name))?.[exp];
    if (typeof f !== "function") throw notReady();
    return f as T;
  }

  /** Propose lessons from one change, off the request: a model call that never blocks or fails the user's save. */
  function learnLessons(change: { about: string; before?: string | null; after?: string | null; reason?: string | null }): void {
    if (!askStatus(opts.askDeps).available) return;
    fn("voice-panel", "proposeLessons").then(f => f(change, opts.askDeps)).catch(() => { /* a proposal can wait for the next edit */ });
  }

  /**
   * Whether this process holds the job's filled form, so an Approve here presses Submit (engine.canSubmit). A submit
   * running here counts as held: its ticket is spent but this process is pressing Submit. An engine (or playwright)
   * that won't load holds nothing, and job detail and pipeline still answer.
   */
  async function holds(): Promise<(jobId: string) => boolean> {
    let has = opts.runDeps?.hasPage;
    if (!has) {
      try { has = (await load("../apply/engine.js")).canSubmit; } catch { /* no engine: nothing held */ }
    }
    const page = typeof has === "function" ? has : () => false;
    return jobId => { const r = getRun(jobId); return (r?.kind === "submit" && (r.state === "queued" || r.state === "running")) || page(jobId); };
  }

  /** Why a needs-you application stopped: its latest submit outcome event (engine finish), as the job's history words it. */
  function stopReason(jobId: string): { reason?: string; reasonDetail?: string } {
    const e = listEvents(jobId).find(x => ["failed", "needs_human", "verification_failed", "captcha"].includes(x.kind));
    if (!e) return {};
    const raw = describeEvent(e);
    const plain = STOP_REASONS.find(([re]) => re.test(raw))?.[1];
    return { reason: plain ?? (raw.length > 160 ? raw.slice(0, 159) + "…" : raw), reasonDetail: raw };
  }

  /** The fill browser's DevTools port answers (fills and held forms live there). One probe per 10 s at most. */
  let browserProbe: { at: number; result: Promise<{ up: boolean; port: number }> } | undefined;
  function fillBrowser(): Promise<{ up: boolean; port: number }> {
    if (browserProbe && Date.now() - browserProbe.at < 10_000) return browserProbe.result;
    const port = Number(process.env.OPENAPPLY_CDP_PORT) || 9333;
    const result = fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1500) })
      .then(r => { r.body?.cancel().catch(() => {}); return { up: r.ok, port }; }, () => ({ up: false, port }));
    browserProbe = { at: Date.now(), result };
    return result;
  }

  // The bind address (OPENAPPLY_BIND; loopback by default) and the extra hostnames the dashboard answers on.
  // OPENAPPLY_ALLOWED_HOSTS (comma-separated; "*" accepts any) is the env form; --allow-host / OPENAPPLY_ALLOW_HOSTS
  // adds a phone's tailnet name the same way, so it reaches the dashboard over the Tailnet. A preview/LAN/proxy URL
  // sends its own Host header, which the loopback default would reject: list it here (or bind off loopback) to let it
  // through. Every other Host is refused, which keeps the DNS-rebinding guard intact (evil.example stays 403).
  const loopbackBind = bind === "127.0.0.1" || bind === "localhost" || bind === "::1";
  const extraHosts = [
    ...(process.env.OPENAPPLY_ALLOWED_HOSTS ?? "").split(","),
    ...(opts.allowHosts ?? (process.env.OPENAPPLY_ALLOW_HOSTS ?? "").split(",")),
  ].map(s => s.trim().toLowerCase()).filter(Boolean);
  const anyHost = extraHosts.includes("*") || !loopbackBind; // a non-loopback bind is itself an opt-in to outside hosts
  const hostOk = (host?: string): boolean => {
    if (!host) return true; // an HTTP/1.0 client with no Host header: nothing to rebind against
    if (anyHost) return true;
    const h = host.toLowerCase();
    if (h === `127.0.0.1:${actualPort}` || h === `localhost:${actualPort}` || h === `[::1]:${actualPort}`) return true;
    return extraHosts.some(e => e === h || e === h.split(":")[0]);
  };
  const originOk = (origin: string): boolean => {
    try { const u = new URL(origin); return /^https?:$/.test(u.protocol) && hostOk(u.host); } catch { return false; }
  };

  function guard(req: IncomingMessage, mutating: boolean): void {
    if (!hostOk(req.headers.host)) throw new HttpError(403, "Bad Host header");
    if (!mutating) return;
    const origin = req.headers.origin;
    if (origin && !originOk(origin)) throw new HttpError(403, "Cross-origin request blocked");
    if (req.headers["x-openapply"] !== "1") throw new HttpError(403, "Missing X-OpenApply header");
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = req.method ?? "GET";
    const url = new URL(req.url ?? "/", "http://localhost");
    const mutating = method !== "GET" && method !== "HEAD";
    guard(req, mutating);

    let segs: string[];
    try { segs = url.pathname.split("/").filter(Boolean).map(decodeURIComponent); }
    catch { throw new HttpError(400, "Malformed URL encoding"); }
    const q = url.searchParams;
    const [a, b, c, d] = segs;

    if (a === "api") {
      // ---- stats / pipeline ----
      if (method === "GET" && b === "stats" && !c) {
        let profile: unknown = null;
        try { profile = (await fn("profile", "profileStatus"))(); } catch { /* module not ready: stats still work */ }
        return send(res, 200, { jobs: jobStats(), profile, pipeline: pipeline().counts });
      }
      // What setup still needs (the same answer get_started gives an agent) and how to connect one: Today's "Get set up" list.
      if (method === "GET" && b === "setup" && !c) {
        const setup = await mod("setup");
        return send(res, 200, { ...setup.setupStatus(), agent: setup.agentSetup() });
      }
      if (method === "GET" && b === "pipeline" && !c) {
        const p = pipeline();
        const rows = appliedRows();
        const held = await holds();
        // Open answers per saved or drafted pack, the list /api/todos shows (pipelineTodos), so a row offers Fill only when ready.
        const open = pipelineTodos();
        const todos = (a: (typeof p.items)[number]) => open.get(a.jobId)?.todos.length;
        // Each role's match score, so the page can sort by it.
        const scores = matchScores(p.items.flatMap(a => (a.job ? [a.job] : [])));
        return send(res, 200, { ...p, items: p.items.map(a => ({ ...a, ...(a.job ? { job: trunc(a.job), score: scores.get(a.job.id) } : {}), run: getRun(a.jobId), held: held(a.jobId), todos: todos(a), ...(a.status === "needs_human" ? stopReason(a.jobId) : {}), ...(a.job ? priorFields(a.job, rows) : {}) })) });
      }
      // One search across people, lead companies, applications, answers, history and the roles index (Cmd+K). Read-only.
      if (method === "GET" && b === "find" && !c) return send(res, 200, findEverywhere(q.get("q") ?? ""));
      if (method === "GET" && b === "browser" && !c) return send(res, 200, await fillBrowser());
      // Whether the Ask panel has a model to talk to, and where a question would be sent. Never the key.
      if (method === "GET" && b === "ask" && !c) return send(res, 200, askStatus(opts.askDeps));
      // The dashboard's AI settings: which provider answers and what is installed (GET), and setting them from the UI
      // (PUT) by writing ~/.openapply/ask.json. The saved API key is never sent back, only whether one is on file.
      if (b === "ask" && c === "config") {
        if (method === "GET") return send(res, 200, askConfigView(opts.askDeps));
        if (method === "PUT") {
          const body = await readBody(req);
          try { return send(res, 200, saveAskConfig(body, opts.askDeps)); }
          catch (e) { throw new HttpError(400, (e as Error).message); }
        }
        throw new HttpError(405, "Use GET or PUT on /api/ask/config");
      }
      // A saved Ask thread: the turns the panel keeps between visits, keyed by the client ("job:<id>", "strategy:<co>",
      // "outreach:<id>", "nudge:<id>"). Local only. GET reads it, PUT writes it, DELETE forgets it.
      if (b === "ask" && c === "thread") {
        const key = q.get("key") ?? "";
        if (method === "GET") {
          if (!key) throw new HttpError(400, "key is required");
          return send(res, 200, { session: loadAskThread(key) ?? null });
        }
        if (method === "PUT") {
          const body = await readBody(req);
          const k = typeof body.key === "string" ? body.key.trim() : "";
          if (!k) throw new HttpError(400, "key is required");
          let messages: AskMessage[];
          try { messages = validateThread(body.messages); } catch (e) { throw new HttpError(400, (e as Error).message); }
          return send(res, 200, { session: saveAskThread(k, messages) });
        }
        if (method === "DELETE") {
          if (!key) throw new HttpError(400, "key is required");
          clearAskThread(key);
          return send(res, 200, { ok: true });
        }
        throw new HttpError(405, "Use GET, PUT or DELETE on /api/ask/thread");
      }
      // Fold a long thread's older turns into a summary, keeping the recent turns as written — the standard /compact.
      // Read-only: it answers with the compacted messages, and the client stores them in the thread's place.
      if (method === "POST" && b === "ask" && c === "compact") {
        const body = await readBody(req);
        let messages: AskMessage[];
        try { messages = validateThread(body.messages); } catch (e) { throw new HttpError(400, (e as Error).message); }
        const { config, reason } = askConfig(opts.askDeps);
        if (!config) throw new HttpError(503, reason ?? "Ask is not set up");
        return send(res, 200, { messages: await compactMessages(messages, config, opts.askDeps) });
      }
      // How OpenApply applies (ask.json applyMode), edited by the Settings page. GET reads, PUT writes that one key.
      if (method === "GET" && b === "settings" && !c) return send(res, 200, { applyMode: applyMode() });
      if (method === "PUT" && b === "settings" && !c) {
        const body = await readBody(req);
        if (body.applyMode !== "direct" && body.applyMode !== "all") throw new HttpError(400, 'applyMode must be "direct" or "all"');
        saveFileConfig({ applyMode: body.applyMode });
        return send(res, 200, { applyMode: applyMode() });
      }
      // Phone push (src/pwa.ts): the Settings card's state, and the phone's own subscribe/unsubscribe. Off until the
      // user turns it on; a `true` here never sends on its own — only a run that needs the user pushes.
      if (method === "GET" && b === "push" && !c) return send(res, 200, pushStatus());
      if (method === "PUT" && b === "push" && !c) {
        const body = await readBody(req);
        if (typeof body.enabled !== "boolean") throw new HttpError(400, "enabled must be true or false");
        return send(res, 200, { ...pushStatus(), enabled: setPushEnabled(body.enabled) });
      }
      if (method === "POST" && b === "push" && c === "subscribe" && !d) {
        const body = await readBody(req);
        const sub = body?.subscription ?? body;
        const keys = sub?.keys;
        if (typeof sub?.endpoint !== "string" || typeof keys?.p256dh !== "string" || typeof keys?.auth !== "string") {
          throw new HttpError(400, "a subscription with an endpoint, p256dh and auth is required");
        }
        subscribePush({ endpoint: sub.endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth }, createdAt: new Date().toISOString(), ...(typeof body.label === "string" ? { label: body.label } : {}) });
        return send(res, 200, { subscribed: true, subscriptions: listSubscriptions().length });
      }
      if (method === "POST" && b === "push" && c === "unsubscribe" && !d) {
        const body = await readBody(req);
        if (typeof body?.endpoint !== "string") throw new HttpError(400, "endpoint is required");
        return send(res, 200, { unsubscribed: true, subscriptions: unsubscribePush(body.endpoint) });
      }
      // Send one now, so the Settings page can prove the phone is set up.
      if (method === "POST" && b === "push" && c === "test" && !d) {
        return send(res, 200, await sendPush({ title: "OpenApply", body: "Test notification — your phone is set up.", url: "/#/settings", tag: "test" }));
      }
      // CAPTCHAs met while applying: the revisit list. OpenApply never solves one; the user clears it (visible browser
      // or the phone PWA). GET reads, POST :jobId sets the status, POST :jobId/reopen brings the form back up.
      if (method === "GET" && b === "captchas" && !c) {
        const status = q.get("status");
        if (status && !["pending", "solving", "solved", "skipped"].includes(status)) throw new HttpError(400, "status must be pending, solving, solved or skipped");
        return send(res, 200, { pending: pendingCaptchas(), captchas: listCaptchas((status as CaptchaStatus) || undefined) });
      }
      if (method === "POST" && b === "captchas" && c && d === "reopen") {
        const inspectForm = await fn<(id: string) => Promise<unknown>>("apply/engine", "inspectForm");
        try { setCaptchaStatus(c, "solving"); } catch { throw new HttpError(404, `No captcha recorded for ${c}.`); }
        try { return send(res, 200, { reopened: true, inspection: await inspectForm(c) }); }
        catch (e) { throw new HttpError(409, e instanceof Error ? e.message : String(e)); }
      }
      // Solve the challenge from the phone PWA (src/apply/remote-solve.ts): GET a screenshot of the Mac's browser to
      // tap on, POST the taps back. Every click replayed in the Mac's browser is one the user made on the phone;
      // OpenApply never reads the challenge or answers it. A 409 carries the plain reason (no page open, nothing up).
      if (method === "GET" && b === "captchas" && c && d === "challenge") {
        const capture = await fn<(id: string) => Promise<unknown>>("apply/remote-solve", "captureChallenge");
        try { return send(res, 200, { challenge: await capture(c) }); }
        catch (e) { throw new HttpError(409, e instanceof Error ? e.message : String(e)); }
      }
      if (method === "POST" && b === "captchas" && c && d === "solve") {
        const body = await readBody(req);
        const validate = await fn<(a: unknown) => unknown>("apply/remote-solve", "validateActions");
        let actions: unknown;
        try { actions = validate(body?.actions); } catch (e) { throw new HttpError(400, e instanceof Error ? e.message : String(e)); }
        const apply = await fn<(id: string, a: unknown) => Promise<unknown>>("apply/remote-solve", "applySolveActions");
        try { return send(res, 200, await apply(c, actions)); }
        catch (e) { throw new HttpError(409, e instanceof Error ? e.message : String(e)); }
      }
      if (method === "POST" && b === "captchas" && c && !d) {
        const body = await readBody(req);
        if (!["pending", "solving", "solved", "skipped"].includes(body.status)) throw new HttpError(400, "status must be pending, solving, solved or skipped");
        try { return send(res, 200, setCaptchaStatus(c, body.status as CaptchaStatus)); }
        catch (e) { throw new HttpError(404, e instanceof Error ? e.message : String(e)); }
      }
      // A question about one strategy card (a lead company in strategy.json), streamed like a job's. Read-only.
      if (method === "POST" && b === "strategy" && c === "ask" && !d) {
        const body = await readBody(req);
        if (typeof body.company !== "string" || !body.company.trim()) throw new HttpError(400, "company is required");
        const messages = askMessages(body);
        const { config } = loadStrategy();
        if (!config.companies.some(x => x.company.trim().toLowerCase() === body.company.trim().toLowerCase())) throw new HttpError(404, `${body.company} is not a company in strategy.json`);
        return streamAsk(res, opts.askDeps, (signal, onEvent) => askStrategy(body.company, messages, { signal, onEvent }, opts.askDeps));
      }
      // Every question the user still has to answer before a saved or drafted pack can be filled, one entry per
      // question text across packs. Answers are saved through PUT /api/jobs/:id/pack, so the checks run again.
      if (method === "GET" && b === "todos" && !c) {
        const todoTopic = await fn<(q: string) => { topic: string; heading: string } | undefined>("tailor", "todoTopic");
        const todoEssay = await fn<(job: any, q: string) => boolean>("tailor", "todoEssay");
        const locationHint = await fn<(q: string, location?: string) => string | undefined>("tailor", "locationHint");
        const location = (await mod("profile")).loadProfile?.()?.location;
        const knownAnswer = await fn<(job: any, q: string, location?: string) => { answer?: string; office?: string; why?: string } | undefined>("tailor", "knownAnswer");
        const historyField = await fn<(job: any, q: string) => { answer?: string; note: string } | undefined>("tailor", "historyField");
        const officeFor = await fn<(job: any, q: string) => { places: string[]; from: string; posted?: string }>("tailor", "officeFor");
        const heldCompany = await fn<(company?: string) => boolean>("ask", "heldCompany");
        const fieldContext = await fn<(jobId: string, q: string) => { options?: string[]; type?: string; section?: string; multi?: true } | undefined>("tailor", "fieldContext");
        const open = new Map<string, number>(); // open questions per pack
        const essays = new Set<object>(); // rows that ask for a long free-text answer
        // One entry per question text, or per topic for near-identical asks (each row keeps its pack's own question).
        const groups = new Map<string, { question: string; topic?: string; cover?: true; jobs: Array<{ jobId: string; company: string; title: string; question: string; ask: string; current: string; drafted?: "review" | "rewrite"; whyUs?: true; held?: true; known?: string; knownWhy?: string; context?: string; hint?: string; problems?: string[]; field?: { options?: string[]; type?: string; section?: string; multi?: true }; url?: string }> }>();
        // Saved and drafted packs; a role that already went in under another job id is left out (fill refuses it).
        const packProblemsFn = await fn<(job: any, pack: any) => Array<{ question: string; problem: string }>>("tailor", "packProblems");
        for (const [jobId, { job, pack, todos }] of pipelineTodos()) {
          const problems = job ? packProblemsFn(job, pack) : [];
          const a = { jobId, job };
          open.set(a.jobId, todos.length);
          for (const question of todos) {
            const cover = question === "Cover letter" && !Object.hasOwn(pack.answers ?? {}, question);
            const history = cover || !job ? undefined : historyField(job, question);
            let t = cover ? undefined : history ? { topic: "history", heading: "Work history from your resume" } : todoTopic(question);
            // An on-site ask that names no office is listed under the office its posting gives, when it gives one.
            if (t?.topic === "onsite" && job) {
              const office = officeFor(job, question);
              if (office.from === "posting") t = { topic: "onsite", heading: `${t.heading.replace(/: office not named$/, "")}: ${office.places.join(" or ")} (from the posting)` };
            }
            const held = heldCompany(job?.company);
            const k = cover || held || history ? undefined : knownAnswer(job, question, location);
            // known: an answer a known fact settles (Yes for an office in the user's metro, a resume date); context: where it came from
            const known = history ? { answer: history.answer, why: "from your resume", context: history.note } : k && { answer: k.answer, why: k.why, context: k.office };
            const key = t ? `topic:${t.heading}` : question;
            if (!groups.has(key)) groups.set(key, t ? { question: t.heading, topic: t.topic, jobs: [] } : { question, ...(cover ? { cover: true as const } : {}), jobs: [] });
            const hint = cover ? undefined : locationHint(question, location);
            // ask: the question's normalized wording. One answer serves every row with the same ask, never a whole topic.
            const row = { jobId: a.jobId, company: a.job?.company ?? "", title: a.job?.title ?? a.jobId, question, ask: norm(question),
              current: String((cover ? pack.coverLetter : pack.answers[question]) ?? ""), ...(hint ? { hint } : {}),
              ...(pack.drafted?.[question] ? { drafted: pack.drafted[question].noLink ? "rewrite" as const : "review" as const } : {}),
              ...(!cover && isWhyUs(question, a.job?.company) ? { whyUs: true as const } : {}),
              ...(held ? { held: true as const } : {}),
              ...(known?.answer ? { known: known.answer, knownWhy: known.why } : {}),
              ...(known?.context ? { context: known.context } : {}),
              ...(problems.some(p => p.question === question) ? { problems: problems.filter(p => p.question === question).map(p => p.problem) } : {}),
              ...(cover ? {} : { field: fieldContext(jobId, question) }), url: job?.url };
            if (cover || (a.job && todoEssay(a.job, question))) essays.add(row);
            groups.get(key)!.jobs.push(row);
          }
        }
        // What unblocks the most packs first (packs whose every open question is in the group), then the most packs
        // asked; long free-text questions last. Ties keep pipeline order.
        const rank = (g: { jobs: Array<{ jobId: string }> }) => {
          const packs = new Set(g.jobs.map(x => x.jobId));
          const unblocks = [...packs].filter(id => g.jobs.filter(x => x.jobId === id).length === open.get(id)).length;
          return [Number(g.jobs.every(x => essays.has(x))), -unblocks, -packs.size, -g.jobs.length];
        };
        const ranked = [...groups.values()].map(g => ({ g, r: rank(g) }));
        ranked.sort((x, y) => x.r.map((v, i) => v - y.r[i]).find(d => d !== 0) ?? 0);
        return send(res, 200, ranked.map(x => x.g));
      }

      // ---- jobs ----
      if (method === "GET" && b === "jobs" && !c) {
        const f: JobFilters = {
          query: q.get("q") || undefined, location: q.get("location") || undefined,
          company: q.get("company") || undefined, remote: q.get("remote") === "1" ? true : undefined,
          eu: q.get("eu") === "1" ? true : undefined,
          postedWithinDays: num(q, "days"), limit: num(q, "limit"), offset: num(q, "offset"),
        };
        // Trailing place words ("... new york") become the location filter; the reply says what was searched.
        const { filters, interpreted } = readPlace(f);
        // focus=1 (the Search page): title matches only, the profile's places unless anywhere=1, interns out unless
        // interns=1, every row scored so min_score and sort=score|recent|best work. Without it, the search is unchanged.
        if (q.get("focus") === "1") {
          const sort = q.get("sort");
          if (sort && !["best", "score", "recent"].includes(sort)) throw new HttpError(400, "sort must be best, score or recent");
          const r = focusedSearch({ ...filters, locationNames: placeNames(filters.location), anywhere: q.get("anywhere") === "1",
            eu: q.get("eu") === "1", includeInterns: q.get("interns") === "1", minScore: num(q, "min_score"), sort: (sort || undefined) as FocusSort | undefined });
          const rows = appliedRows();
          const own = new Map(listApplications().map(a => [a.jobId, a]));
          return send(res, 200, { total: r.total, hidden: r.hidden, places: r.places, capped: r.capped, ...(interpreted ? { interpreted } : {}), jobs: r.jobs.map(j => {
            const a = own.get(j.id);
            return { ...trunc(j), score: j.score, tags: euTags(j), ...(j.aboveLevel ? { aboveLevel: true } : {}), ...(j.titleMatch ? { titleMatch: j.titleMatch } : {}), ...priorFields(j, rows), ...(a ? { application: { status: a.status, submittedAt: a.submittedAt } } : {}) };
          }) });
        }
        const above = levelAbove();
        const r = searchJobs({ ...filters, locationNames: placeNames(filters.location), rankWeight: relevanceWeight(filters, above) });
        const rows = appliedRows();
        // Each row's own application, read directly: the pipeline collapses duplicate postings, so it can miss one.
        const own = new Map(listApplications().map(a => [a.jobId, a]));
        const scores = matchScores(r.jobs);
        return send(res, 200, { total: r.total, ...(interpreted ? { interpreted } : {}), jobs: r.jobs.map(j => {
          const a = own.get(j.id);
          return { ...trunc(j), score: scores.get(j.id), tags: euTags(j), ...(above(j.title) ? { aboveLevel: true } : {}), ...priorFields(j, rows), ...(a ? { application: { status: a.status, submittedAt: a.submittedAt } } : {}) };
        }) });
      }
      if (b === "jobs" && c) {
        if (!getJob(c)) throw new HttpError(404, `Unknown job: ${c}`);
        if (method === "GET" && !d) {
          const job = (await getJobFull(c))!; // the full posting text, fetched once and kept
          let pack: unknown;
          let suggested: Record<string, string> = {};
          try {
            pack = (await fn("tailor", "reviewPack"))(c); // text warnings re-checked against today's records
            const answers = (pack as { answers?: Record<string, string> } | undefined)?.answers;
            if (answers) suggested = (await fn<(j: unknown, a: Record<string, string>) => Record<string, string>>("tailor", "profileSuggestions"))(job, answers);
          } catch { /* no pack module yet */ }
          // A pack whose resume is the master resume unchanged (both saved normalized) was drafted on the base resume, not tailored.
          const resume = (pack as { resume?: unknown } | undefined)?.resume;
          if (resume && JSON.stringify(resume) === JSON.stringify(loadResume())) pack = { ...(pack as object), baseResume: true };
          const shotOk = (n: string) => !!statSync(join(paths.screenshots, basename(n)), { throwIfNoEntry: false })?.size;
          // A pack's own screenshot goes out only while its file is there: a missing one is a broken image in Review.
          if (pack && typeof pack === "object" && "screenshot" in pack) {
            const { screenshot, ...rest } = pack as { screenshot?: unknown };
            if (typeof screenshot !== "string" || !shotOk(screenshot)) pack = rest;
          }
          const events = listEvents(c);
          // Newest screenshot no older than the latest fill, so a fill that saved none never shows an earlier one.
          const fill = events.findIndex(e => e.kind === "filled");
          const shot = events.slice(0, fill < 0 ? undefined : fill + 1)
            .map(e => e.detail?.match(/[^\s"'/]+\.png/)?.[0])
            .find(n => n && shotOk(n));
          // What the latest fill put on the form and left blank, only while that fill is the one awaiting approval.
          const application = getApplication(c);
          const { code: _code, ...form } = currentFill(c, application) ?? {};
          // The pack's open questions, the list every other surface counts: the drawer renders it as sent.
          const todos = pack ? packOpenTodos(c) : undefined;
          if (pack) pack = { ...(pack as object), todos, problems: packProblems(job, pack as any) };
          return send(res, 200, { job: { ...job, age: postingAge(job) }, application, pack, todos, whyUs: whyUsQuestions((pack as { answers?: Record<string, string> } | undefined)?.answers, job.company), suggested, events: events.map(e => ({ ...e, text: describeEvent(e) })), screenshot: shot, run: getRun(c), held: (await holds())(c), fill: "filled" in form ? form : undefined, website: await companyWebsite(job), ...priorFields(job) });
        }
        if (method === "POST" && d === "save") {
          const body = await readBody(req);
          if (body.notes !== undefined && typeof body.notes !== "string") throw new HttpError(400, "notes must be a string");
          return send(res, 200, saveJob(c, body.notes));
        }
        // Stop the scoreboard's 48-hour "name a person" nudge for this application for good; its status is untouched.
        // Stored as an event, so it shows in the job's history and the scoreboard reads it with the other events.
        if (method === "POST" && d === "drop-nudge") {
          if (!getApplication(c)) throw new HttpError(400, `No application for ${c}: nothing to drop`);
          if (!listEvents(c).some(e => e.kind === "nudge_dropped")) addEvent(c, "nudge_dropped", "Stopped the person nudge");
          return send(res, 200, { dropped: true });
        }
        if (method === "POST" && d === "status") {
          const body = await readBody(req);
          if (typeof body.status !== "string") throw new HttpError(400, "status is required");
          if (body.note !== undefined && typeof body.note !== "string") throw new HttpError(400, "note must be a string");
          const app = updateStatus(c, body.status as ApplicationStatus, body.note);
          // The user finished it in the browser (e.g. after a CAPTCHA): its tab is done too.
          if (app.status === "submitted") {
            try { await (await fn<(id: string) => Promise<void>>("apply/browser", "closePage"))(c); } catch { /* no browser module, nothing open */ }
          }
          return send(res, 200, app);
        }
        // A question about this job for the Ask panel. Read-only: the reply streams back as JSON lines
        // ({"text"} chunks, then {"done":true} or {"error"}) and nothing is saved. Closing the request stops the model.
        // Answers to write: draft one answer for the user to review. Read-only: nothing is saved until they save it.
        if (method === "POST" && d === "draft-answer") {
          const body = await readBody(req);
          if (typeof body.question !== "string" || !body.question.trim() || body.question.length > 2000) throw new HttpError(400, "question is required");
          const status = askStatus(opts.askDeps);
          if (!status.available) throw new HttpError(503, status.reason ?? "Ask is not set up");
          if (!getJob(c)) throw new HttpError(404, `Unknown job: ${c}`);
          const current = typeof body.current === "string" && body.current.length <= 20_000 ? body.current : undefined;
          const abort = new AbortController();
          res.on("close", () => { if (!res.writableEnded) abort.abort(); });
          // One draft, then the panel's rounds; progress streams as ndjson ({progress}, then {result} or {error}).
          res.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" });
          const line = (o: object) => { if (!res.writableEnded) res.write(JSON.stringify(o) + "\n"); };
          try {
            const result = await panelDraft(c, body.question, { signal: abort.signal, current, onProgress: progress => line({ progress }) }, opts.askDeps);
            line({ result });
          } catch (e) {
            if (!abort.signal.aborted) line({ error: e instanceof Error ? e.message : String(e) });
          }
          res.end();
          return;
        }
        if (method === "POST" && d === "ask") {
          const body = await readBody(req);
          const messages = askMessages(body);
          if (body.question !== undefined && (typeof body.question !== "string" || body.question.length > 2000)) throw new HttpError(400, "question must be a string");
          return streamAsk(res, opts.askDeps, (signal, onEvent) => ask(c, messages, { focusQuestion: body.question, signal, onEvent }, opts.askDeps));
        }
        if (method === "GET" && d === "run") return send(res, 200, { run: getRun(c) ?? null, status: getApplication(c)?.status ?? null });
        // Draft runs a background `claude -p`; fill runs the form filler in-process. Neither submits: approve does.
        // The same role already submitted under another job id answers 409 unless the body carries force:true.
        if (method === "POST" && d === "draft") {
          assertNotDuplicate(c, (await readBody(req)).force === true);
          return send(res, 202, { run: startDraft(c, opts.runDeps) });
        }
        // Draft the pack's why-us answers (or one, by question) in a background `claude -p`; they land as drafts to review.
        if (method === "POST" && d === "why-us") {
          const { question } = await readBody(req);
          if (question !== undefined && (typeof question !== "string" || question.length > 2000)) throw new HttpError(400, "question must be a string");
          try { return send(res, 202, { run: startWhyUs(c, question, opts.runDeps) }); }
          catch (e) { throw new HttpError(/^Busy/.test((e as Error).message) ? 409 : 400, (e as Error).message); }
        }
        if (method === "POST" && d === "fill") {
          const force = (await readBody(req)).force === true;
          assertNotDuplicate(c, force);
          const cur = getRun(c);
          if (cur && (cur.state === "queued" || cur.state === "running")) throw new HttpError(409, `Busy: a ${cur.kind} run is ${cur.state} for this job`);
          // Required form questions nobody answered become TODOs first, so they refuse the fill below.
          await (await fn<(id: string) => Promise<string[]>>("tailor", "alignPack"))(c);
          // Read under the job lock so a pack edit still being written is the one checked.
          const load = await fn<(id: string) => any>("tailor", "loadPack");
          const todos = packTodos(await exclusive(c, async () => load(c)));
          if (todos.length) throw new HttpError(400, `Pack has TODOs to finish first: ${todos.join(", ")}`);
          const { run, settled } = startFill(c, opts.runDeps, force);
          settled.catch(() => {});
          return send(res, 202, { run });
        }
        // The user's own edits to the pack (answers to its own questions, cover letter text) before the form is
        // filled; returns what is still TODO. updatePack refuses unknown questions and filled-or-later statuses.
        if (method === "PUT" && d === "pack") {
          const { answers, coverLetter, reviewed, fromAsk, dismiss, undismiss } = await readBody(req);
          const okAnswers = answers === undefined || (answers && typeof answers === "object" && !Array.isArray(answers)
            && Object.entries(answers).every(([k, v]) => k.trim() && k.length <= 2000 && typeof v === "string" && v.length <= 20_000));
          if (!okAnswers) throw new HttpError(400, "answers must map question text to answer text");
          if (coverLetter !== undefined && (typeof coverLetter !== "string" || coverLetter.length > 20_000)) throw new HttpError(400, "coverLetter must be a string");
          if (reviewed !== undefined && !(Array.isArray(reviewed) && reviewed.every(q => typeof q === "string" && q.length <= 2000))) throw new HttpError(400, "reviewed must be a list of questions");
          const okRefs = (v: unknown) => v === undefined || (Array.isArray(v) && v.length <= 200 && v.every(d => d && typeof d === "object"
            && typeof d.question === "string" && d.question.length <= 2000 && typeof d.problem === "string" && d.problem.trim() && d.problem.length <= 2000));
          if (!okRefs(dismiss) || !okRefs(undismiss)) throw new HttpError(400, "dismiss and undismiss must be lists of {question, problem}");
          if (answers === undefined && coverLetter === undefined && reviewed === undefined && dismiss === undefined && undismiss === undefined) throw new HttpError(400, "Send answers, coverLetter, reviewed and/or dismiss");
          const run = getRun(c);
          if (run && (run.state === "queued" || run.state === "running")) throw new HttpError(409, `Busy: a ${run.kind} run is ${run.state} for this job`);
          const prevAnswers: Record<string, string> = loadPack(c)?.answers ?? {};
          const pack = await (await fn("tailor", "updatePack"))(c, { answers, coverLetter, reviewed, dismiss, undismiss });
          // the user's own answers teach Ask how they write; one Ask placed and saved untouched (fromAsk) does not
          const asked = new Set(Array.isArray(fromAsk) ? fromAsk.filter((q: unknown) => typeof q === "string") : []);
          for (const [q, v] of Object.entries((answers ?? {}) as Record<string, string>)) {
            if (asked.has(q) || prevAnswers[q] === v || v.trim().length < 40 || /\bTODO\b/.test(v)) continue;
            try { recordVoice({ kind: "answer", ref: `${c}\n${q}`, about: q, before: prevAnswers[q], after: v, how: prevAnswers[q]?.trim() && !/\bTODO\b/.test(prevAnswers[q]) ? "edited" : "written" }); } catch { /* never blocks a save */ }
          }
          const todos = packOpenTodos(c, pack);
          const job = getJob(c);
          return send(res, 200, { pack: { ...pack, todos, problems: job ? packProblems(job, pack) : [] }, todos, status: getApplication(c)?.status ?? null });
        }
        // Open a filled (or approved) form again because no process holds it: void that fill so it can be filled
        // anew. Refused past approved, so a submitted application never goes back to drafted and gets sent twice.
        if (method === "POST" && d === "refill") {
          const app = await exclusive(c, async () => {
            const run = getRun(c);
            if (run && (run.state === "queued" || run.state === "running")) throw new HttpError(409, `Busy: a ${run.kind} run is ${run.state} for this job`);
            const status = getApplication(c)?.status;
            if (status !== "filled" && status !== "approved") {
              throw new HttpError(409, `Cannot re-fill ${c}: status is ${status ? `"${status}"` : "none"}, expected "filled" or "approved".`);
            }
            voidFill(c);
            return getApplication(c);
          });
          return send(res, 200, app);
        }
        if (method === "POST" && d === "approve") {
          const body = await readBody(req);
          const app = approve(c, typeof body.code === "string" ? body.code : undefined);
          // A form this dashboard filled is still open here: the approval is the user's yes, so press Submit now.
          // held:false means no submit started here: only an agent holding the form in its own process can submit it.
          const started = await startSubmit(c, opts.runDeps);
          started?.settled.catch(() => {});
          return send(res, 200, { ...app, run: started?.run, held: started !== undefined });
        }
      }

      // ---- matches ----
      if (method === "GET" && b === "matches" && !c) {
        const listMatches = await fn<(o: object) => any[]>("match", "listMatches");
        // Roles already acted on stay out; applied=1 brings back the ones still in play, never withdrawn or rejected.
        // withHidden=1: {matches, hiddenByWithdrawal} (what the withdrawal rule left out); showWithdrawn=1 shows those roles.
        const hiddenByWithdrawal = { count: 0, companies: [] as string[] };
        const r = listMatches({ limit: num(q, "limit"), postedWithinDays: num(q, "days"), query: q.get("q") || undefined, remote: q.get("remote") === "1",
          showActed: q.get("applied") === "1" ? ["submitted", "interview", "offer", "ghosted"] : [], showWithdrawn: q.get("showWithdrawn") === "1", hiddenOut: hiddenByWithdrawal });
        const rows = appliedRows();
        const matches = r.map(m => ({ ...m, job: trunc(m.job), ...priorFields(m.job, rows) }));
        return send(res, 200, q.get("withHidden") === "1" ? { matches, hiddenByWithdrawal } : matches);
      }

      // ---- profile ----
      if (b === "profile" && !c) {
        if (method === "GET") {
          const m = await mod("profile");
          if (typeof m.loadProfile !== "function") throw notReady();
          return send(res, 200, { profile: m.loadProfile() ?? null, resume: m.loadResume?.() ?? null, status: m.profileStatus?.() ?? null });
        }
        if (method === "PUT") {
          const body = await readBody(req);
          if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "Body must be a JSON object");
          return send(res, 200, (await fn("profile", "saveProfile"))(body));
        }
      }

      // A resume from the dashboard, for users with no agent: a file ({ name, data: base64 }) or pasted text ({ text }).
      // Goes through import_resume's code path (written to a temp file with its own extension) and returns the parse to review.
      if (method === "POST" && b === "resume" && !c) {
        const body = await readBody(req, Math.ceil(MAX_RESUME * 4 / 3) + 4096);
        let ext: string, bytes: Buffer;
        if (typeof body.text === "string") {
          if (!body.text.trim()) throw new HttpError(400, "Paste your resume text first");
          ext = ".txt"; bytes = Buffer.from(body.text, "utf8");
        } else if (typeof body.name === "string" && typeof body.data === "string") {
          ext = extname(body.name).toLowerCase();
          if (!RESUME_TYPES.has(ext)) throw new HttpError(400, `Use a PDF, Word (.docx), text, Markdown, LaTeX or JSON Resume file, not ${ext || "a file with no extension"}`);
          bytes = Buffer.from(body.data, "base64");
        } else throw new HttpError(400, "Send a file ({ name, data }) or text");
        if (!bytes.length) throw new HttpError(400, "The file is empty");
        if (bytes.length > MAX_RESUME) throw new HttpError(413, "Resume files can be up to 5 MB");
        if (existsSync(paths.resume) && body.replace !== true) throw new HttpError(409, "You already have a resume saved. Choose Replace to swap it; the old one is kept as a backup.");
        const importResume = await fn<(path: string) => Promise<unknown>>("resume-import", "importResume");
        const dir = mkdtempSync(join(tmpdir(), "openapply-resume-"));
        try {
          const file = join(dir, `resume${ext}`);
          writeFileSync(file, bytes);
          let resume: unknown;
          if (existsSync(paths.resume)) {
            // keep the old master beside the new one: resume-2026-12-08T10-15-00-123.json and its source text
            const stamp = new Date().toISOString().slice(0, 23).replace(/[:.]/g, "-");
            copyFileSync(paths.resume, paths.resume.replace(/\.json$/, `-${stamp}.json`));
            if (existsSync(paths.resumeSource)) copyFileSync(paths.resumeSource, paths.resumeSource.replace(/\.txt$/, `-${stamp}.txt`));
          }
          try { resume = await importResume(file); } catch (e) { throw new HttpError(400, `Could not read that resume: ${e instanceof Error ? e.message : String(e)}`); }
          return send(res, 200, { resume, note: "Check names, dates and bullets. Your agent can correct it with save_resume." });
        } finally { rmSync(dir, { recursive: true, force: true }); }
      }

      // ---- sync ----
      if (b === "sync" && !c) {
        if (method === "GET") {
          if (lastReport === undefined) { try { const s = kvGet("lastSyncReport"); if (s) lastReport = JSON.parse(s); } catch { /* ignore */ } }
          return send(res, 200, { running: syncing || autoSyncRunning(), lastReport, ...(lastSyncError ? { lastError: lastSyncError } : {}) });
        }
        if (method === "POST") {
          const sync = await fn<() => Promise<unknown>>("sync", "sync");
          // an auto-sync child counts too: two full syncs double the load and draw Greenhouse 403s
          if (syncing || autoSyncRunning()) return send(res, 200, { started: false, running: true });
          syncing = true;
          lastSyncError = undefined;
          sync().then(r => { lastReport = r; kvSet("lastSyncReport", JSON.stringify(r)); })
            .catch(e => { lastSyncError = e instanceof Error ? e.message : String(e); })
            .finally(() => { syncing = false; });
          return send(res, 200, { started: true });
        }
      }
      // ---- outreach + intel ----
      if (method === "GET" && b === "outreach" && !c) {
        // drafts inside the scoreboard's 48-hour person window carry windowHoursLeft, so Ready to send can lead with them
        const flags = (await fn("scoreboard", "strategyScoreboard"))().personFlags;
        const withFeedback = await fn("outreach", "withFeedback");
        const withGrades = await fn("voice-panel", "withGrades");
        return send(res, 200, withGrades(withFeedback((await fn("outreach", "withPersonWindows"))((await fn("outreach", "listOutreach"))(), flags))));
      }
      // The voice panel's grade of one draft (or drafted nudge): four judges score it 1-10. Kept until the text changes.
      if (method === "POST" && b === "outreach" && c && d === "grade") {
        if (!/^\d+$/.test(c)) throw new HttpError(400, "Outreach id must be a number");
        const body = await readBody(req);
        const status = askStatus(opts.askDeps);
        if (!status.available) throw new HttpError(503, status.reason ?? "Ask is not set up");
        if (!(await fn("outreach", "getOutreach"))(Number(c))) throw new HttpError(404, `No outreach with id ${c}`);
        const abort = new AbortController();
        res.on("close", () => { if (!res.writableEnded) abort.abort(); });
        try {
          const grade = await (await fn("voice-panel", "gradeOutreach"))(Number(c), { target: body?.target === "nudge" ? "nudge" : "message", fresh: body?.fresh === true, signal: abort.signal }, opts.askDeps);
          return send(res, 200, { id: Number(c), grade });
        } catch (e) { throw new HttpError(409, e instanceof Error ? e.message : String(e)); }
      }
      // Get it to the target: grade, rewrite against the panel's fixes, grade again. Progress streams as ndjson
      // ({progress}, then {result} or {error}). Nothing is saved; the user picks a version.
      if (method === "POST" && b === "outreach" && c && d === "panel") {
        if (!/^\d+$/.test(c)) throw new HttpError(400, "Outreach id must be a number");
        const body = await readBody(req);
        const status = askStatus(opts.askDeps);
        if (!status.available) throw new HttpError(503, status.reason ?? "Ask is not set up");
        if (!(await fn("outreach", "getOutreach"))(Number(c))) throw new HttpError(404, `No outreach with id ${c}`);
        const abort = new AbortController();
        res.on("close", () => { if (!res.writableEnded) abort.abort(); });
        res.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" });
        const line = (o: object) => { if (!res.writableEnded) res.write(JSON.stringify(o) + "\n"); };
        try {
          const result = await (await fn("voice-panel", "reviseOutreach"))(Number(c), { target: body?.target === "nudge" ? "nudge" : "message", signal: abort.signal, onProgress: (progress: object) => line({ progress }) }, opts.askDeps);
          line({ result });
        } catch (e) {
          if (!abort.signal.aborted) line({ error: e instanceof Error ? e.message : String(e) });
        }
        res.end();
        return;
      }
      // Lessons: what the user kept from their edits (~/.openapply/lessons.md) and the proposals waiting for Keep / Drop.
      // which server build this is: an open dashboard tab compares it to the one it loaded with and offers a reload
      if (b === "build" && !c && method === "GET") return send(res, 200, { build: BUILD });
      if (b === "lessons" && !c) {
        if (method === "GET") {
          const lessons = await mod("lessons");
          return send(res, 200, { lessons: lessons.loadLessons(), proposals: lessons.listProposals(), file: lessons.lessonsFile() });
        }
        if (method === "PUT") {
          const body = await readBody(req);
          if (!Array.isArray(body?.lessons) || body.lessons.some((l: unknown) => typeof l !== "string")) throw new HttpError(400, "lessons must be a list of strings");
          return send(res, 200, { lessons: (await fn("lessons", "saveLessons"))(body.lessons) });
        }
      }
      if (method === "POST" && b === "lessons" && c && !d) {
        if (!/^\d+$/.test(c)) throw new HttpError(400, "Lesson id must be a number");
        const body = await readBody(req);
        if (typeof body?.keep !== "boolean") throw new HttpError(400, "keep must be true or false");
        try { return send(res, 200, (await fn("lessons", "decideProposal"))(Number(c), body.keep, typeof body.text === "string" ? body.text : undefined)); }
        catch (e) { throw new HttpError(409, e instanceof Error ? e.message : String(e)); }
      }
      // Ask AI on one unsent outreach draft: redrafts stream back like a job's Ask. Read-only; the user saves a version.
      if (method === "POST" && b === "outreach" && c && d === "ask") {
        if (!/^\d+$/.test(c)) throw new HttpError(400, "Outreach id must be a number");
        const body = await readBody(req);
        const messages = askMessages(body);
        const o = (await fn("outreach", "getOutreach"))(Number(c));
        if (!o) throw new HttpError(404, `No outreach with id ${c}`);
        // target "nudge": draft the next nudge for a sent message instead of redrafting an unsent one
        const nudge = body?.target === "nudge";
        if (nudge && o.status !== "sent" && o.status !== "accepted") throw new HttpError(409, `That message is ${o.status}; a nudge follows a sent message with no reply yet.`);
        if (!nudge && o.status !== "draft") throw new HttpError(409, `That message was already ${o.status}; only an unsent draft can be redrafted.`);
        // every version Ask writes goes through the voice panel (graded, rewritten toward the target) before it is final
        const panelAsk = (await fn("voice-panel", "askOutreachPanel")) as (id: number, m: AskMessage[], o: { signal?: AbortSignal; nudge?: boolean; onEvent?: (e: AskEvent) => void }, d?: AskDeps) => AsyncIterable<object>;
        return streamAsk(res, opts.askDeps, (signal, onEvent) => panelAsk(Number(c), messages, { signal, nudge, onEvent }, opts.askDeps));
      }
      // The user's verdict on a message: good, not quite (with an optional reason), or null to take it back. text: an Ask AI version
      // that is not the saved message.
      if (method === "POST" && b === "outreach" && c && d === "feedback") {
        if (!/^\d+$/.test(c)) throw new HttpError(400, "Outreach id must be a number");
        const body = await readBody(req);
        const verdict = body?.verdict ?? null;
        if (verdict !== null && verdict !== "good" && verdict !== "not_quite") throw new HttpError(400, 'verdict must be "good", "not_quite" or null');
        if (!(await fn("outreach", "getOutreach"))(Number(c))) throw new HttpError(404, `No outreach with id ${c}`);
        const rated = (await fn("outreach", "rateOutreach"))(Number(c), verdict, typeof body?.reason === "string" ? body.reason : undefined, typeof body?.text === "string" ? body.text : undefined);
        // a reason the user gave is something to learn from: propose lessons from it in the background
        if (verdict === "not_quite" && rated.feedback?.reason) learnLessons({ about: rated.feedback.about, before: rated.feedback.text, reason: rated.feedback.reason });
        return send(res, 200, rated);
      }
      // Log a warm intro (an introduction, a referral, someone met in person), past or new: the scoreboard's warm numbers count only these.
      if (method === "POST" && b === "intros" && !c) {
        const body = await readBody(req);
        const str = (k: string) => { if (body?.[k] !== undefined && typeof body[k] !== "string") throw new HttpError(400, `${k} must be a string`); return (body?.[k] as string | undefined)?.trim() || undefined; };
        try {
          return send(res, 200, (await fn("outreach", "logWarm"))({ company: str("company") ?? "", person: str("person") ?? "", via: str("via"), kind: str("kind"), date: str("date"), outcome: str("outcome"), jobId: str("jobId"), notes: str("notes") }));
        } catch (e: any) { throw new HttpError(400, e.message); }
      }
      if (method === "POST" && b === "outreach" && c && !d) {
        const body = await readBody(req);
        if (!/^\d+$/.test(c)) throw new HttpError(400, "Outreach id must be a number");
        // source "ask": a version Ask AI wrote, saved as is. Anything else from the dashboard is the user's own hand.
        const { source, ...patch } = body ?? {};
        const before = (await fn("outreach", "getOutreach"))(Number(c));
        const out = (await fn("outreach", "updateOutreach"))(Number(c), patch);
        try { learnOutreach(before, out, patch, source); } catch { /* learning never blocks the edit */ }
        // a draft or nudge the user rewrote by hand: propose lessons from the change in the background
        if (before && source !== "ask") {
          const about = `${before.channel} to ${before.person}${before.role ? ` (${before.role})` : ""} at ${before.company}`;
          if (typeof patch.message === "string" && patch.message.trim() !== (before.message ?? "").trim()) learnLessons({ about, before: before.message, after: patch.message });
          if (typeof patch.nudge === "string" && patch.nudge.trim() && before.nudge && patch.nudge.trim() !== before.nudge.trim()) learnLessons({ about: `nudge, ${about}`, before: before.nudge, after: patch.nudge });
        }
        return send(res, 200, out);
      }
      if (method === "GET" && b === "followups" && !c) return send(res, 200, (await fn("outreach", "dueFollowUps"))({ readOnly: true }));
      if (method === "GET" && b === "scoreboard" && !c) return send(res, 200, (await fn("scoreboard", "strategyScoreboard"))());
      if (method === "GET" && b === "intel" && c && !d) {
        if (!getJob(c)) throw new HttpError(404, `Unknown job: ${c}`);
        const brief = await (await fn("intel", "companyBrief"))(c);
        return send(res, 200, { ...brief, job: brief.job ? trunc(brief.job) : undefined });
      }
      throw new HttpError(404, "Not found");
    }

    if (method !== "GET" && method !== "HEAD") throw new HttpError(404, "Not found");

    // ---- generated files ----
    if (a === "files" && b === "packs" && c && d && segs.length === 4) {
      const file = await packFile(c, d);
      if (!file) throw new HttpError(404, "Not found");
      return sendFile(res, file, true);
    }
    if (a === "files" && b === "screenshots" && c && segs.length === 3) {
      if (basename(c) !== c || extname(c).toLowerCase() !== ".png") throw new HttpError(404, "Not found");
      return sendFile(res, join(paths.screenshots, c));
    }

    // ---- static dashboard ----
    if (url.pathname.includes("\0") || segs.some(s => s === ".." || s.includes("/") || s.includes("\\") || s.includes("\0"))) {
      throw new HttpError(404, "Not found");
    }
    let file = resolve(uiDir, ...segs);
    if (file !== uiDir && !file.startsWith(uiDir + sep)) throw new HttpError(404, "Not found");
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
    return sendFile(res, file);
  }

  const listener = (req: IncomingMessage, res: ServerResponse) => {
    handle(req, res).catch(e => {
      if (res.headersSent) { res.end(); return; }
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      if (e instanceof DuplicateApplicationError) return send(res, 409, { error: e.message, priorApplications: e.priors });
      // Errors thrown by track/db on bad input are the caller's fault; anything else is ours.
      const msg = e instanceof Error ? e.message : String(e);
      const status = /^(Unknown (job|status)|Cannot (approve|fill|edit|keep|draft|follow up)|No pack for|Busy:|A (draft needs|LinkedIn draft))/.test(msg) ? 400 : 500;
      send(res, status, { error: msg });
    });
  };
  // https and http servers answer the same listener; a TLS server is an http one for every call made below.
  const server: HttpServer = tls
    ? createHttpsServer({ cert: readFileSync(tlsCert), key: readFileSync(tlsKey) }, listener) as unknown as HttpServer
    : createHttpServer(listener);

  await new Promise<void>((ok, fail) => {
    server.once("error", fail);
    server.listen(port, bind, () => ok());
  });
  actualPort = (server.address() as AddressInfo).port;
  // "any" binds (0.0.0.0 / ::) have no one address to print, so the URL names loopback; the machine's own LAN
  // addresses are listed too, so a phone on the same Wi-Fi or Tailnet knows what to open.
  const scheme = tls ? "https" : "http";
  const anyBind = bind === "0.0.0.0" || bind === "::" || bind === "";
  const shownHost = anyBind ? "127.0.0.1" : bind;
  const lan = anyBind
    ? [...new Set(Object.values(networkInterfaces()).flat()
        .filter(i => i && i.family === "IPv4" && !i.internal)
        .map(i => `${scheme}://${i!.address}:${actualPort}`))]
    : [];
  return {
    url: `${scheme}://${shownHost.includes(":") ? `[${shownHost}]` : shownHost}:${actualPort}`,
    lan,
    port: actualPort,
    close: () => new Promise<void>(ok => { server.close(() => ok()); server.closeAllConnections(); }),
  };
}
