import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "./offline.js";

const home = mkdtempSync(join(tmpdir(), "oa-remote-solve-"));
process.env.OPENAPPLY_HOME = home;

const { startServer } = await import("../src/server/http.js");
const remoteSolve = await import("../src/apply/remote-solve.js");
const { validateActions, applyActionsToPage } = remoteSolve;

// ---- validateActions: the phone's payload is checked before any browser is touched ----

test("validateActions accepts each known shape and echoes it back", () => {
  const ok = validateActions([
    { kind: "click", x: 10, y: 20 },
    { kind: "move", x: 1.5, y: 2.5 },
    { kind: "drag", x1: 0, y1: 0, x2: 100, y2: 40 },
    { kind: "text", value: "Gra7f" },
    { kind: "verify" },
  ]);
  assert.equal(ok.length, 5);
  assert.deepEqual(ok[0], { kind: "click", x: 10, y: 20 });
  assert.deepEqual(ok[2], { kind: "drag", x1: 0, y1: 0, x2: 100, y2: 40 });
  assert.deepEqual(ok[3], { kind: "text", value: "Gra7f" });
  assert.deepEqual(ok[4], { kind: "verify" });
});

test("validateActions rejects an empty or non-array payload", () => {
  assert.throws(() => validateActions([]), /non-empty array/);
  assert.throws(() => validateActions(undefined), /non-empty array/);
  assert.throws(() => validateActions({ kind: "click", x: 1, y: 2 }), /non-empty array/);
});

test("validateActions caps a single request at 64 actions", () => {
  const many = Array.from({ length: 65 }, () => ({ kind: "move", x: 1, y: 1 }));
  assert.throws(() => validateActions(many), /too many actions/);
});

test("validateActions names the offending action and why", () => {
  assert.throws(() => validateActions([{ kind: "click", x: 1 }]), /action 1 \(click\) needs numeric x and y/);
  assert.throws(() => validateActions([{ kind: "drag", x1: 1, y1: 2, x2: 3 }]), /action 1 \(drag\) needs numeric x1, y1, x2 and y2/);
  assert.throws(() => validateActions([{ kind: "text", value: "   " }]), /action 1 \(text\) needs a non-empty value/);
  assert.throws(() => validateActions([{ kind: "nope" }]), /action 1 has an unknown kind/);
  assert.throws(() => validateActions([null]), /action 1 is not an object/);
  assert.throws(() => validateActions([{ kind: "click", x: Number.NaN, y: 2 }]), /needs numeric x and y/);
});

// ---- applyActionsToPage: the replay, against a scripted page so no browser is needed ----

interface Call { op: string; args: unknown[] }

function fakePage() {
  const calls: Call[] = [];
  const page = {
    calls,
    bringToFront: async () => { calls.push({ op: "front", args: [] }); },
    mouse: {
      move: async (x: number, y: number, options?: { steps?: number }) => { calls.push({ op: "move", args: [x, y, options?.steps] }); },
      click: async (x: number, y: number) => { calls.push({ op: "click", args: [x, y] }); },
      down: async () => { calls.push({ op: "down", args: [] }); },
      up: async () => { calls.push({ op: "up", args: [] }); },
    },
    keyboard: { type: async (text: string) => { calls.push({ op: "type", args: [text] }); } },
  };
  return page;
}

function fakeFrame(hit: { text?: string; verify?: string } = {}) {
  const filled: Array<[string, string]> = [];
  const clicked: string[] = [];
  const frame = {
    locator: (sel: string) => ({
      first: () => ({
        count: async () => (sel === hit.text || sel === hit.verify ? 1 : 0),
        fill: async (value: string) => { filled.push([sel, value]); return undefined; },
        click: async () => { clicked.push(sel); return undefined; },
      }),
    }),
  };
  return { frame, filled, clicked };
}

test("applyActionsToPage brings the window forward, then replays clicks and moves", async () => {
  const page = fakePage();
  await applyActionsToPage(page, [{ kind: "move", x: 5, y: 6 }, { kind: "click", x: 100, y: 200 }]);
  assert.deepEqual(page.calls, [
    { op: "front", args: [] },
    { op: "move", args: [5, 6, undefined] },
    { op: "click", args: [100, 200] },
  ]);
});

test("applyActionsToPage replays a drag as down → move → up", async () => {
  const page = fakePage();
  await applyActionsToPage(page, [{ kind: "drag", x1: 10, y1: 20, x2: 90, y2: 25 }]);
  assert.deepEqual(page.calls.slice(1), [
    { op: "move", args: [10, 20, undefined] },
    { op: "down", args: [] },
    { op: "move", args: [90, 25, 15] },
    { op: "up", args: [] },
  ]);
});

test("a text action fills the challenge's field when the iframe has one", async () => {
  const page = fakePage();
  const { frame, filled } = fakeFrame({ text: "textarea" });
  await applyActionsToPage(page, [{ kind: "text", value: "Gra7f" }], frame as any);
  assert.deepEqual(filled, [["textarea", "Gra7f"]]);
  assert.ok(!page.calls.some((c) => c.op === "type"), "the field is filled, not typed blindly");
});

test("a text action falls back to keystrokes when there is no field in the frame", async () => {
  const page = fakePage();
  await applyActionsToPage(page, [{ kind: "text", value: "hello" }]);
  assert.ok(page.calls.some((c) => c.op === "type" && c.args[0] === "hello"));
});

test("a verify action clicks the challenge's verify button", async () => {
  const page = fakePage();
  const { frame, clicked } = fakeFrame({ verify: "#recaptcha-verify-button" });
  await applyActionsToPage(page, [{ kind: "verify" }], frame as any);
  assert.deepEqual(clicked, ["#recaptcha-verify-button"]);
});

test("a verify action with no frame to look in simply does nothing", async () => {
  const page = fakePage();
  await applyActionsToPage(page, [{ kind: "verify" }]);
  assert.deepEqual(page.calls, [{ op: "front", args: [] }]);
});

// ---- the routes: GET the screenshot, POST the taps ----

const SRC = new URL("../src/", import.meta.url);
const H = { "x-openapply": "1", "content-type": "application/json" };
let captureFails = false;
let applyFails = false;
let srv: Awaited<ReturnType<typeof startServer>>;

before(async () => {
  srv = await startServer(0, {
    // A stub remote-solve: the routes are exercised without a browser. validateActions is the real one.
    importer: async (name: string) => name.includes("apply/remote-solve")
      ? {
          validateActions,
          captureChallenge: async (id: string) => {
            if (captureFails) throw new Error("No browser is open for this job. Reopen the form, then try again.");
            return { jobId: id, kind: "recaptcha", mode: "point", image: "QUFB", mediaType: "image/jpeg", viewport: { width: 1280, height: 900 }, crop: { x: 10, y: 20, width: 320, height: 200 }, hint: "tap" };
          },
          applySolveActions: async (id: string, actions: unknown) => {
            if (applyFails) throw new Error("No browser is open for this job. Reopen the form, then try again.");
            assert.ok(Array.isArray(actions) && actions.length > 0);
            return { interactive: false, cleared: true, kind: "recaptcha", kinds: ["recaptcha"], mode: "point" };
          },
        }
      : import(new URL(name.replace(/^\.\.\//, ""), SRC).href),
  });
});
after(async () => { await srv.close(); });

const j = async (path: string, init?: RequestInit) => {
  const r = await fetch(srv.url + path, init);
  return { status: r.status, body: await r.json() as any };
};
const post = (path: string, body?: unknown) => j(path, { method: "POST", headers: H, body: body === undefined ? undefined : JSON.stringify(body) });
const enc = encodeURIComponent;

test("GET /api/captchas/:jobId/challenge returns the screenshot to tap on", async () => {
  const r = await j(`/api/captchas/${enc("greenhouse:acme:1")}/challenge`);
  assert.equal(r.status, 200);
  assert.equal(r.body.challenge.kind, "recaptcha");
  assert.equal(r.body.challenge.viewport.width, 1280);
  assert.deepEqual(r.body.challenge.crop, { x: 10, y: 20, width: 320, height: 200 });
  assert.equal(r.body.challenge.image, "QUFB");
});

test("GET /challenge is a 409 with the plain reason when no page is open", async () => {
  captureFails = true;
  try {
    const r = await j(`/api/captchas/${enc("greenhouse:acme:1")}/challenge`);
    assert.equal(r.status, 409);
    assert.match(r.body.error ?? r.body.message ?? JSON.stringify(r.body), /No browser is open/);
  } finally { captureFails = false; }
});

test("POST /api/captchas/:jobId/solve replays the taps and reports them cleared", async () => {
  const r = await post(`/api/captchas/${enc("greenhouse:acme:1")}/solve`, { actions: [{ kind: "click", x: 10, y: 20 }] });
  assert.equal(r.status, 200);
  assert.equal(r.body.cleared, true);
  assert.equal(r.body.interactive, false);
});

test("POST /solve with a bad payload is a 400, before any browser is touched", async () => {
  assert.equal((await post(`/api/captchas/${enc("greenhouse:acme:1")}/solve`, { actions: [] })).status, 400);
  assert.equal((await post(`/api/captchas/${enc("greenhouse:acme:1")}/solve`, { actions: [{ kind: "click", x: 1 }] })).status, 400);
  assert.equal((await post(`/api/captchas/${enc("greenhouse:acme:1")}/solve`, {})).status, 400);
});

test("POST /solve is a 409 with the plain reason when no page is open", async () => {
  applyFails = true;
  try {
    const r = await post(`/api/captchas/${enc("greenhouse:acme:1")}/solve`, { actions: [{ kind: "verify" }] });
    assert.equal(r.status, 409);
    assert.match(r.body.error ?? r.body.message ?? JSON.stringify(r.body), /No browser is open/);
  } finally { applyFails = false; }
});
