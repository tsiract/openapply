import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "./offline.js";

const home = mkdtempSync(join(tmpdir(), "oa-applymode-"));
process.env.OPENAPPLY_HOME = home;

const db = await import("../src/db.js");
const { applyMode, easyApplyAllowed, saveFileConfig } = await import("../src/ask.js");
const { inspectForm } = await import("../src/apply/engine.js");
const { startServer } = await import("../src/server/http.js");

const H = { "x-openapply": "1", "content-type": "application/json" };
let srv: Awaited<ReturnType<typeof startServer>>;
before(async () => { srv = await startServer(0, {}); });
after(async () => { await srv.close(); });

const j = async (path: string, init?: RequestInit) => {
  const r = await fetch(srv.url + path, init);
  return { status: r.status, body: await r.json() as any };
};

test("default: applyMode is all, Easy Apply is allowed, GET /api/settings agrees", async () => {
  assert.equal(applyMode(), "all");
  assert.equal(easyApplyAllowed(), true);
  const r = await j("/api/settings");
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { applyMode: "all" });
});

test("PUT /api/settings saves the mode and leaves the rest of ask.json alone", async () => {
  writeFileSync(join(home, "ask.json"), JSON.stringify({ provider: "openai", apiKey: "sk-keep" }) + "\n");
  const r = await j("/api/settings", { method: "PUT", headers: H, body: JSON.stringify({ applyMode: "direct" }) });
  assert.equal(r.status, 200);
  assert.equal(r.body.applyMode, "direct");
  const onDisk = JSON.parse(readFileSync(join(home, "ask.json"), "utf8"));
  assert.equal(onDisk.apiKey, "sk-keep", "the API key must survive a settings write");
  assert.equal(onDisk.provider, "openai");
  assert.equal(applyMode(), "direct");
  assert.equal(easyApplyAllowed(), false);
  assert.equal((await j("/api/settings")).body.applyMode, "direct");
});

test("PUT /api/settings rejects an unknown mode, and a mutating request without the header", async () => {
  assert.equal((await j("/api/settings", { method: "PUT", headers: H, body: JSON.stringify({ applyMode: "sometimes" }) })).status, 400);
  assert.equal((await j("/api/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ applyMode: "all" }) })).status, 403);
});

test("direct forms only refuses a LinkedIn Easy Apply job before any browser opens", async () => {
  db.upsertJobs([{
    id: "other:linkedin:900001", ats: "other", boardSlug: "linkedin", company: "Acme", title: "Engineer",
    location: "Remote", remote: true, description: "x".repeat(900),
    url: "https://www.linkedin.com/jobs/view/900001/", applyUrl: "https://www.linkedin.com/jobs/view/900001/",
  }]);
  saveFileConfig({ applyMode: "direct" });
  await assert.rejects(() => inspectForm("other:linkedin:900001"), /Easy Apply is off/);
  saveFileConfig({ applyMode: "all" });
  assert.equal(easyApplyAllowed(), true);
});
