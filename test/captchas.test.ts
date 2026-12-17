import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "./offline.js";

const home = mkdtempSync(join(tmpdir(), "oa-captcha-"));
process.env.OPENAPPLY_HOME = home;

const db = await import("../src/db.js");
const { primaryKind, recordCaptcha, getCaptcha, listCaptchas, setCaptchaStatus, pendingCaptchas } = await import("../src/captchas.js");
const { startServer } = await import("../src/server/http.js");

const job = (id: string) => ({
  id, ats: "greenhouse" as const, boardSlug: "acme", company: "Acme", title: "Engineer",
  location: "Remote", remote: true, description: "x".repeat(900), url: `https://x/${id}`, applyUrl: `https://x/${id}`,
});

const SRC = new URL("../src/", import.meta.url);
const H = { "x-openapply": "1", "content-type": "application/json" };
let srv: Awaited<ReturnType<typeof startServer>>;
before(async () => {
  db.upsertJobs([job("greenhouse:acme:1"), job("greenhouse:acme:2")]);
  srv = await startServer(0, {
    // A stub engine: reopening a form here must not launch a browser.
    importer: async (name: string) => name.includes("apply/engine")
      ? { inspectForm: async (id: string) => ({ jobId: id, adapter: "generic", url: `https://x/${id}`, fields: [], missing: [], captchaDetected: true }) }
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

test("primaryKind picks the interactive kind, not the invisible/badge variant", () => {
  assert.equal(primaryKind(["recaptcha"]), "recaptcha");
  assert.equal(primaryKind(["hcaptcha:invisible", "hcaptcha"]), "hcaptcha");
  assert.equal(primaryKind(["recaptcha:badge"]), "recaptcha");
  assert.equal(primaryKind(["turnstile", "turnstile:invisible"]), "turnstile");
  assert.equal(primaryKind([]), "other");
});

test("recordCaptcha records a pending row; re-recording bumps attempts and keeps one row", () => {
  const r1 = recordCaptcha(job("greenhouse:acme:1"), ["recaptcha"]);
  assert.equal(r1.jobId, "greenhouse:acme:1");
  assert.equal(r1.kind, "recaptcha");
  assert.equal(r1.status, "pending");
  assert.equal(r1.attempts, 1);
  assert.equal(getCaptcha("greenhouse:acme:1")?.company, "Acme");
  assert.equal(listCaptchas().length, 1);

  const r2 = recordCaptcha(job("greenhouse:acme:1"), ["recaptcha", "recaptcha:badge"]);
  assert.equal(r2.attempts, 2);
  assert.deepEqual(r2.kinds, ["recaptcha", "recaptcha:badge"]);
  assert.equal(listCaptchas().length, 1, "the job id is the key: re-detection refreshes, it does not add");
  assert.ok(pendingCaptchas() >= 1);
});

test("a solved challenge that throws again goes back to pending", () => {
  setCaptchaStatus("greenhouse:acme:1", "solved");
  assert.equal(getCaptcha("greenhouse:acme:1")?.status, "solved");
  assert.equal(recordCaptcha(job("greenhouse:acme:1"), ["recaptcha"]).status, "pending");
});

test("setCaptchaStatus rejects an unknown job", () => {
  assert.throws(() => setCaptchaStatus("greenhouse:acme:nope", "skipped"), /No captcha recorded/);
});

test("GET /api/captchas lists rows with a pending count; an unknown status is a 400", async () => {
  recordCaptcha(job("greenhouse:acme:2"), ["hcaptcha"]);
  const all = await j("/api/captchas");
  assert.equal(all.status, 200);
  assert.equal(typeof all.body.pending, "number");
  assert.ok(all.body.captchas.some((c: any) => c.jobId === "greenhouse:acme:1"));
  assert.ok(all.body.captchas.some((c: any) => c.jobId === "greenhouse:acme:2"));
  assert.equal((await j("/api/captchas?status=bogus")).status, 400);
  const skipped = await j("/api/captchas?status=skipped");
  assert.equal(skipped.status, 200);
  assert.ok(skipped.body.captchas.every((c: any) => c.status === "skipped"));
});

test("POST /api/captchas/:jobId sets the status; an unknown job is a 404 and a bad status a 400", async () => {
  const r = await post(`/api/captchas/${enc("greenhouse:acme:2")}`, { status: "skipped" });
  assert.equal(r.status, 200);
  assert.equal(r.body.status, "skipped");
  assert.equal(getCaptcha("greenhouse:acme:2")?.status, "skipped");
  assert.equal((await post(`/api/captchas/${enc("greenhouse:acme:2")}`, { status: "nope" })).status, 400);
  assert.equal((await post(`/api/captchas/${enc("greenhouse:acme:nope")}`, { status: "skipped" })).status, 404);
});

test("POST /api/captchas/:jobId/reopen marks it solving and hands back the reopened form", async () => {
  const r = await post(`/api/captchas/${enc("greenhouse:acme:1")}/reopen`);
  assert.equal(r.status, 200);
  assert.equal(r.body.reopened, true);
  assert.equal(getCaptcha("greenhouse:acme:1")?.status, "solving");
  assert.equal((await post(`/api/captchas/${enc("greenhouse:acme:nope")}/reopen`)).status, 404);
});
