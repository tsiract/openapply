import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = mkdtempSync(join(tmpdir(), "oa-public-"));
process.env.OPENAPPLY_HOME = join(root, "data");
process.env.OPENAPPLY_BACKUP_DIR = join(root, "backups");
const paths = await import("../src/paths.js");
const { TODO_MARK, TODO_RE } = await import("../src/todo.js");
const { draftPrompt, whyUsPrompt } = await import("../src/draft-prompt.js");
const tailor = await import("../src/tailor.js");
const db = await import("../src/db.js");
const { backup, restoreHelp } = await import("../src/backup.js");
const posix = process.platform !== "win32";

test("the TODO marker is neutral, and packs from older versions still count as open", () => {
  assert.equal(TODO_MARK, "TODO (you)");
  for (const v of ["TODO (you): why us", "TODO (Sam): one true reason", "todo (jane): salary", "Dear team, TODO (Sam)"]) assert.ok(TODO_RE.test(v), v);
  for (const v of ["Two weeks", "I keep a TODO list", "TODO: later", "TODO (" + "x".repeat(60) + ")"]) assert.ok(!TODO_RE.test(v), v);
  assert.deepEqual(tailor.packTodos({ answers: { a: "TODO (Sam): x", b: "TODO (you): y", c: "Done" } } as any), ["a", "b"]);
});

test("draft prompts name the user from the profile, never a built-in name", () => {
  const anon = draftPrompt("j1", "/r.pdf", "base", "default") + whyUsPrompt("j1");
  assert.match(anon, /for the user, using only/);
  assert.match(anon, /exactly "TODO \(you\): one specific, true reason\."/);
  const jane = draftPrompt("j1", "/r.pdf", "base", "default", "Jane") + whyUsPrompt("j1", undefined, "Jane");
  assert.match(jane, /for Jane, using only/);
  assert.match(jane, /Jane's real work/);
});

test("the claude command: the env override wins, else plain claude or the native installer's path", () => {
  assert.equal(paths.claudeBin({ OPENAPPLY_CLAUDE_BIN: "/opt/claude" }), "/opt/claude");
  const bin = paths.claudeBin({});
  assert.ok(bin === "claude" || /[\\/]\.local[\\/]bin[\\/]claude(\.exe)?$/.test(bin), bin);
});

test("the traecli command and the OPENAPPLY_AGENT switch: trae picks traecli and the auto model, else claude and sonnet", () => {
  assert.equal(paths.traeBin({ OPENAPPLY_TRAE_BIN: "/opt/traecli" }), "/opt/traecli");
  const bin = paths.traeBin({});
  assert.ok(bin === "traecli" || /[\\/]\.local[\\/]bin[\\/]traecli(\.exe)?$/.test(bin), bin);
  assert.equal(paths.agentCli({}), "claude");
  assert.equal(paths.agentCli({ OPENAPPLY_AGENT: "trae" }), "trae");
  assert.equal(paths.agentCli({ OPENAPPLY_AGENT: "traecli" }), "trae");
  assert.equal(paths.agentBin({ OPENAPPLY_AGENT: "trae", OPENAPPLY_TRAE_BIN: "/opt/traecli" }), "/opt/traecli");
  assert.equal(paths.agentBin({ OPENAPPLY_CLAUDE_BIN: "/opt/claude" }), "/opt/claude");
  assert.equal(paths.agentModel({ OPENAPPLY_AGENT: "trae" }), "auto");
  assert.equal(paths.agentModel({}), "sonnet");
  assert.equal(paths.agentModel({ OPENAPPLY_AGENT: "trae", OPENAPPLY_AGENT_MODEL: "gpt-5" }), "gpt-5");
});

test("the data folder is owner-only and JSON files are written whole", { skip: !posix }, () => {
  paths.ensureHome();
  assert.equal(statSync(paths.home()).mode & 0o777, 0o700);
  const f = join(paths.home(), "x.json");
  paths.writeFileAtomic(f, '{"a":1}\n');
  assert.equal(readFileSync(f, "utf8"), '{"a":1}\n');
  assert.equal(statSync(f).mode & 0o777, 0o600);
  assert.ok(!readdirSync(paths.home()).some(n => n.endsWith(".tmp")), "no temp file left behind");
});

test("backup copies a consistent database and the user's files, skips the browser profile, and prunes old ones", () => {
  paths.ensureHome();
  db.kvSet("probe", "kept");
  writeFileSync(paths.paths.profile, '{"firstName":"Jane"}\n');
  writeFileSync(join(paths.paths.browserProfile, "Cookies"), "secret");
  writeFileSync(join(paths.packDir("greenhouse:acme:1"), "pack.json"), "{}");
  const r = backup({ keep: 2 });
  assert.ok(r.dir.startsWith(join(root, "backups")));
  assert.ok(existsSync(join(r.dir, "profile.json")));
  assert.ok(existsSync(join(r.dir, "packs")));
  assert.ok(!existsSync(join(r.dir, "browser-profile")), "cookies stay out");
  assert.ok(!existsSync(join(r.dir, "openapply.db-wal")));
  const { DatabaseSync } = await_sqlite();
  const copy = new DatabaseSync(r.db, { readOnly: true });
  assert.deepEqual({ ...copy.prepare("SELECT v FROM kv WHERE k = 'probe'").get() as object }, { v: "kept" });
  copy.close();
  assert.match(restoreHelp(r.dir), /move .* aside/);
  assert.throws(() => backup({ dir: join(paths.home(), "inside") }), /outside the data folder/);
});

test("backup keeps only the newest n under the default folder", async () => {
  for (let i = 0; i < 3; i++) { await new Promise(res => setTimeout(res, 1100)); backup({ keep: 2 }); }
  assert.equal(readdirSync(join(root, "backups")).length, 2);
});

function await_sqlite() {
  return process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite");
}

test("the CLI does not print Node's SQLite experimental notice; other warnings still print", async () => {
  const { spawnSync } = await import("node:child_process");
  const cli = join(import.meta.dirname, "..", "src", "cli.ts");
  const env = { ...process.env, OPENAPPLY_HOME: join(root, "quiet"), NODE_NO_WARNINGS: "" };
  delete (env as any).NODE_NO_WARNINGS;
  const r = spawnSync(process.execPath, ["--import", "tsx", cli, "search", "engineer"], { env, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!/SQLite is an experimental/.test(r.stderr), r.stderr);
  const other = spawnSync(process.execPath, ["--import", "tsx", "-e", "await import(process.argv[1]); process.emitWarning('still shown', 'DeprecationWarning')", pathToFileURL(join(import.meta.dirname, "..", "src", "quiet.ts")).href], { env, encoding: "utf8" });
  assert.match(other.stderr, /still shown/);
});
