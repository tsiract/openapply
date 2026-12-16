import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "./offline.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

// A brand-new user: no profile, no resume, no job index.
const home = mkdtempSync(join(tmpdir(), "oa-first-run-"));
process.env.OPENAPPLY_HOME = home;
const { startServer } = await import("../src/server/http.js");
const { paths } = await import("../src/paths.js");

let srv: Awaited<ReturnType<typeof startServer>>;
const uiDir = mkdtempSync(join(tmpdir(), "oa-ui-first-run-"));
before(async () => { srv = await startServer(0, { uiDir }); });
after(async () => { await srv.close(); });

const j = async (path: string, init: RequestInit = {}) => {
  const r = await fetch(srv.url + path, init);
  return { status: r.status, body: await r.json() as any };
};

async function mcp<T>(fn: (call: (name: string, args?: object) => Promise<any>) => Promise<T>): Promise<T> {
  const client = new Client({ name: "test", version: "0" });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: ["--import", "tsx", "--import", "./test/offline.ts", "src/mcp.ts"],
    env: { ...process.env, OPENAPPLY_HOME: home } as Record<string, string>,
  }));
  try {
    return await fn(async (name, args = {}) => client.callTool({ name, arguments: args as Record<string, unknown> }));
  } finally { await client.close(); }
}

test("GET /api/setup gives the dashboard get_started's own answer, plus how to connect an agent", async () => {
  const s = await j("/api/setup");
  assert.equal(s.status, 200);
  assert.equal(s.body.profile.hasResume, false);
  assert.ok(s.body.profile.missing.includes("workAuthorizedUS"));
  assert.equal(s.body.index.open, 0);
  assert.equal(s.body.hasTargets, false);
  const claude = s.body.agent.agents.find((a: any) => a.name === "Claude Code");
  assert.match(claude.command, /^claude mcp add -s user openapply -- node .*dist[/\\]mcp\.js$/);
  assert.ok(s.body.agent.agents.some((a: any) => /^codex mcp add openapply -- node .*dist[/\\]mcp\.js$/.test(a.command || "")), "Codex is offered too");
  assert.ok(s.body.agent.agents.some((a: any) => a.json && /mcp\.js/.test(a.json)), "a JSON snippet for other MCP clients");
  assert.equal(s.body.agent.connected, false);

  const started = await mcp(async call => JSON.parse(((await call("get_started")) as any).content[0].text));
  assert.deepEqual(started.next, s.body.next, "the tool and the dashboard share one computation");
  assert.match(started.next[0], /import_resume/);
  assert.doesNotMatch(started.next[1], /\bresume\b/, "the resume step is already listed, so the profile ask leaves it out");
  assert.match(started.next[1], /firstName.*workAuthorizedUS/);
  assert.equal((await j("/api/setup")).body.agent.connected, true, "an agent calling get_started counts as connected");
});

test("list_matches on a new home still returns rows ([]) and adds a note saying what is missing and which tool to call", async () => {
  const r: any = await mcp(call => call("list_matches"));
  assert.ok(!r.isError);
  assert.deepEqual(JSON.parse(r.content[0].text), [], "callers that parse the first block still get the rows array");
  const note = r.content[1]?.text as string;
  assert.match(note, /No resume yet.*import_resume/);
  assert.match(note, /target roles.*update_profile/);
  assert.match(note, /job index is empty.*sync_jobs/);
});

const RESUME = `Jane Doe
jane@example.com | 555-010-0000 | Brooklyn, NY

Experience
Globex | Software Engineer | 2021 - 2024
- Built TypeScript integrations for 12 enterprise customers

Education
State University | B.S. Computer Science | 2017 - 2021

Skills
TypeScript, React, SQL
`;
const postResume = (body: unknown, headers: Record<string, string> = { "X-OpenApply": "1" }) =>
  j("/api/resume", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

test("POST /api/resume imports pasted text or a file through import_resume's code path and returns the parsed resume", async () => {
  assert.equal((await postResume({ text: RESUME }, {})).status, 403, "needs the X-OpenApply header");
  assert.equal((await postResume({ name: "resume.exe", data: Buffer.from("x").toString("base64") })).status, 400);
  assert.equal((await postResume({ text: "  " })).status, 400);

  const pasted = await postResume({ text: RESUME });
  assert.equal(pasted.status, 200, JSON.stringify(pasted.body));
  assert.equal(pasted.body.resume.experience[0].company, "Globex");
  assert.equal((await j("/api/setup")).body.profile.hasResume, true);

  const file = await postResume({ name: "jane.md", data: Buffer.from(RESUME.replace("Globex", "Initech")).toString("base64"), replace: true });
  assert.equal(file.status, 200, JSON.stringify(file.body));
  assert.equal((await j("/api/profile")).body.resume.experience[0].company, "Initech");
});

test("POST /api/resume will not overwrite a saved resume unless asked to replace it, and backs the old one up first", async () => {
  const backupsIn = () => readdirSync(home).filter(f => f !== "resume.json" && f !== "resume-source.txt" && f.startsWith("resume"));
  const earlier = backupsIn();
  const before = readFileSync(paths.resume, "utf8");
  const beforeSource = readFileSync(paths.resumeSource, "utf8");
  const refused = await postResume({ text: RESUME.replace("Globex", "Hooli") });
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /already have a resume/i);
  assert.equal(readFileSync(paths.resume, "utf8"), before, "the saved resume is untouched");
  assert.deepEqual(backupsIn(), earlier, "no backup without a replace");

  const replaced = await postResume({ text: RESUME.replace("Globex", "Hooli"), replace: true });
  assert.equal(replaced.status, 200, JSON.stringify(replaced.body));
  assert.equal((await j("/api/profile")).body.resume.experience[0].company, "Hooli");
  const backups = backupsIn().filter(f => !earlier.includes(f));
  const json = backups.find(f => f.endsWith(".json")), txt = backups.find(f => f.endsWith(".txt"));
  assert.ok(json && txt, `two backups beside the originals, got ${backups.join(", ")}`);
  assert.equal(readFileSync(join(home, json), "utf8"), before);
  assert.equal(readFileSync(join(home, txt), "utf8"), beforeSource);
});

test("POST /api/resume refuses a file over the size limit", async () => {
  const big = await postResume({ name: "big.pdf", data: "A".repeat(9_000_000) });
  assert.equal(big.status, 413);
});

test("list_matches' note drops what setup has since got: with a resume in, it names only targets and the index", async () => {
  const r: any = await mcp(call => call("list_matches"));
  assert.doesNotMatch(r.content[1].text, /import_resume/);
  assert.match(r.content[1].text, /sync_jobs/);
});
