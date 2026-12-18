# OpenApply

A free, local, open-source job-search toolkit for your AI agent. Add it to Claude Code, Codex, Cursor or any MCP client and your agent can:

- **Find** open roles across 8,700+ company job boards (Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Recruitee, Workday) plus free remote feeds and HN Who's Hiring, about 250k live roles, ranked against your profile.
- **Tailor** a resume, cover letter and answers per role, written by your agent's own model and checked against your master resume so nothing gets invented.
- **Apply** by opening the employer's real application form in a visible browser, filling every field it can, attaching the tailored PDFs, and stopping before Submit until you say yes.
- **Track** applications, recruiter outreach and follow-ups, with a local review dashboard.

No account, no API key, no subscription, no server. Everything lives in `~/.openapply` on your machine.

![The OpenApply review screen: three filled applications waiting for approval, with truth-guard warnings and an Approve button (sample data)](docs/dashboard-review.webp)

## Why it works differently

Paid "AI appliers" sell volume. Startup recruiters keep saying volume is the wrong lever: a person reads every answer, AI-polished applications all sound alike, and the candidates who get hired show they understand the business, bring proof of work, and reach the team directly. OpenApply is built around that:

| | |
|---|---|
| Truth guard | New numbers, employers, titles, schools, dates or skills in a tailored resume that are not in your master resume are flagged. |
| Voice guard | Flags AI-cliche phrasing ("I am thrilled", "passionate about", "leverage", "fast-paced environment"...) and generic letters that never name the company. Tailoring uses samples of your own writing. |
| You write the "why" | "Why this company" questions go back to you (or your saved story) instead of invented enthusiasm. |
| Approval gate | `fill_application` returns a one-time code and a screenshot. `submit_application` only works with that code (after you said yes) or after you approve that exact fill in the dashboard. Re-filling, re-opening or navigating the form voids an approval, and the agent cannot mark anything approved itself. |
| CAPTCHA hand-off | CAPTCHAs and login walls are never solved or bypassed for you. When a challenge appears the run stops, records it under Captchas, and leaves the visible browser open. You clear it yourself — there or from your phone on the local PWA — and OpenApply relays only your own action. |
| Company intel | Hiring signals from the index (open and new roles by team, seniority mix), why-now inferences from the posting, proof-of-work project ideas, sharp interview questions. |
| Outreach | Who to contact and how, short-message rules, a log of touches, and weekly follow-up reminders (up to three nudges). OpenApply never scrapes LinkedIn or invents contact details. |

## Install

Requires Node 22.13+ (built-in `node:sqlite` without a flag). macOS is the daily-driven platform; Linux passes the full test suite in CI; Windows runs in CI as a preview and is not supported yet.

```bash
git clone https://github.com/nturl/openapply.git openapply && cd openapply
npm install                      # also builds dist/
npm link                         # optional: puts `openapply` on your PATH
openapply init ~/resume.pdf      # profile + resume; offers to install Chromium
openapply sync                   # build the job index (or: openapply sync --from <shared index URL>)
openapply doctor                 # check everything
```

No resume handy? Start from the sample, a complete fictional profile that uses every field the app reads, then edit it: `mkdir -p ~/.openapply && cp examples/profile.example.json ~/.openapply/profile.json`.

Connect it to your agent (`openapply connect` prints these with your real path):

```bash
claude mcp add -s user openapply -- node /absolute/path/to/openapply/dist/mcp.js
```

```bash
codex mcp add openapply -- node /absolute/path/to/openapply/dist/mcp.js
```

Cursor, Claude Desktop and other clients take the usual `mcpServers` entry: `{ "openapply": { "command": "node", "args": ["/absolute/path/to/openapply/dist/mcp.js"] } }`.

Then ask your agent something like: *"Use OpenApply. Import my resume from ~/resume.pdf, find remote product roles that fit me, and get the best one ready. Show me before you submit anything."*

## CLI

```
openapply init [resume-file]   set up your profile (imports a resume if given)
openapply sync [--no-feeds]    refresh the local job index (about 8,700 boards; a few minutes)
openapply sync --from <file|url>  load a shared index file instead of crawling (or set OPENAPPLY_INDEX_URL)
openapply export-index <file>  write the open roles as a shared index file
openapply search <words...>    search open roles
openapply matches [n]          roles ranked against your profile
openapply export-history [--format history|tracker]  export dated application history as JSON
openapply outcomes --json <file>  record employer replies read from mail (rejections, interviews); a replay is a no-op
openapply scoreboard [--json]  this week's sends and conversations against your targets, 48-hour person flags, follow-ups, the decision gate
openapply digest [--since <ISO>] [--html <file>] [--text <file>] [--json]  the overview to mail yourself, read-only: one lead item, forms waiting on your Submit, what changed since the last digest, nudges due, pipeline counts (--sweep-dir <dir> or OPENAPPLY_SWEEP_DIR adds an inbox sweep's last run; --omit a,b or OPENAPPLY_DIGEST_OMIT leaves rows out)
openapply digest --mark-sent <ISO>  record that a digest was sent (digest-state.json in the data folder), so the next one starts from there
openapply adoption [--repo owner/name] [--json] [--no-fetch]  for maintainers of a public repo: saves its stars, forks, visitors and clones to adoption.json through your own `gh` login (GitHub drops traffic after 14 days; this keeps every day). Reads GitHub only, collects nothing from anyone's install. The digest shows it as an Adoption line
openapply scoreboard --init-config [file]  write strategy.json (targets, lead companies, milestones, gate) once; never overwrites
openapply ui [port] [--allow-host <name>]  review dashboard at http://127.0.0.1:4646 (--allow-host accepts a phone's tailnet name)
openapply mcp                  run the MCP server on stdio
openapply backup [dir] [--keep n]  consistent copy of the database and your files (default ~/.openapply-backups, keeps 5)
openapply doctor               check the install
openapply connect              print the connect commands for your agents
```

Run it as `node dist/cli.js ...` or `npm link` once to get `openapply` on your PATH.

## MCP tools

| Area | Tools |
|---|---|
| Setup | `get_started`, `import_resume`, `get_resume`, `save_resume`, `get_profile`, `update_profile` |
| Jobs | `sync_jobs`, `search_jobs`, `get_job`, `list_matches`, `index_stats`, `discover_company` |
| Research | `company_brief`, `hiring_signals` |
| Tailoring | `get_tailoring_brief`, `save_application_pack`, `get_application_pack`, `draft_why_us` |
| Applying | `inspect_application`, `fill_application`, `submit_application`, `close_browser` |
| Tracking | `save_job`, `update_application`, `list_applications`, `export_history`, `pipeline_summary`, `log_event`, `open_dashboard`, `strategy_scoreboard` (read-only) |
| Outreach | `get_outreach_brief`, `log_outreach`, `log_warm_intro`, `update_outreach`, `list_outreach`, `due_follow_ups` |

Plus a `find_and_apply` prompt. The server also ships instructions that tell the agent the flow and the approval rule.

## Export application history

```sh
openapply export-history > history.json
openapply export-history --format tracker > tracker.json
```

The default `history` format uses the existing `import-history` record schema. The optional `tracker` format is designed for external application trackers: versioned JSON with `source`, `external_id` (stable opaque ID), `company_name`, `job_title`, `date_applied`, `job_link` when available, `status`, `source_status`, and `updated_at`. `submitted` maps to `applied`; interview, offer and rejection retain their meaning. Withdrawn and ghosted records carry a null mapped status and preserve the original status for review instead of silently changing it.

Both formats export only dated, recorded submissions and their later outcomes, including imported history. The export does not independently verify employer receipt. It omits drafts, undated records, private notes, resumes, browser data, and approval codes. To avoid leaking private URL parameters, posting links containing credentials, queries or fragments are omitted. The default file can be imported with `openapply import-history history.json`; the existing importer has its usual URL/company/title matching limitations. Review the records before importing or sharing. No network calls or external writes occur. MCP clients can request the same output via `export_history` with optional `format`.

## How it works

- **Index**: `src/sources/*` fetch each ATS's public JSON API and free feeds; `src/sync.ts` runs them through a 16-way pool into SQLite with FTS5 (`src/db.ts`). Roles that disappear from a board are marked closed. `discover_company` finds and adds any company's board by name (a Workday employer by its myworkdayjobs.com career-site URL).
- **Matching**: `src/match.ts` scores roles against your target titles, keywords, resume terms, location, remote preference, salary floor and recency, with reasons.
- **Tailoring**: the MCP server makes no LLM calls. `get_tailoring_brief` hands your agent the posting, your master resume, your voice samples and the rules; the agent writes; `save_application_pack` runs the truth and voice guards and renders one-page PDFs with Chromium.
- **Ask panel** (optional): each job in the dashboard has an Ask box for questions like "which project should I lead with here?". It uses a model you already have: the `claude` command if Claude Code is installed (your Claude login, no key), or the `traecli` command if you set `OPENAPPLY_AGENT=trae` (TraeCode CLI, your Trae login, running its `auto` model by default), else `ANTHROPIC_API_KEY`, else `OPENAI_API_KEY` with `OPENAPPLY_ASK_MODEL` (set `OPENAI_BASE_URL` for any OpenAI-compatible server). `OPENAPPLY_AGENT` also drives the dashboard's Draft work, so one switch moves both from `claude` to `traecli`. It reads the posting, your pack and your resume, sends them to that provider, and changes nothing. With no model set up, the panel stays off. Two ways to give it more about you: write `~/.openapply/about.md` (plain notes on your projects and the details your resume leaves out; sent with every question), and, with the `claude` command, put `{ "connectors": ["granola"] }` in `~/.openapply/ask.json` so it can read your own Granola meeting notes through your Claude account. To cut the panel's output tokens, set `OPENAPPLY_TERSE=terse` (tight prose) or `caveman` (telegraphic), or `"terse"` in `ask.json`: a terse-output skill that trims the model's own explanation and never the text you send or the drafted answer inside a fenced block. Each thread is kept between visits — one per job, strategy card or outreach row, stored in the local database — so the conversation is still there when you come back to that card. A thread longer than about 60k tokens is compacted on its own (older turns folded into a short summary, the recent turns kept as written), and the Compact button does it by hand; `OPENAPPLY_COMPACT_AT` moves the threshold. Each answer shows the tokens it used, a local CLI run is stopped after `OPENAPPLY_ASK_TIMEOUT_MS` (default 15 minutes), and a tool call under way is shown while the answer streams.
- **Company research** (optional): AI drafts of form answers and outreach first look up recent news on the company (funding, launches, customers) and use one or two details, with sources shown under the draft. It uses [Exa](https://exa.ai) when `EXA_API_KEY` (or `exaApiKey` in `ask.json`) is set, else web search through the `claude` command. Results are cached per company in `~/.openapply/research/` for a week (`researchMaxAgeDays`). Turn it off with `{ "research": "off" }` in `ask.json`, or force one source with `"exa"` or `"web"`.
- **Why-us drafts**: `draft_why_us` (and the dashboard's Draft button beside a why-us TODO) hands the agent the posting, your resume bullets, `profile.proofPoints` and `profile.avoidClaims`, and saves one 60 to 110 word paragraph that ties one company fact to one thing you did. It lands as "Drafted, review": Fill stays locked until you edit it or click Keep it. With no honest link it saves a short stub you must rewrite. Extra guards on these answers: length, names the company, no dashes, no "honestly", no three-item lists, nothing on the avoid list.
- **Your voice** (optional): `~/.openapply/voice.md` is a plain Markdown guide to how you write. Every drafter gets it whole: the Ask panel, and the outreach, tailoring and why-us briefs your agent reads (`voiceGuide`). Under a heading that starts with "Never", each phrase in double quotes is one you never write; a bullet that opens `Outreach:`, `Answers:` or `Letters:` applies only there. The voice guard flags those in every saved draft, next to a built-in list of things a model writes and a person does not (em dashes in a message, "honestly", "I hope this finds you well", "drive impact", a leftover `[placeholder]`). A drafted form answer is fixed or sent back for one rewrite before you see it. `scripts/voice-eval.ts` scores drafts against messages you really wrote, so a change to the guide can be measured.
- **Applying**: `src/apply/*` drives a persistent, visible Chromium profile with adapters for Greenhouse, Lever and Ashby plus a generic form filler. Profile basics, files, work authorization, EEO (declined by default) and saved answers are mapped automatically; anything required and unknown comes back as `missing` for your agent to ask you.
- **Dashboard**: `openapply ui` serves `ui/` and a local JSON API bound to 127.0.0.1 with Host, Origin and header checks.
- **Phone (PWA)**: the dashboard installs to a phone's home screen. A phone needs a secure context, so reach it over your own Tailnet with a Tailscale https certificate — either serve it from the dashboard itself (`make cert TS_NAME=<machine>.tailnet.ts.net` once, then `make dev TS_NAME=<machine>.tailnet.ts.net`), or let Tailscale terminate TLS (`tailscale serve --bg 4646`, with the dashboard run as `openapply ui --allow-host <machine>.tailnet.ts.net`). Then turn on **Phone notifications** in Settings. When a run stops and needs you (a challenge to clear, a form to review) OpenApply sends a Web Push to your phone, so you can act without sitting at the machine. Push is VAPID-identified and RFC 8291-encrypted to your subscription; it is off until you enable it.
- **Scoreboard**: `src/scoreboard.ts` counts only what went out and who answered: warm asks (introductions, referrals and people met in person, each person once; cold notes are counted apart), submitted applications, first conversations, and rounds passed. Rounds come only from logged markers (`log_event` with JSON `round: 2`), never guessed from dates. Targets, lead companies, milestones and the decision gate live in `strategy.json` in the data folder; reads never write it.

State: `~/.openapply/` holds `openapply.db`, `profile.json`, `resume.json`, `packs/<job>/`, `screenshots/`, `browser-profile/`, and `boards.json` for boards you add. Override with `OPENAPPLY_HOME`. Set `OPENAPPLY_HEADLESS=1` to hide the browser (not recommended when applying).

## Your data

- **Where it lives.** Everything stays in `~/.openapply/` (or `OPENAPPLY_HOME`). On macOS and Linux the folder is owner-only (`700`) and files OpenApply writes are `600`; set `OPENAPPLY_KEEP_MODE=1` if another account on your machine must read it. Profile, resume and pack files are written all at once (temp file, then rename), so a crash never leaves half a file.
- **What leaves your machine.** Job-board reads go to each ATS's public API. An application goes only to the employer's own form, after your approval. Tailoring is done by your own agent's model. The optional Ask panel sends the posting, your pack, your resume, `about.md` and any fact-bank files to the provider you set up. Phone notifications, if you turn them on, go to your browser's push service (Apple, Google) as an encrypted Web Push to your own subscription. Nothing is sent anywhere else, and there is no telemetry.
- **Keys.** Prefer `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` in your environment over an `apiKey` in `ask.json`.
- **Backups.** `openapply backup` writes a consistent copy of the database (SQLite `VACUUM INTO`) plus your profile, resume, packs and config to `~/.openapply-backups/<time>/` and keeps the newest 5 (`--keep n`, or `OPENAPPLY_BACKUP_DIR`). The browser profile is left out. To restore, quit the dashboard and agents, move `~/.openapply` aside and copy a backup in its place.
- **One machine.** The database uses SQLite's WAL mode, which is only safe when every reader and writer runs on the machine that holds the file. Do not open `openapply.db` from a VM, a container mount or a network share while OpenApply runs; use the dashboard, the CLI or the MCP server on that machine instead.

## Settings

The dashboard has a **Settings** page (`openapply ui` → Settings) for choices you make once and that are kept in `ask.json` in the data folder:

- **Apply mode** (`applyMode`) — `all` (default) or `direct`. `direct` skips site-hosted Easy Apply and other wizard flows, so OpenApply only applies on the employer's own form.
- **Phone notifications** (`pushEnabled`, `pushSubject`) — off until you turn them on; see **Phone (PWA)** above.

Environment variables (each overrides the same-named choice):

| Variable | What it does |
|---|---|
| `OPENAPPLY_HOME` | Data folder (default `~/.openapply`) |
| `OPENAPPLY_BACKUP_DIR` | Backup folder (default `~/.openapply-backups`) |
| `OPENAPPLY_KEEP_MODE` | Set to `1` to leave the data folder's permissions alone |
| `OPENAPPLY_CLAUDE_BIN` | Path to the `claude` command (default: `~/.local/bin/claude` when present, else `claude` on PATH) |
| `OPENAPPLY_AGENT` | Which local agent CLI drives Draft and Ask: `claude` (default) or `trae` (TraeCode CLI) |
| `OPENAPPLY_TRAE_BIN` | Path to the `traecli` command when `OPENAPPLY_AGENT=trae` (default: `~/.local/bin/traecli` when present, else `traecli` on PATH) |
| `OPENAPPLY_AGENT_MODEL` | Model the agent CLI runs (default `auto` for trae, `sonnet` for claude) |
| `OPENAPPLY_ASK_PROVIDER`, `OPENAPPLY_ASK_MODEL` | Ask panel provider (`claude-cli`, `trae-cli`, `anthropic`, `openai`) and model |
| `OPENAPPLY_TERSE` | Terse-output skill on the Ask panel: `terse` (tight prose) or `caveman` (telegraphic), to cut output tokens. Default off; `terse` in `ask.json` wins |
| `OPENAPPLY_COMPACT_AT` | Ask thread size in tokens at which the panel compacts it on its own: older turns folded to a summary, recent turns kept. Default 60000; `0` turns automatic compaction off (the Compact button still works) |
| `OPENAPPLY_ASK_TIMEOUT_MS` | How long one local CLI Ask answer (`claude` or `traecli`) may run before it is stopped. Default 900000 (15 minutes) |
| `OPENAPPLY_BROWSER_PATH` | A Chromium-based browser to fill forms in, instead of Playwright's Chromium |
| `OPENAPPLY_BROWSER_LAUNCH` | `open` (macOS only): start that browser through LaunchServices, for a dashboard run as a LaunchAgent |
| `OPENAPPLY_HEADLESS` | `1` hides the browser (not recommended when applying) |
| `OPENAPPLY_PORT` | Dashboard port (default 4646) |
| `OPENAPPLY_BIND` | Address the dashboard binds (default `127.0.0.1`; `0.0.0.0` to reach it from the LAN or Tailnet) |
| `OPENAPPLY_TLS_CERT`, `OPENAPPLY_TLS_KEY` | PEM cert and key; with both set the dashboard serves https itself (see Tailscale TLS) |
| `OPENAPPLY_ALLOW_HOSTS` | Comma-separated Host names the dashboard also accepts (a phone's tailnet name), besides 127.0.0.1 and localhost |
| `OPENAPPLY_TEX` | A TeX engine path for LaTeX cover letters, or `off` |
| `OPENAPPLY_INDEX_URL` | An https URL (or file) of a shared index: `sync`, `sync_jobs` and the daily auto-sync load it instead of crawling every board. `sync --live` crawls anyway |

## Tailscale TLS

A phone's service worker and Web Push need a secure context (https). Over your own Tailnet, Tailscale issues a certificate for your machine's `.ts.net` name (`tailscale status` shows it) once **HTTPS Certificates** is enabled in the Tailscale admin **DNS** settings. Enable that once; after it you never handle a cert or key.

**Tailscale terminates https** (the default, and what `make dev` does). `make dev` starts the dashboard and runs `tailscale serve` for you, so the phone opens a plain https URL on the tailnet name:

```bash
make dev                                # dashboard + tailscale serve, no cert or key
# phone: https://<machine>.tailnet.ts.net/
```

Tailscale holds and renews the cert, the dashboard stays reachable on the tailnet, and only the tailnet can reach the proxy. Set `TS_SERVE=0` to skip it, or run `make serve` to (re)enable it without restarting the dashboard. If you start the CLI yourself (`openapply ui`), add `--allow-host <machine>.tailnet.ts.net`: the proxy forwards the tailnet name as the `Host` header, which the loopback default would refuse.

**The dashboard serves https itself** (only if you want the dashboard, not Tailscale, to hold TLS). Fetch a cert once, then start dev with it:

```bash
make cert TS_NAME=<machine>.tailnet.ts.net
make dev TS_NAME=<machine>.tailnet.ts.net
```

`make dev` then hands `OPENAPPLY_TLS_CERT`/`OPENAPPLY_TLS_KEY` to the dashboard and binds every interface, so the phone opens `https://<machine>.tailnet.ts.net:4646` (the CLI prints it). Set those two variables yourself instead of `TS_NAME` if you keep the cert elsewhere. The cert and key land in `.certs/`, which is git-ignored.

## Responsible use

OpenApply fills forms the way you would, in a visible browser, and only submits after you approve that exact fill. Keep it that way:

- You are responsible for every application sent in your name. Read each one before you approve it.
- Some employers and job sites restrict automated submissions in their own terms. Check them, and finish by hand where they ask you to.
- CAPTCHAs and login walls are yours to complete; OpenApply never solves or bypasses them.
- Apply to a focused list. A full `sync` reads thousands of public job boards; run it once a day at most.

## Shared index

A full `sync` reads every board itself. To spare new users that wait and the job boards that load, one machine (or the scheduled `index-snapshot` workflow) can run the crawl and publish the result: `openapply export-index openapply-index.ndjson.gz` writes every open role as gzipped JSON lines (postings only: never your applications, profile or notes). Everyone else runs `openapply sync --from <url>` or sets `OPENAPPLY_INDEX_URL`. Full posting text is still fetched on demand, and roles a board no longer lists are closed as in a live sync.

## Board registry

`data/boards.json` lists boards that answered with at least one open role when last verified. Refresh or extend it with `npx tsx scripts/seed-boards.ts` (incremental, cached, polite rate limits; `--rebuild` regenerates from cache without network). Candidate slugs come from YC's public company list, hand-picked lists, and the MIT-licensed [Feashliaa/job-board-aggregator](https://github.com/Feashliaa/job-board-aggregator) slug lists. Known aggregator and mass-reposting boards are excluded.

## Development

```bash
npm test             # unit + integration tests (fixture ATS forms, MCP over stdio)
npm run typecheck
npx tsx scripts/live-sources.ts            # hit one real board per source
npx tsx scripts/live-fill.ts <applyUrl>    # fill a real form with a fictional profile; never submits
```

Architecture and module contracts: [ARCHITECTURE.md](ARCHITECTURE.md). Adding a job source or a form filler for a new ATS: [CONTRIBUTING.md](CONTRIBUTING.md). CI runs typecheck and the tests on macOS and Linux for every pull request.

## Limits

- Employer forms change. Adapters cover the common Greenhouse, Lever and Ashby layouts; other sites use the generic filler and may need you to finish in the browser.
- Workday roles are searched and read in full, but Workday forms are not filled (each employer needs its own Workday account): apply in your browser and record it. iCIMS and Taleo are not supported. LinkedIn Easy Apply is filled up to LinkedIn's review page, paced like a person; you click Submit yourself. Set apply mode to `direct` in Settings to skip it.
- Real submission success pages are inferred from each ATS's known confirmation states; always check the screenshot.
- The approval gate keeps an agent from submitting what you have not seen; it is not a defense against other software running as you on your own machine.
- Use it like a person would: a focused list, your own words, your approval on every send.

## License

MIT
