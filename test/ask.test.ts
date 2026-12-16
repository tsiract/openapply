import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "./offline.js";

const home = mkdtempSync(join(tmpdir(), "oa-ask-"));
process.env.OPENAPPLY_HOME = home;
const db = await import("../src/db.js");
const { ask, askConfig, askContext, askStatus, validateMessages, validateThread, run, terseMode, ASK_TOOLS,
  loadAskThread, saveAskThread, clearAskThread, compactMessages, estimateTokens, threadTokens, compactAt, askTimeoutMs, toolStatus } = await import("../src/ask.js");
const { saveProfile, saveResume } = await import("../src/profile.js");
const { startServer } = await import("../src/server/http.js");

const ID = "greenhouse:acme:1";
db.upsertJobs([{ id: ID, ats: "greenhouse" as const, boardSlug: "acme", company: "Acme", title: "Forward Deployed Engineer",
  location: "NYC", remote: false, description: "Own customer integrations end to end.", url: "https://x", applyUrl: "https://x" }]);
saveResume({ name: "Jordan Reyes", contact: { email: "jordan@example.com", phone: "555-0100" },
  experience: [{ company: "Globex", title: "Solutions Engineer", start: "2022", end: "2024", bullets: ["Shipped 8 integrations"] }], education: [], skills: [] } as any);
saveProfile({ firstName: "Jordan", lastName: "Reyes", email: "jordan@example.com", salaryExpectation: "$150K", eeo: { gender: "Decline" },
  targets: { titles: ["Forward Deployed Engineer"] } } as any);

const servers: Server[] = [];
after(() => { for (const s of servers) { s.close(); s.closeAllConnections(); } });
async function fake(handler: (req: IncomingMessage, body: any) => { status?: number; type: string; body: string }) {
  const seen: any[] = [];
  const s = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
    seen.push({ url: req.url, headers: req.headers, body });
    const r = handler(req, body);
    res.writeHead(r.status ?? 200, { "content-type": r.type });
    res.end(r.body);
  });
  await new Promise<void>(ok => s.listen(0, "127.0.0.1", ok));
  servers.push(s);
  return { url: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, seen };
}
const collect = async (it: AsyncIterable<string>) => { let s = ""; for await (const t of it) s += t; return s; };
const Q = [{ role: "user" as const, content: "Which project should I lead with?" }];
const noClaude = { hasClaude: () => false };

test("provider choice: claude command first, then keys; ask status never carries the key", () => {
  assert.equal(askConfig({ hasClaude: () => true, env: { ANTHROPIC_API_KEY: "k" } }).config?.provider, "claude-cli");
  assert.equal(askConfig({ ...noClaude, env: { ANTHROPIC_API_KEY: "k" } }).config?.provider, "anthropic");
  assert.equal(askConfig({ ...noClaude, env: { ANTHROPIC_API_KEY: "k" } }).config?.model, "claude-opus-5-5");
  assert.equal(askConfig({ ...noClaude, env: { OPENAI_API_KEY: "k", OPENAPPLY_ASK_MODEL: "m" } }).config?.provider, "openai");
  assert.match(askConfig({ ...noClaude, env: { OPENAI_API_KEY: "k" } }).reason!, /OPENAPPLY_ASK_MODEL/);
  assert.match(askConfig({ ...noClaude, env: {} }).reason!, /Install Claude Code|install Claude Code/);
  assert.equal(askConfig({ hasClaude: () => true, env: { OPENAPPLY_ASK_PROVIDER: "openai", OPENAI_API_KEY: "k", OPENAPPLY_ASK_MODEL: "m" } }).config?.provider, "openai");
  assert.match(askConfig({ env: { OPENAPPLY_ASK_PROVIDER: "bard" } }).reason!, /Unknown Ask provider/);
  const st = askStatus({ ...noClaude, env: { ANTHROPIC_API_KEY: "sk-secret" } });
  assert.equal(st.available, true);
  assert.ok(!JSON.stringify(st).includes("sk-secret"));
  assert.equal(askStatus({ ...noClaude, env: {} }).available, false);
});

test("ask.json overrides the environment", () => {
  writeFileSync(join(home, "ask.json"), JSON.stringify({ provider: "openai", model: "local-model", apiKey: "file-key", baseUrl: "http://127.0.0.1:1234/v1" }));
  try {
    const { config } = askConfig({ hasClaude: () => true, env: { ANTHROPIC_API_KEY: "k" } });
    assert.deepEqual(config, { provider: "openai", model: "local-model", apiKey: "file-key", baseUrl: "http://127.0.0.1:1234/v1" });
    assert.equal(askStatus({ env: {} }).sendsTo, "127.0.0.1:1234");
  } finally { writeFileSync(join(home, "ask.json"), "{}"); }
});

test("context holds the posting and resume, not contact details, EEO answers or the salary ask", async () => {
  const ctx = await askContext(ID, "Describe a complex project.");
  assert.match(ctx, /Own customer integrations end to end/);
  assert.match(ctx, /Shipped 8 integrations/);
  assert.match(ctx, /<form_question_in_focus>\nDescribe a complex project\./);
  for (const secret of ["jordan@example.com", "555-0100", "$150K", "Decline"]) assert.ok(!ctx.includes(secret), secret);
});

test("the Ask panel is told the name the user goes by, not the legal first name", async () => {
  const profileBlock = async () => (await askContext(ID)).match(/<profile>\n([\s\S]*?)\n<\/profile>/)![1];
  assert.equal(JSON.parse(await profileBlock()).name, "Jordan", "no preferred name: the first name");
  saveProfile({ preferredName: "Jo" } as any);
  try {
    const p = JSON.parse(await profileBlock());
    assert.equal(p.name, "Jo");
    assert.ok(!JSON.stringify(p).includes("Jordan"));
  } finally { saveProfile({ preferredName: "" } as any); }
});

test("about.md rides along with every question and the status says so", async () => {
  assert.equal(askStatus({ hasClaude: () => true, env: {} }).about, false);
  writeFileSync(join(home, "about.md"), "At Globex the hardest integration was the Initech ledger sync.\n");
  try {
    assert.match(await askContext(ID), /<about_user>\nAt Globex the hardest integration was the Initech ledger sync\.\n<\/about_user>/);
    assert.equal(askStatus({ hasClaude: () => true, env: {} }).about, true);
  } finally { writeFileSync(join(home, "about.md"), ""); }
  assert.ok(!(await askContext(ID)).includes("about_user"));
});

test("a listed connector adds its read tools for claude-cli only; unlisted, the run stays strict", async () => {
  const script = `console.log(JSON.stringify({type:"stream_event",event:{type:"content_block_delta",delta:{type:"text_delta",text:"ok"}}}));console.log(JSON.stringify({type:"result"}))`;
  let args: string[] = [];
  const deps = { hasClaude: () => true, env: {}, spawn: (_c: string, a: string[], o: object) => { args = a; return spawn(process.execPath, ["-e", script], o); } };
  await collect(ask(ID, Q, {}, deps));
  assert.ok(args.includes("--strict-mcp-config"));
  assert.ok(!args.join(" ").includes("Granola"));
  writeFileSync(join(home, "ask.json"), JSON.stringify({ connectors: ["Granola", "nonsense"] }));
  try {
    await collect(ask(ID, Q, {}, deps));
    const allowed = args[args.indexOf("--allowedTools") + 1].split(",");
    assert.ok(!args.includes("--strict-mcp-config"));
    assert.ok(allowed.includes("mcp__claude_ai_Granola__search_meetings"));
    assert.equal(args[args.indexOf("--tools") + 1], "ToolSearch");
    assert.ok(allowed.every(t => !/create|add_|remove|update|generate|give_|save|submit|fill/.test(t.replace(/^mcp__[a-zA-Z_]+?__/, ""))), allowed.join());
    assert.match(args[args.indexOf("--system-prompt") + 1], /Granola meeting notes/);
    assert.deepEqual(askStatus(deps).reads, ["your Granola meeting notes"]);
    // an API provider never gets connectors
    assert.equal(askStatus({ hasClaude: () => false, env: { ANTHROPIC_API_KEY: "k" } }).reads, undefined);
  } finally { writeFileSync(join(home, "ask.json"), "{}"); }
});

test("messages must start and end with the user", () => {
  assert.throws(() => validateMessages([]));
  assert.throws(() => validateMessages([{ role: "assistant", content: "hi" }]));
  assert.throws(() => validateMessages([{ role: "user", content: "a" }, { role: "assistant", content: "b" }]));
  assert.throws(() => validateMessages([{ role: "system", content: "a" }]));
  assert.equal(validateMessages([{ role: "user", content: "a", extra: 1 }])[0].content, "a");
});

test("claude-cli: streams text deltas, sends the prompt on stdin, allows only read tools", async () => {
  let args: string[] = [];
  const script = `let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{
    const out=o=>console.log(JSON.stringify(o));
    out({type:"system",subtype:"init"});
    out({type:"stream_event",event:{type:"content_block_delta",delta:{type:"text_delta",text:"Lead with "}}});
    out({type:"stream_event",event:{type:"content_block_delta",delta:{type:"text_delta",text:s.includes("Which project")&&s.includes("<posting>")?"Globex.":"MISSING"}}});
    out({type:"result",is_error:false});});`;
  const deps = { hasClaude: () => true, env: {}, spawn: (_cmd: string, a: string[], o: object) => { args = a; return spawn(process.execPath, ["-e", script], o); } };
  assert.equal(await collect(ask(ID, Q, {}, deps)), "Lead with Globex.");
  assert.equal(args[args.indexOf("--allowedTools") + 1], ASK_TOOLS.join(","));
  assert.ok(ASK_TOOLS.every(t => !/save|update|submit|fill|log_|draft|import|apply_/.test(t.replace("mcp__openapply__", ""))));
  assert.equal(args[args.indexOf("--tools") + 1], "");
  assert.equal(args[args.indexOf("--setting-sources") + 1], "");
});

test("claude-cli: an error result is thrown", async () => {
  const script = `console.log(JSON.stringify({type:"result",is_error:true,result:"Not logged in"}))`;
  const deps = { hasClaude: () => true, env: {}, spawn: (_c: string, _a: string[], o: object) => spawn(process.execPath, ["-e", script], o) };
  await assert.rejects(collect(ask(ID, Q, {}, deps)), /Not logged in/);
});

test("provider choice: OPENAPPLY_AGENT=trae puts TraeCode CLI first, and its model defaults to auto", () => {
  const deps = { hasClaude: () => true, hasTrae: () => true, env: { OPENAPPLY_AGENT: "trae" } };
  const { config } = askConfig(deps);
  assert.equal(config?.provider, "trae-cli");
  assert.equal(config?.model, "auto");
  assert.equal(askConfig({ hasTrae: () => true, env: { OPENAPPLY_AGENT: "trae", OPENAPPLY_ASK_MODEL: "gpt-5" } }).config?.model, "gpt-5");
  // selected but missing, with claude installed: it falls back to claude; selected by name, it says so.
  assert.equal(askConfig({ hasClaude: () => true, hasTrae: () => false, env: { OPENAPPLY_AGENT: "trae" } }).config?.provider, "claude-cli");
  assert.match(askConfig({ hasTrae: () => false, env: { OPENAPPLY_ASK_PROVIDER: "trae-cli" } }).reason!, /traecli command was not found/);
  const st = askStatus({ hasTrae: () => true, env: { OPENAPPLY_AGENT: "trae" } });
  assert.equal(st.available, true);
  assert.equal(st.label, "TraeCode CLI");
  assert.match(st.sendsTo!, /TraeCode login/);
});

test("trae-cli: streams the answer from JSONL events, prompt on stdin, auto model, read-only sandbox and the OpenApply MCP server", async () => {
  let args: string[] = [];
  const script = `let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{
    const out=o=>console.log(JSON.stringify(o));
    out({type:"thread.started"});
    out({type:"item.completed",item:{type:"agent_message",text:s.includes("Which project")&&s.includes("<posting>")?"Lead with Globex.":"MISSING"}});
    out({type:"turn.completed"});});`;
  const deps = { hasTrae: () => true, env: { OPENAPPLY_AGENT: "trae" }, spawn: (_c: string, a: string[], o: object) => { args = a; return spawn(process.execPath, ["-e", script], o); } };
  assert.equal(await collect(ask(ID, Q, {}, deps)), "Lead with Globex.");
  assert.equal(args[0], "exec");
  assert.ok(args.includes("--json"));
  assert.equal(args[args.indexOf("-m") + 1], "auto");
  assert.equal(args[args.indexOf("--sandbox") + 1], "read-only");
  assert.ok(args.includes("--skip-git-repo-check"));
  const cfg = args.flatMap((a, i) => a === "-c" ? [args[i + 1]] : []);
  assert.ok(cfg.some(c => c.startsWith("mcp_servers.openapply.command=")), cfg.join("; "));
  assert.ok(cfg.some(c => /^mcp_servers\.openapply\.args=\[".*mcp\.js"\]$/.test(c)), cfg.join("; "));
  const tools = cfg.find(c => c.startsWith("mcp_servers.openapply.enabled_tools="))!;
  assert.deepEqual(JSON.parse(tools.slice("mcp_servers.openapply.enabled_tools=".length)), ASK_TOOLS.map(t => t.replace("mcp__openapply__", "")));
  assert.ok(ASK_TOOLS.every(t => !/save|update|submit|fill|log_|draft|import|apply_/.test(t.replace("mcp__openapply__", ""))));
});

test("trae-cli: a turn.failed event is thrown", async () => {
  const script = `console.log(JSON.stringify({type:"turn.failed",error:{message:"Not logged in"}}))`;
  const deps = { hasTrae: () => true, env: { OPENAPPLY_AGENT: "trae" }, spawn: (_c: string, _a: string[], o: object) => spawn(process.execPath, ["-e", script], o) };
  await assert.rejects(collect(ask(ID, Q, {}, deps)), /Not logged in/);
});

test("terse skill: ask.json/OPENAPPLY_TERSE pick the mode, and run() appends it to the system prompt for every provider", async () => {
  writeFileSync(join(home, "ask.json"), "{}");
  assert.equal(terseMode(undefined), "off");
  assert.equal(terseMode("CAVEMAN"), "caveman");
  assert.equal(terseMode("true"), "terse");
  assert.equal(terseMode("nope"), "off");
  // OPENAPPLY_TERSE when ask.json is silent; off stays off the config.
  assert.equal(askConfig({ hasClaude: () => true, env: { OPENAPPLY_TERSE: "caveman" } }).config?.terse, "caveman");
  assert.equal(askConfig({ hasClaude: () => true, env: { OPENAPPLY_TERSE: "off" } }).config?.terse, undefined);
  // ask.json `terse` wins over the env.
  writeFileSync(join(home, "ask.json"), JSON.stringify({ terse: "caveman" }));
  try {
    assert.equal(askConfig({ hasClaude: () => true, env: { OPENAPPLY_TERSE: "terse" } }).config?.terse, "caveman");
    assert.equal(askStatus({ hasClaude: () => true, env: {} }).terse, "caveman");
  } finally { writeFileSync(join(home, "ask.json"), "{}"); }
  // run() adds the skill to the system prompt once; off leaves it exactly as it was.
  const systemOf = async (terse?: "terse" | "caveman") => {
    let system = "";
    await collect(run({ config: { provider: "claude-cli", terse }, system: "BASE", context: "", messages: Q }, { stream: (r: any) => (async function* () { system = r.system; })() }));
    return system;
  };
  assert.equal(await systemOf(undefined), "BASE");
  const terse = await systemOf("terse");
  assert.match(terse, /^BASE\n\nOutput style: terse\./);
  assert.match(terse, /answer block/); // the user's own sent text is never compressed
  assert.match(await systemOf("caveman"), /^BASE\n\nOutput style: caveman\./);
  // End to end: the env reaches the provider through ask().
  let seen = "";
  await collect(ask(ID, Q, {}, { hasClaude: () => true, env: { OPENAPPLY_TERSE: "caveman" }, stream: (r: any) => (async function* () { seen = r.system; })() }));
  assert.match(seen, /Output style: caveman/);
});

test("trae-cli: the terse skill opens the prompt it writes on stdin", async () => {
  const script = `let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{console.log(JSON.stringify({type:"item.completed",item:{type:"agent_message",text:s.includes("Output style: caveman")?"ok":"NO"}}));});`;
  const deps = { hasTrae: () => true, env: { OPENAPPLY_AGENT: "trae", OPENAPPLY_TERSE: "caveman" }, spawn: (_c: string, _a: string[], o: object) => spawn(process.execPath, ["-e", script], o) };
  assert.equal(await collect(ask(ID, Q, {}, deps)), "ok");
});

test("openai: streams chat completion deltas from any compatible endpoint", async () => {
  const sse = ["Lead ", "with Globex."].map(t => `data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`).join("") + "data: [DONE]\n\n";
  const srv = await fake(() => ({ type: "text/event-stream", body: sse }));
  const env = { OPENAPPLY_ASK_PROVIDER: "openai", OPENAI_API_KEY: "sk-test", OPENAI_BASE_URL: `${srv.url}/v1`, OPENAPPLY_ASK_MODEL: "some-model" };
  assert.equal(await collect(ask(ID, Q, {}, { env })), "Lead with Globex.");
  const { url, headers, body } = srv.seen[0];
  assert.equal(url, "/v1/chat/completions");
  assert.equal(headers.authorization, "Bearer sk-test");
  assert.equal(body.model, "some-model");
  assert.equal(body.messages[0].role, "system");
  assert.match(body.messages[1].content, /<posting>[\s\S]*Which project/);
});

test("openai: a failed request names the host and the reason", async () => {
  const srv = await fake(() => ({ status: 401, type: "application/json", body: JSON.stringify({ error: { message: "bad key" } }) }));
  const env = { OPENAPPLY_ASK_PROVIDER: "openai", OPENAI_API_KEY: "k", OPENAI_BASE_URL: srv.url, OPENAPPLY_ASK_MODEL: "m" };
  await assert.rejects(collect(ask(ID, Q, {}, { env })), /answered 401: bad key/);
});

test("anthropic: streams through the SDK with the default model and refusal fallback", async () => {
  const ev = (type: string, data: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
  const usage = { input_tokens: 1, output_tokens: 1 };
  const sse = ev("message_start", { message: { id: "msg_1", type: "message", role: "assistant", model: "claude-opus-5-5", content: [], stop_reason: null, stop_sequence: null, usage } })
    + ev("content_block_start", { index: 0, content_block: { type: "text", text: "" } })
    + ev("content_block_delta", { index: 0, delta: { type: "text_delta", text: "Lead with " } })
    + ev("content_block_delta", { index: 0, delta: { type: "text_delta", text: "Globex." } })
    + ev("content_block_stop", { index: 0 })
    + ev("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 5 } })
    + ev("message_stop", {});
  const srv = await fake(() => ({ type: "text/event-stream", body: sse }));
  const env = { OPENAPPLY_ASK_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "sk-ant-test", ANTHROPIC_BASE_URL: srv.url };
  assert.equal(await collect(ask(ID, Q, {}, { env })), "Lead with Globex.");
  const { headers, body } = srv.seen[0];
  assert.match(String(headers["x-api-key"] ?? headers.authorization), /sk-ant-test$/); // the SDK picks the header
  assert.equal(body.model, "claude-opus-5-5");
  assert.equal(body.fallbacks, "default");
  assert.match(String(headers["anthropic-beta"]), /server-side-fallback-2026-07-01/);
  assert.equal(body.stream, true);
  assert.match(body.messages[0].content, /<posting>[\s\S]*Which project/);
});

test("POST /api/jobs/:id/ask streams JSON lines; GET /api/ask reports the provider", async () => {
  const askDeps = { hasClaude: () => true, env: {}, stream: async function* () { yield "Lead with "; yield "Globex."; } };
  const srv = await startServer(0, { askDeps });
  const H = { "x-openapply": "1", "content-type": "application/json" };
  try {
    const st = await (await fetch(`${srv.url}/api/ask`)).json() as any;
    assert.equal(st.provider, "claude-cli");
    const path = `${srv.url}/api/jobs/${encodeURIComponent(ID)}/ask`;
    const r = await fetch(path, { method: "POST", headers: H, body: JSON.stringify({ messages: Q }) });
    assert.equal(r.status, 200);
    assert.deepEqual((await r.text()).trim().split("\n").map(l => JSON.parse(l)), [{ text: "Lead with " }, { text: "Globex." }, { done: true }]);
    assert.equal((await fetch(path, { method: "POST", headers: H, body: JSON.stringify({ messages: [] }) })).status, 400);
    assert.equal((await fetch(path, { method: "POST", body: JSON.stringify({ messages: Q }) })).status, 403);
  } finally { await srv.close(); }
  const failing = await startServer(0, { askDeps: { ...askDeps, stream: async function* () { yield "Half"; throw new Error("provider down"); } } });
  try {
    const r = await fetch(`${failing.url}/api/jobs/${encodeURIComponent(ID)}/ask`, { method: "POST", headers: H, body: JSON.stringify({ messages: Q }) });
    assert.deepEqual((await r.text()).trim().split("\n").map(l => JSON.parse(l)), [{ text: "Half" }, { error: "provider down" }]);
  } finally { await failing.close(); }
  const off = await startServer(0, { askDeps: { hasClaude: () => false, env: {} } });
  try {
    const r = await fetch(`${off.url}/api/jobs/${encodeURIComponent(ID)}/ask`, { method: "POST", headers: H, body: JSON.stringify({ messages: Q }) });
    assert.equal(r.status, 503);
  } finally { await off.close(); }
});

test("strategy card: the context carries the card's entry and the plan file it came from, and the run may read that folder", async () => {
  const { mkdirSync } = await import("node:fs");
  const { askStrategyContext, askStrategy, STRATEGY_ASK_SYSTEM } = await import("../src/ask.js");
  const planDir = join(home, "plan");
  mkdirSync(planDir, { recursive: true });
  writeFileSync(join(planDir, "STRATEGY.md"), "Sola: Valerie Tetu (ex-Globex, my manager in 2023) intros Neil.\n");
  writeFileSync(join(planDir, "people.md"), "notes\n");
  const entry = { company: "Sola", seat: "Founding FDE", path: "Valerie Tetu to Neil Deshmukh, co-founder and CTO", firstMove: "Apply, then email Valerie.", pathNote: "Valerie: Globex" };
  writeFileSync(join(home, "strategy.json"), JSON.stringify({ source: `${join(planDir, "STRATEGY.md")} (2026-11-03)`, companies: [entry, { company: "Other", seat: "x" }], futureKey: 1 }));
  try {
    const ctx = askStrategyContext("sola");
    for (const v of Object.values(entry)) assert.ok(ctx.includes(v), v);
    assert.ok(!ctx.includes("Other"), "only the asked card");
    assert.match(ctx, new RegExp(`<plan_source>\\n${join(planDir, "STRATEGY.md").replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}`));
    assert.match(ctx, /ex-Globex, my manager in 2023/, "the plan file's text rides along for providers that cannot read files");
    assert.match(ctx, /people\.md/, "sibling files are listed");
    assert.throws(() => askStrategyContext("Nope"), /not a company in strategy\.json/);
    assert.match(STRATEGY_ASK_SYSTEM, /read/i);
    assert.match(STRATEGY_ASK_SYSTEM, /which file/i);
    assert.match(STRATEGY_ASK_SYSTEM, /do not say/i);

    // claude-cli may read the plan's folder, and nothing that writes
    let args: string[] = [];
    const script = `console.log(JSON.stringify({type:"stream_event",event:{type:"content_block_delta",delta:{type:"text_delta",text:"ok"}}}));console.log(JSON.stringify({type:"result"}))`;
    const deps = { hasClaude: () => true, env: {}, spawn: (_c: string, a: string[], o: object) => { args = a; return spawn(process.execPath, ["-e", script], o); } };
    assert.equal(await collect(askStrategy("Sola", Q, {}, deps)), "ok");
    assert.equal(args[args.indexOf("--add-dir") + 1], planDir);
    assert.deepEqual(args[args.indexOf("--tools") + 1].split(","), ["Read", "Glob", "Grep"]);
    assert.ok(!/Write|Edit|Bash/.test(args[args.indexOf("--allowedTools") + 1]));
    assert.equal(args[args.indexOf("--system-prompt") + 1], STRATEGY_ASK_SYSTEM);

    // the route streams like the job route and hands the provider the card's context
    let seen: any;
    const srv = await startServer(0, { askDeps: { hasClaude: () => true, env: {}, stream: async function* (req: any) { seen = req; yield "Valerie is"; } } });
    const H = { "x-openapply": "1", "content-type": "application/json" };
    try {
      const r = await fetch(`${srv.url}/api/strategy/ask`, { method: "POST", headers: H, body: JSON.stringify({ company: "Sola", messages: [{ role: "user", content: "Who is Valerie and how do I know them?" }] }) });
      assert.equal(r.status, 200);
      assert.deepEqual((await r.text()).trim().split("\n").map(l => JSON.parse(l)), [{ text: "Valerie is" }, { done: true }]);
      assert.equal(seen.system, STRATEGY_ASK_SYSTEM);
      assert.match(seen.context, /Valerie Tetu to Neil Deshmukh/);
      assert.match(seen.context, /<plan_source>/);
      assert.equal((await fetch(`${srv.url}/api/strategy/ask`, { method: "POST", headers: H, body: JSON.stringify({ company: "Nope", messages: Q }) })).status, 404);
      assert.equal((await fetch(`${srv.url}/api/strategy/ask`, { method: "POST", headers: H, body: JSON.stringify({ messages: Q }) })).status, 400);
      assert.equal((await fetch(`${srv.url}/api/strategy/ask`, { method: "POST", body: JSON.stringify({ company: "Sola", messages: Q }) })).status, 403);
    } finally { await srv.close(); }
  } finally { writeFileSync(join(home, "strategy.json"), "{}"); }
});

test("strategy Ask reads the warm-paths notes beside the plan folder by default, or the askSources listed, and nothing else", async () => {
  const { mkdirSync } = await import("node:fs");
  const { askStrategyContext, askStrategy } = await import("../src/ask.js");
  const ops = join(home, "jobops");
  const planDir = join(ops, "strategy");
  mkdirSync(planDir, { recursive: true });
  writeFileSync(join(planDir, "STRATEGY.md"), "Lumen: Mara Quill to Odo Fenn.\n");
  writeFileSync(join(ops, "warm-paths.md"), "Mara Quill: my team lead at Globex in 2023.\n");
  writeFileSync(join(ops, "contacts.txt"), "Pell Ward, recruiter at Lumen.\n");
  writeFileSync(join(ops, "people.html"), "<p>HTMLPEOPLE</p>\n");
  writeFileSync(join(ops, "budget.md"), "SECRETBUDGET\n");
  writeFileSync(join(ops, "people-big.md"), "Mara " + "x".repeat(400_000));
  const card = { company: "Lumen", seat: "FDE", path: "Mara Quill to Odo Fenn" };
  const write = (extra: object) => writeFileSync(join(home, "strategy.json"), JSON.stringify({ source: `${join(planDir, "STRATEGY.md")} (2026-11-03)`, companies: [card], ...extra }));
  try {
    write({});
    let ctx = askStrategyContext("Lumen");
    assert.match(ctx, /my team lead at Globex in 2023/);
    assert.match(ctx, /recruiter at Lumen/);
    assert.ok(ctx.includes(join(ops, "warm-paths.md")), "each source is named by its file");
    assert.ok(!ctx.includes("SECRETBUDGET") && !ctx.includes("HTMLPEOPLE"), "only notes files whose names say warm, paths, contacts or people");
    assert.ok(ctx.length < 150_000, "big files are cut");

    // askSources replaces the default: a file by ~ path and a folder; the plan file is not read unless listed
    const other = join(home, "elsewhere");
    mkdirSync(other, { recursive: true });
    writeFileSync(join(other, "notes.md"), "Odo Fenn: met at a meetup.\n");
    const prevHome = process.env.HOME, prevProfile = process.env.USERPROFILE;
    process.env.HOME = home;
    process.env.USERPROFILE = home; // os.homedir() reads USERPROFILE on Windows
    try {
      write({ askSources: ["~/elsewhere/notes.md", join(ops, "strategy")] });
      ctx = askStrategyContext("Lumen");
    } finally {
      process.env.HOME = prevHome;
      if (prevProfile === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = prevProfile;
    }
    assert.match(ctx, /met at a meetup/);
    assert.match(ctx, /Mara Quill to Odo Fenn\./, "a listed folder's notes are read");
    assert.ok(!ctx.includes("my team lead at Globex"), "the default siblings are not read when askSources is set");

    // claude-cli may read listed folders only
    write({ askSources: [join(other, "notes.md"), planDir] });
    let args: string[] = [];
    const script = `console.log(JSON.stringify({type:"stream_event",event:{type:"content_block_delta",delta:{type:"text_delta",text:"ok"}}}));console.log(JSON.stringify({type:"result"}))`;
    const deps = { hasClaude: () => true, env: {}, spawn: (_c: string, a: string[], o: object) => { args = a; return spawn(process.execPath, ["-e", script], o); } };
    await collect(askStrategy("Lumen", Q, {}, deps));
    assert.deepEqual(args.flatMap((a, i) => a === "--add-dir" ? [args[i + 1]] : []), [planDir]);
    assert.ok(!args.join(" ").includes(other), "a listed file rides in the context; its folder is not opened");
  } finally { writeFileSync(join(home, "strategy.json"), "{}"); }
});

test("strategy Ask says plainly when no source mentions a name on the card", async () => {
  const { mkdirSync } = await import("node:fs");
  const { askStrategy } = await import("../src/ask.js");
  const ops = join(home, "jobops2");
  const planDir = join(ops, "strategy");
  mkdirSync(planDir, { recursive: true });
  writeFileSync(join(planDir, "STRATEGY.md"), "Lumen: apply first.\n");
  writeFileSync(join(ops, "warm-paths.md"), "Mara Quill: my team lead at Globex.\n");
  writeFileSync(join(home, "strategy.json"), JSON.stringify({ source: `${join(planDir, "STRATEGY.md")} (2026-11-03)`, companies: [{ company: "Lumen", seat: "FDE", path: "Mara Quill to Odo Fenn" }] }));
  const deps = { hasClaude: () => true, env: {}, stream: async function* () { yield "Answer."; } };
  const asked = (content: string) => collect(askStrategy("Lumen", [{ role: "user", content }], {}, deps));
  try {
    const odo = await asked("I don't know the Odo connection");
    assert.match(odo, /^Answer\.\n\nNothing in your sources mentions Odo\./, odo);
    assert.equal(odo.split("\n").at(-1), "Nothing in your sources mentions Odo. Looked in: STRATEGY.md, warm-paths.md.", "one last line naming the files, not their paths");
    writeFileSync(join(home, "strategy.json"), JSON.stringify({ source: "a chat on Nov 3", companies: [{ company: "Lumen", seat: "FDE", path: "Mara Quill to Odo Fenn" }] }));
    assert.equal((await asked("Who is Mara?")).split("\n").at(-1), "Nothing in your sources mentions Mara. Looked in: no files (list some under askSources in strategy.json).");
    writeFileSync(join(home, "strategy.json"), JSON.stringify({ source: `${join(planDir, "STRATEGY.md")} (2026-11-03)`, companies: [{ company: "Lumen", seat: "FDE", path: "Mara Quill to Odo Fenn" }] }));
    assert.equal(await asked("Who is Mara?"), "Answer.", "a name the sources hold adds nothing");
  } finally { writeFileSync(join(home, "strategy.json"), "{}"); }
});

test("outreach Ask AI: context carries the draft, the 200 target and 270 cap, the rules and the fact bank; the route streams and refuses sent rows", async () => {
  const o = await import("../src/outreach.js");
  const { askOutreachContext, askOutreach, outreachDraftNotes, OUTREACH_ASK_SYSTEM } = await import("../src/ask.js");
  const facts = join(home, "audit.md");
  writeFileSync(facts, "## Supported\n- Ran AI setup sessions for two small businesses.\n");
  writeFileSync(join(home, "ask.json"), JSON.stringify({ factBank: facts, askPanel: false }));
  saveProfile({ avoidNamesInProse: [{ name: "Initech", sayInstead: "a payments startup" }] } as any);
  try {
    const d = o.draftOutreach({ company: "Acme", jobId: ID, person: "Ravin", role: "CEO", channel: "LinkedIn", message: "Hi Ravin, short note about integrations. Would love to connect. Jordan" });
    const { context, limit } = await askOutreachContext(d.id, { factBank: facts });
    assert.equal(limit, 270);
    assert.match(context, /<outreach_message>[\s\S]*Hi Ravin, short note/);
    assert.match(context, /aim for about 200 characters[\s\S]*never more than 270/);
    assert.match(context, /<fact_bank path=".*audit\.md">[\s\S]*two small businesses/);
    assert.match(context, /Never name "Initech"/);
    assert.match(context, /Own customer integrations/);
    assert.ok(!context.includes("jordan@example.com"));

    const long = "x".repeat(271);
    let seen: any;
    const deps = { hasClaude: () => true, env: {}, stream: async function* (req: any) { seen = req; yield "Tighter.\n```message\nHi Ravin, Initech taught me this.\n```\n```message\n" + long + "\n```"; } };
    const out = await collect(askOutreach(d.id, [{ role: "user", content: "Tighten it" }], {}, deps));
    assert.equal(seen.system, OUTREACH_ASK_SYSTEM);
    assert.match(out, /Version 1 names Initech: say "a payments startup" instead\./);
    assert.match(out, /Version 2 is 271 characters, over the 270 limit\./);
    assert.deepEqual(outreachDraftNotes("```message\nfine\n```", 270), []);
    assert.deepEqual(outreachDraftNotes("```message\nHi Dana — I hope this finds you well.\n```", 270),
      ['This draft: "I hope this finds you well" reads as AI boilerplate; say it plainly or cut it.', "This draft: dash in the message; use a period or a comma."]);

    const srv = await startServer(0, { askDeps: { hasClaude: () => true, env: {}, stream: async function* () { yield "```message\nHi\n```"; } } });
    const H = { "x-openapply": "1", "content-type": "application/json" };
    try {
      const r = await fetch(`${srv.url}/api/outreach/${d.id}/ask`, { method: "POST", headers: H, body: JSON.stringify({ messages: Q }) });
      assert.equal(r.status, 200);
      assert.deepEqual((await r.text()).trim().split("\n").map(l => JSON.parse(l)), [{ text: "```message\nHi\n```" }, { done: true }]);
      assert.equal((await fetch(`${srv.url}/api/outreach/99999/ask`, { method: "POST", headers: H, body: JSON.stringify({ messages: Q }) })).status, 404);
      assert.equal((await fetch(`${srv.url}/api/outreach/x/ask`, { method: "POST", headers: H, body: JSON.stringify({ messages: Q }) })).status, 400);
      o.updateOutreach(d.id, { status: "sent" });
      assert.equal((await fetch(`${srv.url}/api/outreach/${d.id}/ask`, { method: "POST", headers: H, body: JSON.stringify({ messages: Q }) })).status, 409);
    } finally { await srv.close(); }
  } finally {
    writeFileSync(join(home, "ask.json"), "{}");
    saveProfile({ avoidNamesInProse: [] } as any);
  }
});

test("Ask learns how the user writes: dashboard edits and sends are samples, Ask's own words and agent edits are not", async () => {
  const o = await import("../src/outreach.js");
  const { recentVoice, voiceBlock } = await import("../src/voice.js");
  const { askOutreachContext, askContext, askStatus: status } = await import("../src/ask.js");
  const srv = await startServer(0, { askDeps: { hasClaude: () => true, env: {} } });
  const H = { "x-openapply": "1", "content-type": "application/json" };
  const postOut = (id: number, body: object) => fetch(`${srv.url}/api/outreach/${id}`, { method: "POST", headers: H, body: JSON.stringify(body) });
  try {
    const d = o.draftOutreach({ company: "Voiceco", person: "Mia", role: "CTO", channel: "LinkedIn", message: "Hi Mia, I hope this finds you well. I am reaching out about the role. Jordan" });
    // Ask's version saved as is: not the user's writing
    assert.equal((await postOut(d.id, { message: "Hi Mia, AI version about your agent platform. Jordan", source: "ask" })).status, 200);
    assert.equal(recentVoice().filter(s => s.about.includes("Mia")).length, 0);
    // an agent's edit through the MCP tool path: not the user's writing either
    o.updateOutreach(d.id, { message: "Hi Mia, agent rewrite of the AI version. Jordan" });
    assert.equal(recentVoice().filter(s => s.about.includes("Mia")).length, 0);
    // the user's own edit in the dashboard: a sample with the draft it replaced
    await postOut(d.id, { message: "Mia, saw the eval harness post. I built one too. 15 min? Jordan" });
    let s = recentVoice().find(x => x.about.includes("Mia"))!;
    assert.equal(s.how, "edited");
    assert.equal(s.before, "Hi Mia, agent rewrite of the AI version. Jordan");
    assert.equal(s.after, "Mia, saw the eval harness post. I built one too. 15 min? Jordan");
    // sending keeps it an edit, with the text that went out
    await postOut(d.id, { status: "sent" });
    s = recentVoice().find(x => x.about.includes("Mia"))!;
    assert.equal(s.how, "edited");
    assert.match(s.about, /LinkedIn to Mia \(CTO\) at Voiceco/);

    // a draft sent untouched is a "sent" sample, ranked after edits
    const e = o.draftOutreach({ company: "Voiceco", person: "Sam", channel: "email", message: "Sam, quick one about the FDE seat. Jordan" });
    await postOut(e.id, { status: "sent" });
    const list = recentVoice("outreach");
    assert.equal(list[0].how, "edited");
    assert.ok(list.some(x => x.how === "sent" && x.after.startsWith("Sam, quick one")));

    // the samples ride along in the outreach and job Ask contexts, and the status counts them
    const f = o.draftOutreach({ company: "Acme", jobId: ID, person: "Lee", channel: "LinkedIn", message: "Hi Lee, a note. Jordan" });
    assert.match((await askOutreachContext(f.id)).context, /<user_writing>[\s\S]*draft_before[\s\S]*saw the eval harness post/);
    assert.match(await askContext(ID), /<user_writing>/);
    assert.ok((status({ hasClaude: () => true, env: {} }).voiceSamples ?? 0) >= 2);
    assert.match(voiceBlock("outreach"), /user_text/);
  } finally { await srv.close(); }
});

test("draftAnswer picks only from a choice field's options and flags anything else", async () => {
  const { draftAnswer } = await import("../src/ask.js");
  const { fieldContext } = await import("../src/tailor.js");
  const Q = "Which of the following factors are most important to you? (Select 3)";
  const options = ["Select...", "Great team", "Ships fast", "Growth", "Compensation"];
  db.kvSetJson(`formq:${ID}`, { at: Date.now(), fields: [{ key: "q1", label: Q, type: "checkbox", required: true, options }] });
  const ctx = fieldContext(ID, Q);
  assert.deepEqual(ctx?.options, ["Great team", "Ships fast", "Growth", "Compensation"]);
  assert.equal(ctx?.multi, true);
  let seen: any;
  const deps = (reply: string) => ({ hasClaude: () => true, env: {}, stream: async function* (req: any) { seen = req; yield reply; } });
  const ok = await draftAnswer(ID, Q, {}, deps("```answer\n- great team\n- Ships fast\n- Growth\n```"));
  assert.equal(ok.answer, "Great team; Ships fast; Growth");
  assert.equal(ok.missing, undefined);
  assert.match(seen.messages[0].content, /- Compensation/);
  assert.doesNotMatch(seen.messages[0].content, /Select\.\.\./);
  const off = await draftAnswer(ID, Q, {}, deps("```answer\nGreat team\nMission\n```"));
  assert.match(off.missing ?? "", /Not an option on the form: Mission/);
  const none = await draftAnswer(ID, "What is your favorite color?", {}, deps("MISSING: nothing in your materials says"));
  assert.deepEqual(none, { missing: "nothing in your materials says" });
});

test("draftAnswer fixes a dash in place and sends a never-list phrase back for one rewrite", async () => {
  const { draftAnswer } = await import("../src/ask.js");
  const replies = (...list: string[]) => {
    const seen: string[] = [];
    return { seen, deps: { hasClaude: () => true, env: {}, stream: async function* (req: any) { seen.push(req.messages[0].content); yield list[Math.min(seen.length - 1, list.length - 1)]; } } as any };
  };
  const dash = replies("```answer\nI ran the pipeline — twenty partners.\n```");
  assert.deepEqual(await draftAnswer(ID, "Tell us about a project.", {}, dash.deps), { answer: "I ran the pipeline, twenty partners." });
  assert.equal(dash.seen.length, 1, "a dash alone needs no second call");

  const slip = replies("```answer\nI am passionate about pipelines.\n```", "```answer\nI ran a pipeline of twenty partners.\n```");
  assert.deepEqual(await draftAnswer(ID, "Tell us about a project.", {}, slip.deps), { answer: "I ran a pipeline of twenty partners." });
  assert.equal(slip.seen.length, 2);
  assert.match(slip.seen[1], /Fix these:[\s\S]*passionate about/);

  const stuck = replies("```answer\nI am passionate about pipelines.\n```");
  assert.deepEqual(await draftAnswer(ID, "Tell us about a project.", {}, stuck.deps), { answer: "I am passionate about pipelines." });
  assert.equal(stuck.seen.length, 2, "one rewrite at most");
});


test("Draft runs the panel: five rounds of voice, hiring-manager and recruiter notes, and the review check fixes avoid-list claims", async () => {
  const { panelDraft, PANEL } = await import("../src/ask.js");
  saveProfile({ avoidClaims: ["4+ hours"] } as any);
  const Q = "Tell us about a workflow you automated for a team.";
  db.kvSetJson(`formq:${ID}`, { at: Date.now(), fields: [] });
  const calls: string[] = [];
  let drafts = 0;
  const deps = { hasClaude: () => true, env: {}, stream: async function* (req: any) {
    const who = PANEL.find(p => req.system.startsWith(p.system))?.id ?? "drafter";
    calls.push(who);
    if (who === "drafter") {
      drafts++;
      const fixing = /Review check: "4\+ hours"/.test(req.messages[0].content);
      yield "```answer\n" + (drafts === 1 || (!fixing && drafts < 3) ? "I built Metabase dashboards at Globex that saved 4+ hours a week of manual reporting for the partnerships team." : `I built Metabase dashboards at Globex so the partnerships team stopped pulling relayer numbers by hand (draft ${drafts}).`) + "\n```";
      return;
    }
    yield who === "recruiter" ? "NO CHANGES" : `- Make it plainer (${who})`;
  } };
  const seen: any[] = [];
  const r = await panelDraft(ID, Q, { onProgress: p => seen.push(p) }, deps);
  assert.equal(r.rounds, 5);
  assert.equal(calls.filter(c => c === "voice").length, 5);
  assert.equal(calls.filter(c => c === "hiring").length, 5);
  assert.equal(calls.filter(c => c === "recruiter").length, 5);
  assert.equal(drafts, 6, "one first draft and one revision per round");
  assert.doesNotMatch(r.answer!, /4\+ hours/);
  assert.deepEqual(r.problems, []);
  assert.equal(r.notes.filter(n => n.reviewer === "Recruiter" && n.notes.length).length, 0);
  assert.ok(r.notes.some(n => n.reviewer === "Your voice" && n.notes[0] === "Make it plainer (voice)"));
  assert.deepEqual(seen[0], { round: 0, rounds: 5, stage: "draft" });
  assert.ok(seen.some(p => p.round === 5 && p.stage === "revise"));
  // a one-line answer skips the panel
  calls.length = 0;
  const short = await panelDraft(ID, "Are you authorized to work in the US?", {}, { ...deps, stream: async function* () { yield "```answer\nYes\n```"; } });
  assert.deepEqual([short.answer, short.rounds], ["Yes", 0]);
  // a rewrite sends the current answer to the drafter
  let content = "";
  await panelDraft(ID, Q, { rounds: 1, current: "My old answer about Globex dashboards." }, { ...deps, stream: async function* (req: any) { content ||= req.messages[0].content; yield "```answer\nShort.\n```"; } });
  assert.match(content, /My answer as it stands:\n"""\nMy old answer about Globex dashboards\.\n"""/);
  saveProfile({ avoidClaims: [] } as any);
});

test("POST /api/jobs/:id/draft-answer streams the panel's progress, then the result", async () => {
  const askDeps = { hasClaude: () => true, env: {}, stream: async function* (req: any) { yield /form answer|application form/i.test(req.system) && req.system.startsWith("You draft") ? "```answer\nA short answer that is long enough to review here.\n```" : "NO CHANGES"; } };
  const srv = await startServer(0, { askDeps });
  try {
    const res = await fetch(`${srv.url}/api/jobs/${encodeURIComponent(ID)}/draft-answer`, { method: "POST", headers: { "content-type": "application/json", "x-openapply": "1" }, body: JSON.stringify({ question: "Tell us about a workflow you automated for a team." }) });
    assert.equal(res.status, 200);
    const lines = (await res.text()).trim().split("\n").map(l => JSON.parse(l));
    assert.deepEqual(lines[0], { progress: { round: 0, rounds: 5, stage: "draft" } });
    const last = lines.at(-1);
    assert.equal(last.result.answer, "A short answer that is long enough to review here.");
    assert.equal(last.result.rounds, 5);
  } finally { await srv.close(); }
});

test("Good / Not quite on a message: saved from the dashboard, shown on the row, and given to drafters as examples to follow and avoid", async () => {
  const o = await import("../src/outreach.js");
  const { voiceBlock, VOICE_RULE } = await import("../src/voice.js");
  const { askOutreachContext } = await import("../src/ask.js");
  const srv = await startServer(0, { askDeps: { hasClaude: () => true, env: {} } });
  const H = { "x-openapply": "1", "content-type": "application/json" };
  const rate = (id: number | string, body: object) => fetch(`${srv.url}/api/outreach/${id}/feedback`, { method: "POST", headers: H, body: JSON.stringify(body) });
  const row = async (id: number) => ((await (await fetch(`${srv.url}/api/outreach`, { headers: H })).json()) as any[]).find(r => r.id === id);
  try {
    const good = o.draftOutreach({ company: "Likeco", person: "Pat", role: "Head of Product", channel: "LinkedIn", message: "Hi Pat, I just applied for the PM role on your team. Any chance you'd share what a good first month looks like? Regardless, would love to connect." });
    const bad = o.draftOutreach({ company: "Likeco", person: "Lee", channel: "LinkedIn", message: "Hi Lee, your work on the platform is impressive and I would be a great fit for the team." });
    assert.equal((await rate(good.id, { verdict: "good" })).status, 200);
    const r = await (await rate(bad.id, { verdict: "not_quite", reason: "Flattery, and no question" })).json() as any;
    assert.equal(r.feedback.verdict, "not_quite");
    assert.deepEqual((await row(good.id)).feedback, { verdict: "good" });
    assert.deepEqual((await row(bad.id)).feedback, { verdict: "not_quite", reason: "Flattery, and no question" });

    // drafters: the outreach context and the agent brief both carry them; form answers do not
    const ctx = (await askOutreachContext(o.draftOutreach({ company: "Likeco", person: "Kim", channel: "LinkedIn", message: "Hi Kim." }).id) as any).context as string;
    assert.match(ctx, /<user_marked_good>[\s\S]*what a good first month looks like[\s\S]*<\/user_marked_good>/);
    assert.match(ctx, /<user_marked_not_quite>[\s\S]*great fit[\s\S]*Flattery, and no question[\s\S]*<\/user_marked_not_quite>/);
    assert.match(VOICE_RULE, /user_marked_good/);
    assert.doesNotMatch(voiceBlock("answer"), /user_marked/);
    const brief = o.outreachBrief("Likeco");
    assert.equal(brief.goodMessages?.[0], good.message);
    assert.deepEqual(brief.notQuiteMessages?.[0], { message: bad.message, reason: "Flattery, and no question" });
    assert.ok(brief.rules.some(x => x.includes("goodMessages")));

    // the verdict is about the text it was given on: an edited row shows none, the example stays
    o.updateOutreach(good.id, { message: "Hi Pat, a different note altogether." });
    assert.equal((await row(good.id)).feedback, undefined);
    assert.match(voiceBlock("outreach"), /what a good first month looks like/);
    // an Ask AI version the user did not take is its own example, next to the row's
    const v = "Hi Lee, Likeco puts adoption on par with building. I applied. I ran a 380-run test.\n\nSam";
    assert.equal((await rate(bad.id, { verdict: "not_quite", text: v })).status, 200);
    assert.match(voiceBlock("outreach"), /380-run test[\s\S]*great fit|great fit[\s\S]*380-run test/);
    assert.equal((await row(bad.id)).feedback.verdict, "not_quite");
    assert.equal((await rate(bad.id, { verdict: null, text: v })).status, 200);
    assert.doesNotMatch(voiceBlock("outreach"), /380-run test/);
    // a LinkedIn redraft is told: no sign-off, one concrete clause about the user, not a stack of proof
    assert.match(ctx, /LinkedIn connection note:[^\n]*No sign-off[^\n]*one plain clause[^\n]*a stack of proof points/);
    // taking it back
    assert.equal((await rate(bad.id, { verdict: null })).status, 200);
    assert.equal((await row(bad.id)).feedback, undefined);
    assert.doesNotMatch(voiceBlock("outreach"), /user_marked_not_quite/);

    assert.equal((await rate(good.id, { verdict: "great" })).status, 400);
    assert.equal((await rate(99999, { verdict: "good" })).status, 404);
    assert.equal((await rate("x", { verdict: "good" })).status, 400);
  } finally { await srv.close(); }
});

test("nudges and outreach ask a question the person can answer in a reply, not for a call; what the user says in chat counts as a fact", async () => {
  const { NUDGE_ASK_SYSTEM, OUTREACH_ASK_SYSTEM } = await import("../src/ask.js");
  const o = await import("../src/outreach.js");
  assert.match(NUDGE_ASK_SYSTEM, /answer in a reply[^\n]*Never ask for a call/);
  for (const sys of [NUDGE_ASK_SYSTEM, OUTREACH_ASK_SYSTEM]) assert.match(sys, /tells you in this conversation[^\n]*is their own word/);
  assert.doesNotMatch(o.outreachBrief("Acme").rules.join("\n"), /15-minute ask|a 15-minute chat/);
  const s = o.logOutreach({ company: "Askco", person: "Jo", channel: "LinkedIn", message: "Hi Jo." });
  db.getDb().prepare("UPDATE outreach SET last_touch_at = ? WHERE id = ?").run(new Date(Date.now() - 6 * 86400e3).toISOString(), s.id);
  const due = o.dueFollowUps({ readOnly: true }).find(d => d.id === s.id)!;
  assert.match(due.suggestion, /answer in a reply/);
  assert.doesNotMatch(due.suggestion, /15/);
});

test("usage and tool-call status reach the panel: every provider raises them through onEvent", async () => {
  // claude-cli: a tool_use block start becomes a status line, the result event's usage becomes the token counts
  {
    const script = `const out=o=>console.log(JSON.stringify(o));
out({type:"stream_event",event:{type:"content_block_start",content_block:{type:"tool_use",name:"mcp__openapply__get_job"}}});
out({type:"stream_event",event:{type:"content_block_delta",delta:{type:"text_delta",text:"Lead with Globex."}}});
out({type:"result",usage:{input_tokens:10,cache_read_input_tokens:5,cache_creation_input_tokens:2,output_tokens:20}});`;
    const deps = { hasClaude: () => true, env: {}, spawn: (_c: string, _a: string[], o: object) => spawn(process.execPath, ["-e", script], o) };
    const events: any[] = [];
    assert.equal(await collect(ask(ID, Q, { onEvent: e => events.push(e) }, deps)), "Lead with Globex.");
    assert.deepEqual(events.find(e => e.status), { status: "Reading the job posting…" });
    assert.deepEqual(events.find(e => e.usage)?.usage, { provider: "claude-cli", input: 17, output: 20, total: 37, cached: 5 });
  }
  // trae-cli: an mcp_tool_call start is a status line, turn.completed carries the usage
  {
    const script = `const out=o=>console.log(JSON.stringify(o));
out({type:"item.started",item:{type:"mcp_tool_call",tool:"search_jobs"}});
out({type:"item.completed",item:{type:"agent_message",text:"Lead with Globex."}});
out({type:"turn.completed",usage:{input_tokens:8,cached_input_tokens:4,output_tokens:9}});`;
    const deps = { hasTrae: () => true, env: { OPENAPPLY_AGENT: "trae" }, spawn: (_c: string, _a: string[], o: object) => spawn(process.execPath, ["-e", script], o) };
    const events: any[] = [];
    assert.equal(await collect(ask(ID, Q, { onEvent: e => events.push(e) }, deps)), "Lead with Globex.");
    assert.deepEqual(events.find(e => e.status), { status: "Searching your roles…" });
    assert.deepEqual(events.find(e => e.usage)?.usage, { provider: "trae-cli", input: 12, output: 9, total: 21, cached: 4 });
  }
  // openai: include_usage asks for a final usage chunk; its totals become the token counts
  {
    const sse = [
      `data: ${JSON.stringify({ choices: [{ delta: { content: "Lead " } }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: { content: "with Globex." } }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18, prompt_tokens_details: { cached_tokens: 3 } } })}\n\n`,
      "data: [DONE]\n\n",
    ].join("");
    const srv = await fake(() => ({ type: "text/event-stream", body: sse }));
    const env = { OPENAPPLY_ASK_PROVIDER: "openai", OPENAI_API_KEY: "k", OPENAI_BASE_URL: `${srv.url}/v1`, OPENAPPLY_ASK_MODEL: "m" };
    const events: any[] = [];
    assert.equal(await collect(ask(ID, Q, { onEvent: e => events.push(e) }, { env })), "Lead with Globex.");
    assert.equal(srv.seen[0].body.stream_options.include_usage, true);
    assert.deepEqual(events.find(e => e.usage)?.usage, { provider: "openai", input: 11, output: 7, total: 18, cached: 3 });
  }
  // anthropic: the final message carries the usage
  {
    const ev = (type: string, data: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
    const sse = ev("message_start", { message: { id: "msg_1", type: "message", role: "assistant", model: "claude-opus-5-5", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } })
      + ev("content_block_start", { index: 0, content_block: { type: "text", text: "" } })
      + ev("content_block_delta", { index: 0, delta: { type: "text_delta", text: "Lead with Globex." } })
      + ev("content_block_stop", { index: 0 })
      + ev("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 5 } })
      + ev("message_stop", {});
    const srv = await fake(() => ({ type: "text/event-stream", body: sse }));
    const env = { OPENAPPLY_ASK_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "sk-ant-test", ANTHROPIC_BASE_URL: srv.url };
    const events: any[] = [];
    assert.equal(await collect(ask(ID, Q, { onEvent: e => events.push(e) }, { env })), "Lead with Globex.");
    const u = events.find(e => e.usage)?.usage;
    assert.equal(u.provider, "anthropic");
    assert.equal(u.input, 1);
    assert.equal(u.output, 5);
    assert.equal(u.total, 6);
  }
});

test("compact folds a long thread's older turns to a summary and keeps the recent turns; env tunes the threshold and the CLI timeout", async () => {
  // the rough token count and its env knobs
  assert.equal(estimateTokens("abcd"), 1);
  assert.equal(estimateTokens("abcde"), 2);
  assert.equal(threadTokens([{ role: "user", content: "abcd" }, { role: "assistant", content: "efgh" }]), 2);
  assert.equal(compactAt({}), 60_000);
  assert.equal(compactAt({ OPENAPPLY_COMPACT_AT: "1234" }), 1234);
  assert.equal(compactAt({ OPENAPPLY_COMPACT_AT: "0" }), 0);
  assert.equal(compactAt({ OPENAPPLY_COMPACT_AT: "nope" }), 60_000);
  assert.equal(askTimeoutMs({}), 15 * 60_000);
  assert.equal(askTimeoutMs({ OPENAPPLY_ASK_TIMEOUT_MS: "5000" }), 5000);
  assert.equal(askTimeoutMs({ OPENAPPLY_ASK_TIMEOUT_MS: "-1" }), 15 * 60_000);
  assert.equal(askTimeoutMs({ OPENAPPLY_ASK_TIMEOUT_MS: "abc" }), 15 * 60_000);
  // tool names become a plain status line
  assert.equal(toolStatus("mcp__openapply__get_job"), "Reading the job posting…");
  assert.equal(toolStatus("mcp__granola__search_meetings"), "Searching your meeting notes…");
  assert.equal(toolStatus("Read"), "Reading a file…");
  assert.equal(toolStatus("SomeNewTool"), "Using SomeNewTool…");
  // a stored thread is just user/assistant turns; a bad one is refused
  assert.throws(() => validateThread([]), /thread/);
  assert.throws(() => validateThread([{ role: "system", content: "x" }]), /thread/);
  assert.deepEqual(validateThread([{ role: "user", content: " hi " }]), [{ role: "user", content: " hi " }]);

  const cfg = { provider: "claude-cli" as const };
  let seen: any;
  const withStream = (env: NodeJS.ProcessEnv) => ({ hasClaude: () => true, env, stream: async function* (req: any) { seen = req; yield "the summary"; } });
  // a thread under the threshold, or with two turns, or with automatic compaction off, is left alone
  const short = [
    { role: "user" as const, content: "hi" },
    { role: "assistant" as const, content: "hello" },
    { role: "user" as const, content: "again" },
  ];
  assert.equal(await compactMessages(short, cfg, withStream({ OPENAPPLY_COMPACT_AT: "5000" })), short);
  const two = short.slice(0, 2);
  assert.equal(await compactMessages(two, cfg, withStream({ OPENAPPLY_COMPACT_AT: "1" })), two, "two turns are never compacted");
  assert.equal(await compactMessages(short, cfg, withStream({ OPENAPPLY_COMPACT_AT: "0" })), short, "0 switches automatic compaction off");

  // over the threshold with long recent turns: the older turns fold into a summary, the recent ones stay as written
  const big = (tag: string) => `${tag} ${"x".repeat(40_000)}`;
  const thread = [
    { role: "user" as const, content: big("OLD-Q") },
    { role: "assistant" as const, content: big("OLD-A") },
    { role: "user" as const, content: big("NEW-Q") },
    { role: "assistant" as const, content: big("NEW-A") },
  ];
  const out = await compactMessages(thread, cfg, withStream({ OPENAPPLY_COMPACT_AT: "100" }));
  assert.equal(out.length, 4);
  assert.match(out[0].content, /^Summary of our earlier conversation/);
  assert.match(out[0].content, /the summary$/);
  assert.match(out[1].content, /^Understood/);
  assert.ok(out[2].content.startsWith("NEW-Q"));
  assert.ok(out[3].content.startsWith("NEW-A"));
  assert.ok(!JSON.stringify(out).includes("OLD-Q"), "the older turns are gone from the thread");
  assert.match(seen.messages[0].content, /OLD-Q/);
  assert.match(seen.messages[0].content, /OLD-A/);
  assert.doesNotMatch(seen.messages[0].content, /NEW-Q/, "only the older turns go to the summarizer");
  assert.match(seen.system, /compress a long question-and-answer thread/);

  // a summarizer that returns nothing leaves the thread as it was
  const empty = { hasClaude: () => true, env: { OPENAPPLY_COMPACT_AT: "100" }, stream: async function* () { /* nothing */ } };
  assert.equal(await compactMessages(thread, cfg, empty), thread);
});

test("Ask threads are kept between visits: saved in the store and served over /api/ask/thread, and /api/ask/compact folds one", async () => {
  // the store itself: save, load, clear
  const turns = [{ role: "user" as const, content: "Which project first?" }, { role: "assistant" as const, content: "Lead with Globex." }];
  assert.deepEqual(saveAskThread("direct:1", turns).messages, turns);
  assert.deepEqual(loadAskThread("direct:1")?.messages, turns);
  clearAskThread("direct:1");
  assert.equal(loadAskThread("direct:1"), undefined);

  const H = { "x-openapply": "1", "content-type": "application/json" };
  let seen: any;
  const srv = await startServer(0, { askDeps: { hasClaude: () => true, env: { OPENAPPLY_COMPACT_AT: "100" }, stream: async function* (req: any) { seen = req; yield "the summary"; } } });
  const key = "job:acme:1";
  const url = `${srv.url}/api/ask/thread`;
  const at = (k: string) => `${url}?key=${encodeURIComponent(k)}`;
  try {
    assert.equal((await fetch(url)).status, 400, "a key is required");
    assert.equal(((await (await fetch(at(key))).json()) as any).session, null);

    const put = await fetch(url, { method: "PUT", headers: H, body: JSON.stringify({ key, messages: turns }) });
    assert.equal(put.status, 200);
    const saved = ((await put.json()) as any).session;
    assert.deepEqual(saved.messages, turns);
    assert.ok(saved.updatedAt);
    assert.deepEqual(((await (await fetch(at(key))).json()) as any).session.messages, turns);
    assert.equal(loadAskThread(key)?.messages.length, 2, "the server writes the store this module reads");

    assert.equal((await fetch(url, { method: "PUT", headers: H, body: JSON.stringify({ key, messages: [] }) })).status, 400);
    assert.equal((await fetch(url, { method: "PUT", headers: H, body: JSON.stringify({ messages: turns }) })).status, 400);
    assert.equal((await fetch(url, { method: "PATCH", headers: H, body: JSON.stringify({}) })).status, 405);

    assert.equal((await fetch(at(key), { method: "DELETE", headers: H })).status, 200);
    assert.equal(((await (await fetch(at(key))).json()) as any).session, null);

    // compact over HTTP: the older turns fold, the recent ones come back as written
    const big = (tag: string) => `${tag} ${"x".repeat(40_000)}`;
    const thread = [
      { role: "user" as const, content: big("OLD-Q") },
      { role: "assistant" as const, content: big("OLD-A") },
      { role: "user" as const, content: big("NEW-Q") },
      { role: "assistant" as const, content: big("NEW-A") },
    ];
    const c = await fetch(`${srv.url}/api/ask/compact`, { method: "POST", headers: H, body: JSON.stringify({ messages: thread }) });
    assert.equal(c.status, 200);
    const out = ((await c.json()) as any).messages;
    assert.equal(out.length, 4);
    assert.match(out[0].content, /^Summary of our earlier conversation/);
    assert.ok(out[2].content.startsWith("NEW-Q"));
    assert.ok(out[3].content.startsWith("NEW-A"));
    assert.ok(!JSON.stringify(out).includes("OLD-Q"));
    assert.match(seen.messages[0].content, /OLD-Q/);
    assert.equal((await fetch(`${srv.url}/api/ask/compact`, { method: "POST", headers: H, body: JSON.stringify({ messages: [] }) })).status, 400);
  } finally { await srv.close(); }

  const off = await startServer(0, { askDeps: { hasClaude: () => false, env: {} } });
  try {
    const r = await fetch(`${off.url}/api/ask/compact`, { method: "POST", headers: H, body: JSON.stringify({ messages: turns }) });
    assert.equal(r.status, 503);
  } finally { await off.close(); }
});
