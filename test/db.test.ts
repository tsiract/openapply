import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.OPENAPPLY_HOME = mkdtempSync(join(tmpdir(), "oa-db-"));
const db = await import("../src/db.js");

const job = (id: string, title: string, extra: any = {}) => ({
  id: `greenhouse:acme:${id}`, ats: "greenhouse" as const, boardSlug: "acme", company: "Acme",
  title, location: "New York, NY", remote: false, description: "Build agents with TypeScript",
  url: "https://x", applyUrl: "https://x", ...extra,
});

test("upsert, search, close missing", () => {
  assert.equal(db.upsertJobs([job("1", "Forward Deployed Engineer"), job("2", "Account Executive", { remote: true })]), 2);
  assert.equal(db.upsertJobs([job("1", "Forward Deployed Engineer")]), 0);
  assert.equal(db.searchJobs({ query: "forward deployed" }).total, 1);
  assert.equal(db.searchJobs({ query: "typescript" }).total, 2);
  assert.equal(db.searchJobs({ remote: true }).jobs[0].title, "Account Executive");
  assert.equal(db.searchJobs({ query: 'a"b OR (' }).total >= 0, true);
  assert.equal(db.closeMissing("greenhouse", "acme", ["greenhouse:acme:1"]), 1);
  assert.equal(db.searchJobs({}).total, 1);
});

test("applications + events", () => {
  db.setApplication("greenhouse:acme:1", { status: "drafted" });
  db.setApplication("greenhouse:acme:1", { notes: "hi" });
  const a = db.getApplication("greenhouse:acme:1")!;
  assert.equal(a.status, "drafted");
  assert.equal(a.notes, "hi");
  assert.equal(db.listEvents("greenhouse:acme:1").length, 1);
  assert.equal(db.listApplications("drafted")[0].job?.title, "Forward Deployed Engineer");
});

test("searchJobs clamps limits and treats stopword-only queries as no match", () => {
  db.upsertJobs([job("clamp1", "Clamp Engineer"), job("clamp2", "Clamp Designer")]);
  const all = db.searchJobs({}).total;
  assert.ok(all >= 2);
  assert.equal(db.searchJobs({ query: "AND" }).total, 0);
  assert.equal(db.searchJobs({ query: "and or not" }).jobs.length, 0);
  assert.equal(db.searchJobs({ query: "   " }).total, all);
  assert.equal(db.searchJobs({ limit: -5 }).jobs.length, 1);
  assert.equal(db.searchJobs({ limit: 0 }).jobs.length, 1);
  assert.equal(db.searchJobs({ limit: 1e9 }).jobs.length, all);
  assert.equal(db.searchJobs({ limit: NaN }).jobs.length, Math.min(all, 20));
  assert.equal(db.searchJobs({ offset: -3 }).jobs[0].id, db.searchJobs({}).jobs[0].id);
  // postedWithinDays: negative / NaN / huge never crash or exclude everything wrongly
  assert.equal(db.searchJobs({ postedWithinDays: NaN }).total, all);
  assert.equal(db.searchJobs({ postedWithinDays: Infinity }).total, all);
  assert.equal(db.searchJobs({ postedWithinDays: 1e12 }).total, all);
  assert.equal(db.searchJobs({ postedWithinDays: -10 }).total, all); // clamps to 1 day; freshly seen jobs stay
});

// ---- the one-time name repair, with two real processes on one database ----
const { spawn } = await import("node:child_process");
const dbSrc = new URL("../src/db.ts", import.meta.url).href;
/** Run a script in a child node (tsx loaded) with OPENAPPLY_HOME = home; resolves on the first stdout line that is `until`, else on exit. */
function child(home: string, code: string, until?: string): { line: Promise<string>; exit: Promise<string> } {
  const p = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", code], { env: { ...process.env, OPENAPPLY_HOME: home }, cwd: process.cwd() });
  let out = "";
  let seen: (s: string) => void;
  const line = new Promise<string>(r => { seen = r; });
  p.stdout.on("data", d => { out += d; if (until && out.includes(until)) seen(out); });
  p.stderr.on("data", d => { out += d; });
  const exit = new Promise<string>(r => p.on("exit", () => { seen(out); r(out); }));
  return { line, exit };
}
const MITEK = "lever:ironcladhq:r1";
/** A database whose name repair has not run yet, holding one row in the old slug form. */
async function unrepaired(): Promise<string> {
  const home = mkdtempSync(join(tmpdir(), "oa-db-repair-"));
  await child(home, `const db = await import(${JSON.stringify(dbSrc)});
    db.upsertJobs([{ id: ${JSON.stringify(MITEK)}, ats: "lever", boardSlug: "ironcladhq", company: "Ironcladhq", title: "Engineer", location: "NYC", remote: false, description: "d", url: "https://x", applyUrl: "https://x" }]);
    db.getDb().exec("DELETE FROM kv WHERE k LIKE 'slug_names%'"); db.closeDb();`).exit;
  return home;
}
/** Another process holding the write lock for `ms`, then (setFlag) recording the repair as done before it commits. */
const holder = (home: string, ms: number, setFlag: boolean) => child(home, `import { DatabaseSync } from "node:sqlite";
  const d = new DatabaseSync(${JSON.stringify(join(home, "openapply.db"))}); d.exec("BEGIN IMMEDIATE"); console.log("locked");
  setTimeout(() => { ${setFlag ? `d.exec("INSERT OR REPLACE INTO kv (k, v) VALUES ('slug_names_v3', 'x')");` : ""} d.exec("COMMIT"); }, ${ms});`, "locked");
const open = (home: string) => child(home, `const db = await import(${JSON.stringify(dbSrc)});
  try { db.getDb(); console.log(JSON.stringify({ ok: true, name: db.getJob(${JSON.stringify(MITEK)})?.company, done: db.kvGet("slug_names_v3") !== undefined })); }
  catch (e) { console.log(JSON.stringify({ ok: false, error: e.message })); }`).exit.then(s => JSON.parse(s.trim().split("\n").filter(l => l.trim().startsWith("{")).pop()!));

test("opening the database while another process holds the write lock never fails: the name repair waits for a later open", async () => {
  const home = await unrepaired();
  const h = holder(home, 6000, false);
  await h.line;
  const r = await open(home);
  await h.exit;
  assert.deepEqual(r, { ok: true, name: "Ironcladhq", done: false }, "skipped for this process, not an error");
  assert.deepEqual(await open(home), { ok: true, name: "Ironclad", done: true }, "the next open repairs");
});

test("opening the database while another process finishes the name repair does not run it again", async () => {
  const home = await unrepaired();
  const h = holder(home, 1500, true);
  await h.line;
  const r = await open(home);
  await h.exit;
  assert.deepEqual(r, { ok: true, name: "Ironcladhq", done: true }, "the done flag is read again once the lock is ours");
});
