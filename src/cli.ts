#!/usr/bin/env node
import "./quiet.js";
import { existsSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { chromium } from "playwright";
import * as db from "./db.js";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { home, pkgRoot } from "./paths.js";

const HELP = `openapply: free, local job-search agent toolkit

  openapply init [resume-file]   set up your profile (imports a resume if given)
  openapply sync [--no-feeds]    refresh the local job index (crawls every board)
  openapply sync --from <file|url>  load a shared index instead (also OPENAPPLY_INDEX_URL; --live crawls anyway)
  openapply export-index <file>  write the open roles as a shared index file (.ndjson.gz)
  openapply search <words...>    search open roles
  openapply matches [n]          roles ranked against your profile
  openapply import-history <file>  record past applications from JSON ([...] or {"records": [...]})
  openapply export-history [--format history|tracker]  export dated submissions as JSON to stdout
  openapply outcomes --json <file>  record employer replies read from mail ([...] or {"items": [...]}), prints the report as JSON
  openapply connections --json <file> [--dry-run]  mark sent LinkedIn requests accepted from the connections page ([{name, connectedOn}])
  openapply scoreboard [--json]  this week's sends and conversations against the strategy (strategy.json), 48-hour flags, follow-ups, the gate
  openapply scoreboard --init-config [file]  write strategy.json from a strategy file (or the generic defaults); never overwrites
  openapply intro <company> <person> [--via <who>] [--date YYYY-MM-DD] [--outcome waiting|replied|conversation|no_reply] [--kind intro|referral|event] [--job <id>] [--notes <text>]  log a warm intro, past or new (only these count as warm on the scoreboard)
  openapply intro --list         the warm intros on record
  openapply digest [--since <ISO>] [--html <file>] [--text <file>] [--json]  the overview to mail yourself (reads only): what changed since the last one, what waits on you, nudges due, pipeline counts
  openapply digest --mark-sent <ISO>  record that a digest went out, so the next one starts from there
  openapply adoption [--repo owner/name] [--json] [--no-fetch]  for maintainers: save stars, forks, visitors and clones of your public GitHub repo (needs gh; GitHub drops traffic after 14 days, this keeps it), shown in the digest
  openapply ui [port] [--allow-host <name>]  open the review dashboard (default 4646; --allow-host accepts a tailnet name for phones)
  openapply mcp                  run the MCP server on stdio
  openapply backup [dir] [--keep n]  copy the database and your files to ~/.openapply-backups/<time>
  openapply doctor               check the install
  openapply connect              show how to add OpenApply to Claude Code, Codex, Cursor

State lives in ${home()} (override with OPENAPPLY_HOME).`;

const [cmd, ...rest] = process.argv.slice(2);

function row(j: { id: string; title: string; company: string; location: string; remote: boolean }, score?: number) {
  const s = score === undefined ? "" : `${String(score).padStart(3)}  `;
  console.log(`${s}${j.title}  ·  ${j.company}  ·  ${j.location || (j.remote ? "Remote" : "")}\n${" ".repeat(s.length)}${j.id}`);
}

async function main() {
  switch (cmd) {
    case "sync": {
      // A shared index (--from, or OPENAPPLY_INDEX_URL) replaces the crawl of every board; --live forces the crawl.
      const at = rest.indexOf("--from");
      const from = at >= 0 ? rest[at + 1] : rest.includes("--live") ? undefined : process.env.OPENAPPLY_INDEX_URL || undefined;
      if (at >= 0 && !from) throw new Error("Usage: openapply sync --from <file.ndjson.gz | https://...>");
      if (from) {
        const { importSnapshot } = await import("./snapshot.js");
        const r = await importSnapshot(from, {
          onProgress: (n) => { if (process.stderr.isTTY) process.stderr.write(`\r  ${n} roles`); },
        });
        if (process.stderr.isTTY) process.stderr.write("\n");
        console.log(`imported ${r.jobs} roles from ${r.boards} boards (index built ${r.createdAt}), ${r.newJobs} new, ${r.closed} closed, ${(r.ms / 1000).toFixed(1)}s`);
        const s = db.jobStats();
        console.log(`index: ${s.open} open roles at ${s.companies} companies`);
        return;
      }
      const { sync } = await import("./sync.js");
      let last = 0;
      const r = await sync({
        feeds: !rest.includes("--no-feeds"),
        onProgress: (done, total) => {
          if (process.stderr.isTTY && Date.now() - last > 250) { last = Date.now(); process.stderr.write(`\r  ${done}/${total} boards`); }
        },
      });
      if (process.stderr.isTTY) process.stderr.write("\n");
      console.log(`${r.ok}/${r.boards} boards ok, ${r.jobsSeen} roles seen, ${r.newJobs} new, ${r.closed} closed, ${(r.ms / 1000).toFixed(1)}s`);
      console.log("feeds:", r.feeds);
      const s = db.jobStats();
      console.log(`index: ${s.open} open roles at ${s.companies} companies`);
      db.kvSet("lastSyncReport", JSON.stringify(r)); // the dashboard's sync panel shows auto-sync runs too
      if (r.ok === 0) process.exitCode = 1; // every board failed (offline?): autosync:last records a failure
      return;
    }
    case "export-index": {
      if (!rest[0]) throw new Error("Usage: openapply export-index <file.ndjson.gz>");
      const { exportSnapshot } = await import("./snapshot.js");
      const h = await exportSnapshot(rest[0]);
      console.log(`wrote ${h.jobs} open roles to ${rest[0]}`);
      return;
    }
    case "search": {
      const r = db.searchJobs({ query: rest.join(" "), limit: 25 });
      console.log(`${r.total} matches\n`);
      r.jobs.forEach(j => row(j));
      return;
    }
    case "matches": {
      const { listMatches } = await import("./match.js");
      for (const m of listMatches({ limit: Number(rest[0]) || 20 })) {
        row(m.job, m.score);
        console.log(`       ${m.reasons.join("; ")}`);
      }
      return;
    }
    case "import-history": {
      if (!rest[0]) throw new Error("Usage: openapply import-history <file.json>");
      const { importHistory } = await import("./history.js");
      const data = JSON.parse(readFileSync(rest[0], "utf8"));
      const r = importHistory(Array.isArray(data) ? data : data.records);
      console.log(`created ${r.created}, attached ${r.attached}, unchanged ${r.unchanged}`);
      return;
    }
    case "export-history": {
      const { exportHistory } = await import("./history.js");
      const format = rest.length === 0 ? "history" : rest[0] === "--format" && rest.length === 2 ? rest[1] : undefined;
      if (format !== "history" && format !== "tracker") throw new Error("Usage: openapply export-history [--format history|tracker]");
      console.log(JSON.stringify(exportHistory(format), null, 2));
      return;
    }
    case "outcomes": {
      // Fed by the inbox sweep: forward-only and idempotent by source_id, so a replayed file is a no-op.
      const at = rest.indexOf("--json");
      const file = at >= 0 ? rest[at + 1] : undefined;
      if (!file) throw new Error("Usage: openapply outcomes --json <file>  (file: [...] or {\"items\": [...]})");
      const data = JSON.parse(readFileSync(file, "utf8"));
      const items = Array.isArray(data) ? data : data?.items;
      if (!Array.isArray(items)) throw new Error(`${file}: expected an array of outcome items, or {"items": [...]}`);
      const { applyOutcomes } = await import("./outcomes.js");
      console.log(JSON.stringify(applyOutcomes(items), null, 2));
      return;
    }
    case "connections": {
      // Fed by the connections check (loops/linkedin-connections.md): forward-only and idempotent, so a re-read page is a no-op.
      const at = rest.indexOf("--json");
      const file = at >= 0 ? rest[at + 1] : undefined;
      if (!file) throw new Error("Usage: openapply connections --json <file> [--dry-run]  (file: [{name, connectedOn}] or {\"connections\": [...]})");
      const data = JSON.parse(readFileSync(file, "utf8"));
      const list = Array.isArray(data) ? data : data?.connections;
      if (!Array.isArray(list)) throw new Error(`${file}: expected an array of connections, or {"connections": [...]}`);
      const { applyConnections } = await import("./outreach.js");
      console.log(JSON.stringify(applyConnections(list, { dryRun: rest.includes("--dry-run") }), null, 2));
      return;
    }
    case "backup": {
      // A consistent copy of the database plus every file OpenApply keeps (not the browser profile).
      const { backup, restoreHelp } = await import("./backup.js");
      const at = rest.indexOf("--keep");
      const keep = at >= 0 ? Number(rest[at + 1]) : undefined;
      if (keep !== undefined && !(keep >= 0)) throw new Error("Usage: openapply backup [dir] [--keep n]");
      const dir = rest.find((a, i) => !a.startsWith("--") && rest[i - 1] !== "--keep");
      const r = backup({ dir, keep });
      console.log(`Backed up ${r.files} files (${(r.bytes / 1e6).toFixed(1)} MB) to ${r.dir}${r.pruned.length ? `; removed ${r.pruned.length} older backup(s)` : ""}`);
      console.log(restoreHelp(r.dir));
      return;
    }
    case "scoreboard": {
      const init = rest.indexOf("--init-config");
      if (init >= 0) {
        const { initStrategy } = await import("./strategy.js");
        const from = rest[init + 1] && !rest[init + 1].startsWith("--") ? rest[init + 1] : undefined;
        console.log(`wrote ${initStrategy(from).path}${from ? ` from ${from}` : " with the built-in defaults"}`);
        return;
      }
      const { strategyScoreboard, scoreboardText } = await import("./scoreboard.js");
      const sb = strategyScoreboard();
      console.log(rest.includes("--json") ? JSON.stringify(sb, null, 2) : scoreboardText(sb));
      return;
    }
    case "intro": {
      const { strategyScoreboard } = await import("./scoreboard.js");
      if (rest.includes("--list")) {
        const t = strategyScoreboard().warmTouches;
        console.log(t.length ? t.map(x => `${x.date}  ${x.company} · ${x.person}  (${x.channel}, ${x.status})${x.notes ? `  ${x.notes}` : ""}`).join("\n") : "No warm intros on record. Log one: openapply intro <company> <person> [--via <who>] [--date YYYY-MM-DD] [--outcome conversation]");
        return;
      }
      const FLAGS = ["--via", "--date", "--outcome", "--kind", "--job", "--notes"];
      const flag: Record<string, string> = {};
      const words: string[] = [];
      for (let i = 0; i < rest.length; i++) {
        if (FLAGS.includes(rest[i])) { if (rest[i + 1] === undefined) throw new Error(`${rest[i]} needs a value`); flag[rest[i].slice(2)] = rest[++i]; }
        else if (rest[i].startsWith("--")) throw new Error(`Unknown option ${rest[i]}`);
        else words.push(rest[i]);
      }
      if (words.length !== 2) throw new Error('Usage: openapply intro <company> <person> [--via <who>] [--date YYYY-MM-DD] [--outcome waiting|replied|conversation|no_reply] [--kind intro|referral|event] [--job <id>] [--notes <text>]\nQuote names with spaces: openapply intro "Acme" "Sam Lee" --via "Dana Wu"');
      const { logWarm } = await import("./outreach.js");
      const o = logWarm({ company: words[0], person: words[1], via: flag.via, date: flag.date, outcome: flag.outcome as any, kind: flag.kind as any, jobId: flag.job, notes: flag.notes });
      const w = strategyScoreboard().outcomes.warm;
      console.log(`Logged: ${o.channel} to ${o.person} at ${o.company}, ${o.sentAt.slice(0, 10)} (${o.status}).\nWarm so far: ${w.interviews} of ${w.applications} ${w.applications === 1 ? "company" : "companies"} reached a conversation.`);
      return;
    }
    case "digest": {
      // Read-only: the database is opened read-only, so this is safe beside a fill, a sync or the dashboard.
      const opt = (name: string) => { const at = rest.indexOf(name); if (at < 0) return undefined; if (!rest[at + 1] || rest[at + 1].startsWith("--")) throw new Error(`${name} needs a value`); return rest[at + 1]; };
      const { buildDigest, digestHtml, digestText, markDigestSent } = await import("./digest.js");
      const { writeFileSync } = await import("node:fs");
      // After the mail went out: the next digest starts from here. The state file is the only thing a digest run writes.
      if (rest.includes("--mark-sent")) { console.log(`digest marked sent at ${markDigestSent(opt("--mark-sent"))}`); return; }
      const g = buildDigest({
        since: opt("--since"),
        sweepDir: opt("--sweep-dir") ?? process.env.OPENAPPLY_SWEEP_DIR,
        omit: (opt("--omit") ?? process.env.OPENAPPLY_DIGEST_OMIT)?.split(","),
      });
      const html = opt("--html"), text = opt("--text");
      if (html) writeFileSync(html, digestHtml(g));
      if (text) writeFileSync(text, digestText(g));
      console.log(rest.includes("--json") ? JSON.stringify(g, null, 2) : digestText(g));
      return;
    }
    case "adoption": {
      // Reads GitHub's own numbers for a repository you maintain, through your gh login. Nothing is collected from anyone's install.
      const { adoptionText, readAdoption, saveAdoption, snapshotAdoption, summarizeAdoption } = await import("./adoption.js");
      const at = rest.indexOf("--repo");
      if (at >= 0 && (!rest[at + 1] || rest[at + 1].startsWith("--"))) throw new Error("--repo needs a value, like owner/name");
      const prev = readAdoption();
      const repo = (at >= 0 ? rest[at + 1] : undefined) ?? process.env.OPENAPPLY_ADOPTION_REPO ?? prev?.repo;
      if (!repo) throw new Error("Usage: openapply adoption --repo owner/name  (the repo is remembered after the first run; OPENAPPLY_ADOPTION_REPO also works)");
      let store = prev;
      if (!rest.includes("--no-fetch")) { store = snapshotAdoption(repo, prev); saveAdoption(store); }
      if (!store) throw new Error("No adoption snapshot yet. Run it without --no-fetch first.");
      const { lastDigestSentAt } = await import("./digest.js");
      const s = summarizeAdoption(store, lastDigestSentAt() ?? new Date(Date.now() - 86400e3).toISOString());
      console.log(rest.includes("--json") ? JSON.stringify(s, null, 2) : adoptionText(s).trimEnd());
      return;
    }
    case "ui": {
      const { startServer } = await import("./server/http.js");
      const port = Number(rest[0]) || Number(process.env.OPENAPPLY_PORT) || 4646;
      // A phone on the same Tailnet reaches the dashboard by its tailnet name; list it here (repeatable) so the
      // DNS-rebinding guard accepts it. OPENAPPLY_ALLOW_HOSTS=a,b does the same from the environment.
      const allowHosts: string[] = [];
      for (let i = 0; i < rest.length; i++) if (rest[i] === "--allow-host" && rest[i + 1]) allowHosts.push(rest[i + 1]);
      const s = await startServer(port, { allowHosts });
      console.log(`OpenApply dashboard: ${s.url}  (Ctrl+C to stop)`);
      if (s.lan.length) console.log(`  on your network: ${s.lan.join("  ")}`);
      if (allowHosts.length) console.log(`  also reachable at these hosts: ${allowHosts.join(", ")}`);
      // Keeps the index under a day old while the main dashboard runs; previews on other ports leave it alone.
      const { autoSyncWanted, startAutoSync } = await import("./autosync.js");
      if (autoSyncWanted(port)) startAutoSync();
      // A restart or Ctrl+C takes the fill browser with it; otherwise Dia lives on, orphaned, with every old tab.
      for (const sig of ["SIGTERM", "SIGINT"] as const) process.once(sig, () => {
        setTimeout(() => process.exit(0), 15_000).unref(); // Dia takes ~11 s to close; launchd kills at 20 s
        import("./apply/browser.js").then(b => b.closeBrowser()).finally(() => process.exit(0));
      });
      return; // server keeps the process alive
    }
    case "mcp":
      await import("./mcp.js");
      return;
    case "init":
      return init(rest[0]);
    case "doctor":
      return doctor();
    case "connect": {
      const mcp = join(pkgRoot, "dist", "mcp.js");
      console.log(`Claude Code:\n  claude mcp add -s user openapply -- node ${mcp}\n
Codex:\n  codex mcp add openapply -- node ${mcp}\n
Cursor / Claude Desktop / other clients (mcpServers JSON):\n  { "openapply": { "command": "node", "args": ["${mcp}"] } }`);
      return;
    }
    default:
      console.log(HELP);
  }
}

async function init(resumePath?: string) {
  const { loadProfile, saveProfile, profileStatus } = await import("./profile.js");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const p = loadProfile();
  const ask = async (q: string, cur?: string) => (await rl.question(`${q}${cur ? ` [${cur}]` : ""}: `)).trim() || cur || "";
  if (!p) console.log(WELCOME);
  if (!existsSync(chromium.executablePath()) && process.stdin.isTTY) {
    const yes = (await ask("OpenApply fills forms and renders PDFs in Chromium, which is not installed yet. Install it now, about 150 MB? (y/n)", "y")).startsWith("y");
    if (yes) installChromium();
    else console.log("Skipped. Install it later with: npx playwright install chromium");
  }
  if (resumePath) {
    const { importResume } = await import("./resume-import.js");
    const r = await importResume(resumePath);
    console.log(`Imported resume: ${r.experience.length} roles, ${r.education.length} schools.`);
  }
  const firstName = await ask("First name", p?.firstName);
  const lastName = await ask("Last name", p?.lastName);
  const email = await ask("Email", p?.email);
  const phone = await ask("Phone", p?.phone);
  const location = await ask("Location (city, state)", p?.location);
  const linkedin = await ask("LinkedIn URL", p?.linkedin);
  const auth = await ask("Authorized to work in the US? (y/n)", p?.workAuthorizedUS === undefined ? undefined : p.workAuthorizedUS ? "y" : "n");
  const spons = await ask("Need visa sponsorship? (y/n)", p?.needsSponsorship === undefined ? undefined : p.needsSponsorship ? "y" : "n");
  const titles = await ask("Target titles, comma separated", p?.targets?.titles?.join(", "));
  const locs = await ask("Target locations, comma separated", p?.targets?.locations?.join(", "));
  const remoteOk = await ask("Open to remote? (y/n)", p?.targets?.remoteOk === undefined ? "y" : p.targets.remoteOk ? "y" : "n");
  rl.close();
  const list = (s: string) => s.split(",").map(x => x.trim()).filter(Boolean);
  saveProfile({
    firstName, lastName, email, phone, location, linkedin,
    workAuthorizedUS: auth.startsWith("y"), needsSponsorship: spons.startsWith("y"),
    targets: { titles: list(titles), locations: list(locs), remoteOk: remoteOk.startsWith("y") },
  });
  const st = profileStatus();
  const sync = process.env.OPENAPPLY_INDEX_URL ? "openapply sync (loads the shared index)" : "openapply sync (reads about 8,700 job boards; a few minutes)";
  console.log(st.missing.length ? `Saved. Still missing: ${st.missing.join(", ")}` : `Saved. Next:\n  1. ${sync}\n  2. openapply connect (adds OpenApply to your AI agent)\n  3. openapply ui (your dashboard at http://127.0.0.1:4646)`);
}

const WELCOME = `Welcome to OpenApply. Everything stays on this computer, in ${home()}.

Before you start:
- You approve every application before it is sent, and you are responsible for each one.
- Some employers restrict automated submissions in their terms; finish those by hand.
- CAPTCHAs and logins are yours to complete. OpenApply never solves or bypasses them.
- Only the employer's own form, and the AI model you choose, ever see your details.
`;

/** Playwright's own installer, run with this Node: the same as `npx playwright install chromium`, without npx. */
function installChromium(): void {
  const { spawnSync } = createRequire(import.meta.url)("node:child_process") as typeof import("node:child_process");
  const cli = join(dirname(createRequire(import.meta.url).resolve("playwright/package.json")), "cli.js");
  const r = spawnSync(process.execPath, [cli, "install", "chromium"], { stdio: "inherit" });
  if (r.status !== 0) console.log("Chromium did not install. Try again with: npx playwright install chromium");
}

async function doctor() {
  const ok = (b: boolean, msg: string) => console.log(`${b ? "ok  " : "FAIL"}  ${msg}`);
  const [maj, min] = process.versions.node.split(".").map(Number);
  ok(maj > 22 || (maj === 22 && min >= 13), `node ${process.versions.node} (need >= 22.13 for node:sqlite)`);
  ok(existsSync(chromium.executablePath()), `chromium for playwright (${existsSync(chromium.executablePath()) ? "installed" : "run: npx playwright install chromium"})`);
  const s = db.jobStats();
  ok(true, `state dir ${home()}`);
  ok(s.open > 0, `job index: ${s.open} open roles, ${s.boards} boards, last sync ${s.lastSync ?? "never"}`);
  const { profileStatus } = await import("./profile.js");
  const st = profileStatus();
  ok(st.hasResume, `resume ${st.hasResume ? "imported" : "missing (openapply init <file>)"}`);
  ok(st.missing.length === 0, `profile ${st.missing.length ? `missing ${st.missing.join(", ")}` : "complete"}`);
  // Optional pieces: reported, never a failure.
  const note = (msg: string) => console.log(`note  ${msg}`);
  const { spawnSync } = await import("node:child_process");
  const { agentBin, agentCli, agentModel } = await import("./paths.js");
  const agent = agentCli();
  const bin = agentBin();
  const name = agent === "trae" ? "traecli" : "claude";
  const found = spawnSync(bin, ["--version"], { timeout: 8000, stdio: "ignore" }).status === 0;
  note(found
    ? `${name} command found (${bin}): dashboard Draft and Ask use it with the ${agentModel()} model`
    : `${name} command not found: dashboard Draft and Ask are off (install ${name}, or set ${agent === "trae" ? "OPENAPPLY_TRAE_BIN" : "OPENAPPLY_CLAUDE_BIN"}); Ask can still use ANTHROPIC_API_KEY or OPENAI_API_KEY`);
  note(`agent CLI: OPENAPPLY_AGENT=${agent} (set it to ${agent === "trae" ? "claude" : "trae"} to switch)`);
  const { texEngine } = await import("./pdf.js");
  const tex = texEngine();
  note(tex ? `TeX engine ${tex}: LaTeX cover letters on` : "no TeX engine: cover letters render as HTML (install tectonic for LaTeX)");
  if (process.platform !== "win32") {
    const { statSync } = await import("node:fs");
    const mode = statSync(home()).mode & 0o777;
    ok(!(mode & 0o077) || !!process.env.OPENAPPLY_KEEP_MODE, `data folder permissions ${mode.toString(8)}${mode & 0o077 ? " (others can read it; any OpenApply command tightens it to 700)" : ""}`);
  }
  const { backupRoot } = await import("./backup.js");
  const { readdirSync } = await import("node:fs");
  const last = existsSync(backupRoot()) ? readdirSync(backupRoot()).filter(n => /^\d{4}-/.test(n)).sort().at(-1) : undefined;
  note(last ? `last backup ${last} in ${backupRoot()}` : "no backups yet: run openapply backup");
}

main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
