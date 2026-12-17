import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { placeNames, readPlace } from "./search.js";
import { postingAge } from "./age.js";
import * as db from "./db.js";
import { loadProfile, saveProfile, loadResume, saveResume, profileStatus } from "./profile.js";
import { importResume } from "./resume-import.js";
import { listMatches } from "./match.js";
import { tailoringBrief, savePack, loadPack, reviewPack, updatePack, packOpenTodos, pipelineTodos } from "./tailor.js";
import { inspectForm, fillForm, submitForm, closeBrowser } from "./apply/engine.js";
import { saveJob, updateStatus, pipeline } from "./track.js";
import { HISTORY_EXPORT_FORMATS, HISTORY_STATUSES, exportHistory, importHistory, logAppliedOffsite } from "./history.js";
import { isApplied, priorFields } from "./prior.js";
import { OUTCOME_KINDS, ageOutProposals, applyOutcomes } from "./outcomes.js";
import { sync } from "./sync.js";
import { getRun } from "./runs.js";
import { autoSyncRunning, DEFAULT_PORT } from "./autosync.js";
import { discoverCompany, addUserBoards } from "./discover.js";
import { logOutreach, logWarm, WARM_KINDS, draftOutreach, updateOutreach, listOutreach, dueFollowUps, outreachBrief, rateOutreach, applyConnections, type OutreachRow } from "./outreach.js";
import { getJobFull } from "./details.js";
import { addLinkedInJob } from "./linkedin.js";
import { emptyMatchesNote, markAgentSeen, setupStatus } from "./setup.js";
import { strategyScoreboard } from "./scoreboard.js";
import { outcomeReport } from "./learn.js";
import { hiringSignals, companyBrief } from "./intel.js";
import { findEverywhere } from "./find.js";
import { gradeOutreach, reviseOutreach } from "./voice-panel.js";
import { decideProposal, listProposals, loadLessons, lessonsFile } from "./lessons.js";
import type { ApplicationPack, Job } from "./types.js";

export const INSTRUCTIONS = `OpenApply is a free, local job-search toolkit. It searches live roles from public company job boards, helps tailor a resume and cover letter per role, fills the employer's real application form in a visible browser, and tracks applications and outreach.

What works (from startup recruiters): a focused list beats volume; a person reads every answer; AI-polished text that sounds like everyone else hurts; knowing why the company is hiring now, showing proof of work, and reaching a recruiter or hiring manager directly (with a weekly follow-up) beat a cold application. Steer the user that way.

Typical flow:
1. get_started. If there is no resume, ask the user for a file path and call import_resume, review the parsed result, fix it with save_resume. Fill gaps with update_profile: targets (pick 2 of role, stage, geography, industry to be strict on), work authorization, salary, a few voiceSamples the user wrote themselves, and their story.
2. sync_jobs once a day, then list_matches or search_jobs. Help the user pick a short list.
3. For each pick: company_brief (signals, why now, proof-of-work ideas), then get_tailoring_brief. Write the tailored resume JSON, cover letter and answers in the user's voice, then save_application_pack. Fix truth-guard warnings (never invent employers, titles, dates, numbers or skills) and rewrite anything flagged "Voice:". For "why us" questions, call draft_why_us: it ties one fact about the company to one thing the user has really done, saves it as a draft the user must review, and says when there is no honest link.
4. inspect_application, answer missing required questions (ask the user for anything personal), then fill_application.
5. SHOW THE USER the preview (filled values, warnings, screenshot path) and ask for an explicit yes. Only then call submit_application with the confirmation code. Never submit without the user's yes. On a CAPTCHA or login wall, stop: the user finishes in the open browser window, then call update_application.
6. Outreach: get_outreach_brief, then save the short message with draft_outreach so it waits in the dashboard (Outreach, "Ready to send") for the user to copy, send themselves and mark sent. Use log_outreach only for touches the user already made, and check due_follow_ups each session.
7. Track replies and interviews with update_application and log_event. open_dashboard gives the user a local review page.
   After reading mail, pass the rejections, interviews and acknowledgements it shows to apply_outcomes (never invent one), and record applications sent outside OpenApply with log_applied_offsite.
8. LinkedIn Easy Apply: add_linkedin_job with the job's URL, company, title and text read off the page, then the same pack, inspect and fill steps. Before filling, check the user's mail and list_applications so the role was not already sent. The fill walks the Easy Apply steps in the OpenApply browser (signed in to LinkedIn) and stops at LinkedIn's review page: OpenApply never clicks Submit there. The user clicks Submit application themselves; OpenApply records it when LinkedIn shows the application was sent. One LinkedIn job at a time, a few minutes apart, a handful a day: never batch them.`;

const json = (v: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(v, null, 2) }] });
const fail = (e: unknown) => ({ content: [{ type: "text" as const, text: `Error: ${e instanceof Error ? e.message : String(e)}` }], isError: true });

/** Compact job view for lists, so search results don't flood the context. */
function brief(j: Job, chars = 280) {
  return {
    id: j.id, title: j.title, company: j.company, location: j.location, remote: j.remote,
    salary: j.salaryMin || j.salaryMax ? `${j.salaryCurrency ?? ""} ${j.salaryMin ?? "?"}-${j.salaryMax ?? "?"}`.trim() : undefined,
    posted: j.postedAt?.slice(0, 10), url: j.url,
    snippet: j.description.slice(0, chars) + (j.description.length > chars ? "..." : ""),
  };
}

/** The dashboard's posting-age note, from the one rule in age.ts. */
const ageNote = (j: Job): string | undefined => postingAge(j).note;

const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const names = (rows: Array<{ person: string; company: string }>) =>
  rows.slice(0, 2).map(o => `${o.person} at ${o.company}`).join(", ") + (rows.length > 2 ? ` and ${rows.length - 2} more` : "");

/**
 * What is waiting on the user, in the order and words of the dashboard's Today checklist (ui/app.js viewToday), each
 * with the tool to use. Counts come from the same server data the page reads: /api/pipeline, /api/todos, /api/followups, /api/outreach.
 */
function waitingActions(): string[] {
  const items = pipeline().items;
  const by = (s: string) => items.filter(a => a.status === s);
  const label = (a: { jobId: string; job?: Job }) => a.job ? `${a.job.company}, ${a.job.title}` : a.jobId;
  const due = dueFollowUps({ readOnly: true });
  const closing = new Set(due.filter(f => f.kind === "propose_close").map(f => f.id));
  const drafts = listOutreach({ status: "draft" }).filter(o => !closing.has(o.id) && !o.onHold);
  const followUps = due.filter(f => f.kind === "follow_up");
  // Open questions per pack, the list /api/todos and the Pipeline rows count (pipelineTodos).
  let answers = 0, packs = 0;
  for (const { todos } of pipelineTodos().values()) {
    answers += todos.length;
    if (todos.length) packs++;
  }
  const filled = by("filled"), approved = by("approved"), needsHuman = by("needs_human");
  const out: string[] = [];
  if (drafts.length) out.push(`Send ${plural(drafts.length, "drafted message")}: ${names(drafts)}. They wait in the dashboard's Outreach page, Ready to send (list_outreach status draft): the user sends each one, then mark it with update_outreach status sent.`);
  if (filled.length) out.push(`Review ${plural(filled.length, "filled application")}: ${filled.map(label).join("; ")}. Show the user what was filled and the screenshot (get_job) and ask for an explicit yes; nothing is submitted without it. They approve on the dashboard's Review page (open_dashboard).`);
  if (answers) out.push(`Write ${plural(answers, "answer")}: only the user can. Fill stays locked on ${plural(packs, "pack")} until they're in. Ask the user, then save them with update_application_pack (get_application_pack shows each pack's TODOs).`);
  if (followUps.length) out.push(`Send ${plural(followUps.length, "follow-up")}: ${names(followUps)}. due_follow_ups kind follow_up has a suggestion for each; draft it, the user sends it, then update_outreach followed_up.`);
  if (approved.length) out.push(`Submit ${plural(approved.length, "approved application")}: the user approved ${approved.length === 1 ? "it" : "them"} in the dashboard (${approved.map(label).join("; ")}). Call submit_application.`);
  if (needsHuman.length) out.push(`Finish ${plural(needsHuman.length, "form")} in the browser: ${needsHuman.map(label).join("; ")}. A CAPTCHA, login or a refused submit stopped the run. The user finishes it in the open browser window; then record it with update_application.`);
  return out;
}

/** One pass over the applications: each job's own status (for the `application` field) and the applied rows (for priors). */
function applicationIndex() {
  const apps = db.listApplications();
  const byJob = new Map(apps.map(a => [a.jobId, { status: a.status, submittedAt: a.submittedAt }]));
  return { byJob, rows: apps.filter(a => a.job && isApplied(a)) };
}

/** The engine's refusal when another process (usually the dashboard) has the fill browser open. */
const PROFILE_BUSY = /Another browser window is using the OpenApply profile/;

export interface HandOffDeps { fill?: typeof fillForm; fetch?: typeof fetch; port?: number; pollMs?: number }

/**
 * fill_application: fill in this process; when the dashboard holds the fill browser, ask the dashboard to fill instead.
 * Its fill reads the saved pack, so answers passed here are saved to the pack first (refused if one is not a pack question).
 * The dashboard keeps the form open, so the user approves and submits it there.
 */
export async function fillOrHandOff(jobId: string, answers: Record<string, string> = {}, remember = false, force = false, deps: HandOffDeps = {}) {
  try {
    return await (deps.fill ?? fillForm)(jobId, answers, remember, force);
  } catch (e) {
    if (!(e instanceof Error) || !PROFILE_BUSY.test(e.message)) throw e;
    const base = `http://127.0.0.1:${deps.port ?? (Number(process.env.OPENAPPLY_PORT) || DEFAULT_PORT)}`;
    const path = `/api/jobs/${encodeURIComponent(jobId)}`;
    const f = deps.fetch ?? fetch;
    const req = async (p: string, init: RequestInit = {}) => {
      const r = await f(base + p, { signal: AbortSignal.timeout(30_000), ...init });
      const body = await r.json().catch(() => ({})) as any;
      if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
      return body;
    };
    try { await req(`${path}/run`, { signal: AbortSignal.timeout(3000) }); } catch {
      throw new Error(`${e.message} No OpenApply dashboard answered on ${base}, so the fill could not be handed to it. Ask the user to close that window (or quit the process holding it), then call fill_application again.`);
    }
    const given = Object.keys(answers);
    if (given.length) {
      const pack = loadPack(jobId);
      const off = given.filter(q => !pack || !Object.hasOwn(pack.answers, q));
      if (off.length) throw new Error(`The dashboard holds the browser and fills from the saved pack, and these answers are not questions in the pack: ${off.join(", ")}. Save them with update_application_pack under the pack's question text, or ask the user to close the dashboard's browser window and fill again.`);
      await updatePack(jobId, { answers });
      if (remember) saveProfile({ savedAnswers: answers });
    }
    await req(`${path}/fill`, { method: "POST", headers: { "content-type": "application/json", "X-OpenApply": "1" }, body: JSON.stringify(force ? { force: true } : {}) });
    for (let i = 0; i < 600; i++) {
      await new Promise(r => setTimeout(r, deps.pollMs ?? 1000));
      const j = await req(path);
      const run = j.run;
      if (run && (run.state === "queued" || run.state === "running")) continue;
      if (!run || run.state !== "done") throw new Error(`The dashboard's fill did not finish: ${run?.error ?? "no run"}`);
      const warnings: string[] = run.result?.warnings ?? [];
      return {
        jobId, filled: j.fill?.filled ?? [], blanks: j.fill?.blanks ?? run.result?.missing ?? [], failed: j.fill?.failed ?? [],
        warnings, screenshot: run.result?.screenshot, captchaDetected: warnings.some(w => /CAPTCHA/.test(w)),
        heldBy: "dashboard" as const,
        next: "The dashboard filled this form and keeps it open in its browser window. Show the user what was filled and the screenshot; the user approves and submits it on the dashboard's Review page. submit_application cannot submit a form another process holds.",
      };
    }
    throw new Error("The dashboard's fill is still running after 10 minutes. Check it on the dashboard's Review page.");
  }
}

/**
 * One outreach row as the outreach tools list it by default: who, where, the message and the suggestion, with notes
 * (which keep rewrite history) cut to their first 200 characters, so a list of 50 rows does not flood the context.
 */
function outreachRow(o: OutreachRow & { kind?: string; daysSinceTouch?: number; suggestion?: string; waitingOn?: string; dueAt?: string }) {
  const notes = o.notes && o.notes.length > 200 ? { notes: o.notes.slice(0, 200), notesTruncated: true } : { notes: o.notes };
  return { id: o.id, company: o.company, person: o.person, role: o.role, channel: o.channel, status: o.status, jobId: o.jobId, followUps: o.followUps,
    kind: o.kind, daysSinceTouch: o.daysSinceTouch, waitingOn: o.waitingOn, suggestion: o.suggestion, message: o.message,
    next: o.next, nudge: o.nudge, nudgesSent: o.nudgesSent?.length || undefined, notAccepted: o.notAccepted, backups: o.backups, ...notes };
}

/** What a pack write returns: enough to act on (warnings, TODOs, files) without echoing the resume back. */
function packSummary(p: ApplicationPack) {
  return {
    jobId: p.jobId, status: db.getApplication(p.jobId)?.status, warnings: p.warnings, todos: packOpenTodos(p.jobId, p),
    notOnForm: p.warnings.flatMap(w => w.match(/^Not on the form: (.*) \(this answer will not be used\)$/)?.[1] ?? []),
    resumePdf: p.resumePdf, coverLetterPdf: p.coverLetterPdf, answers: Object.keys(p.answers).length,
  };
}

type Handler<T> = (args: T) => Promise<unknown> | unknown;
type JobArgs = { job_id?: string; jobId?: string };
/** A tool's handler. A job id sent as jobId (the spelling results use) is read as job_id. */
function wrap<T>(fn: Handler<T>) {
  return async (args: T) => {
    try {
      const a = args as JobArgs | undefined;
      return json(await fn(a?.job_id === undefined && a?.jobId !== undefined ? { ...args, job_id: a.jobId } : args));
    } catch (e) { return fail(e); }
  };
}
/** wrap for a tool that needs a job id: refuses a call with neither job_id nor jobId. */
function wrapJob<T extends JobArgs>(fn: Handler<T & { job_id: string }>) {
  return wrap<T>((a) => {
    if (!a.job_id) throw new Error("job_id is required: the job's id from search_jobs or list_matches (jobId works too).");
    return fn(a as T & { job_id: string });
  });
}

const JOB_ID = "Job id from search_jobs / list_matches, e.g. greenhouse:stripe:12345";
/** Every tool that takes a job id spreads one of these: job_id is the documented name, jobId is accepted too. */
const JOB = { job_id: z.string().optional().describe(`${JOB_ID}. Required (jobId is accepted too)`), jobId: z.string().optional().describe("Same as job_id") };
const OPTIONAL_JOB = { job_id: z.string().optional().describe(JOB_ID), jobId: z.string().optional().describe("Same as job_id") };
const RO = { readOnlyHint: true, openWorldHint: false };
/** The statuses an agent may set (approved only comes from the user); list_applications filters on the same set. */
const appStatus = z.enum(["saved", "drafted", "filled", "submitted", "needs_human", "interview", "offer", "rejected", "withdrawn", "ghosted"]);

export function registerTools(server: McpServer): void {
  // ---- setup ----
  server.registerTool("get_started", {
    title: "Get started",
    description: "Check setup (profile, resume, job index) and get the recommended next steps. Call this first. next lists what already waits on the user first (drafted messages to send, filled applications needing their yes, answers to write, follow-ups due, forms stuck on a CAPTCHA or login), each with the tool to use, then setup gaps and finding roles.",
    annotations: { openWorldHint: false }, // not read-only: it records that an agent connected (markAgentSeen)
  }, wrap(() => {
    markAgentSeen();
    const { profile, index, next: setupNext } = setupStatus();
    // What already waits on the user comes before any search for more roles.
    return { profile, index, next: [...waitingActions(), ...setupNext] };
  }));

  server.registerTool("import_resume", {
    title: "Import resume",
    description: "Import the user's master resume from a local file (.pdf, .docx, .tex, .md, .txt, or JSON Resume). Returns the parsed structure; review it and correct it with save_resume.",
    inputSchema: { path: z.string().describe("Absolute path to the resume file") },
  }, wrap(async ({ path }) => ({ resume: await importResume(path), note: "Check names, dates and bullets; fix with save_resume." })));

  server.registerTool("get_resume", {
    title: "Get master resume", description: "Return the user's structured master resume.", annotations: RO,
  }, wrap(() => loadResume() ?? { error: "No resume yet. Call import_resume." }));

  server.registerTool("save_resume", {
    title: "Save master resume",
    description: "Replace the master resume with a corrected structured version (the truth guard checks tailored resumes against this, so only include real facts the user confirmed).",
    inputSchema: { resume: z.any().describe("Resume object: {name, headline?, contact, summary?, experience[], projects?, education[], skills?, extras?}") },
  }, wrap(({ resume }) => { saveResume(resume); return { saved: true }; }));

  server.registerTool("get_profile", {
    title: "Get profile", description: "Return the profile: contact info, links, work authorization, targets, saved answers.", annotations: RO,
  }, wrap(() => ({ profile: loadProfile() ?? null, status: profileStatus() })));

  server.registerTool("update_profile", {
    title: "Update profile",
    description: "Merge fields into the profile and return {updated: the keys that changed, missing: what setup still needs}. Nested objects (targets, eeo, savedAnswers, address) are merged, not replaced. Routine screening questions answer from address {street, city, state, zip}, nonCompete (boolean) and relativesAtEmployers (boolean). targets drives matching: {titles, keywords, locations, regions (region keys: europe, north-america, latin-america, asean, asia, middle-east, africa, oceania — each expands to its countries as target places), remoteOk, excludeCompanies, excludeKeywords, minSalary, seniority, allowCompanies (companies whose other roles still show after a withdrawal)}. education is a list of {school, degree, discipline, startYear, endYear} that fills forms with an Education block (the first entry; replaced, not merged). personalTies is a list of words that mark a personal way in for outreach (a school nickname, a team), on top of the schools in education; a rewrite must keep them. avoidNamesInProse is a list of {name, sayInstead}: past employers the user keeps out of cover letters, form answers and outreach, with the phrase to use instead (the resume still names them); the briefs pass it on and save_application_pack warns when a letter or answer names one. EEO answers default to declining; only set them if the user explicitly asks.",
    inputSchema: { patch: z.record(z.string(), z.any()).describe("Partial profile") },
  }, wrap(({ patch }) => {
    const before = loadProfile() as Record<string, unknown> | undefined;
    const after = saveProfile(patch) as unknown as Record<string, unknown>;
    const updated = Object.keys(patch).filter(k => JSON.stringify(before?.[k]) !== JSON.stringify(after[k]));
    return { updated, missing: profileStatus().missing };
  }));

  // ---- jobs ----
  server.registerTool("sync_jobs", {
    title: "Sync job index",
    description: "Refresh the local index from every known company board (Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Recruitee, Workday) plus free remote-job feeds and HN Who's Hiring. Takes one to a few minutes.",
    inputSchema: { feeds: z.boolean().optional().describe("Include aggregated feeds (default true)") },
    annotations: { openWorldHint: true },
  }, wrap(async ({ feeds }) => {
    if (autoSyncRunning()) return { started: false, running: true, note: "The dashboard's daily auto-sync is running now; roles land in the index as each board finishes." };
    if (process.env.OPENAPPLY_INDEX_URL) {
      const { importSnapshot } = await import("./snapshot.js");
      const s = await importSnapshot(process.env.OPENAPPLY_INDEX_URL);
      return { source: "shared index", ...s, stats: db.jobStats() };
    }
    const r = await sync({ feeds: feeds ?? true });
    return { ...r, notFound: r.notFound.length, stats: db.jobStats() };
  }));

  server.registerTool("search_jobs", {
    title: "Search jobs",
    description: "Full-text search over the local index of open roles, with filters. A role with an application carries application: {status, submittedAt}.",
    inputSchema: {
      query: z.string().optional().describe("Words to match in title, company, location, description"),
      company: z.string().optional(), location: z.string().optional(),
      remote: z.boolean().optional(), postedWithinDays: z.number().optional(),
      minSalary: z.number().optional(), limit: z.number().optional().describe("Default 20, max 200"),
      offset: z.number().optional(),
    },
    annotations: RO,
  }, wrap((f) => {
    // Trailing place words ("... new york") become the location filter, as in the dashboard search.
    const { filters, interpreted } = readPlace(f);
    const r = db.searchJobs({ ...filters, locationNames: placeNames(filters.location) });
    const { byJob, rows } = applicationIndex();
    return { total: r.total, ...(interpreted ? { interpreted } : {}), jobs: r.jobs.map(j => ({ ...brief(j), ...priorFields(j, rows), ...(byJob.has(j.id) ? { application: byJob.get(j.id) } : {}) })) };
  }));

  server.registerTool("get_job", {
    title: "Get job", description: "Full posting text plus this job's application status, pack and history.",
    inputSchema: { ...JOB }, annotations: RO,
  }, wrapJob(async ({ job_id }) => {
    const job = await getJobFull(job_id);
    if (!job) throw new Error(`No job ${job_id}`);
    const app = db.getApplication(job_id);
    // The confirmation code is only handed out by fill_application, next to the preview the user must see.
    const application = app ? { ...app, confirmationCode: undefined } : undefined;
    return { job, application, pack: reviewPack(job_id), events: db.listEvents(job_id, 20), ...priorFields(job) };
  }));

  server.registerTool("list_matches", {
    title: "List matches",
    description: "Open roles ranked against the user's profile targets and resume, with the reasons for each score. " +
      "Roles the user already acted on (their own application is submitted, interview, offer, rejected, withdrawn or ghosted) are left out, and so are the other roles at a company the user withdrew from (unless targets.allowCompanies lists it); pass include_applied to see them. " +
      "A role with an application carries application: {status, submittedAt}. " +
      "A role posted on several boards is listed once, from the company's own board when it has one; alsoOn says how many other boards carry it. " +
      "age says when a posting may be gone (posted over 60 days ago, or no longer on its board); say so to the user before tailoring for it. " +
      "When the list is empty because setup is not done (no resume, no target roles, empty index), a second text block says what is missing and which tool to call.",
    inputSchema: {
      limit: z.number().optional().describe("Default 15"), postedWithinDays: z.number().optional(),
      minScore: z.number().optional(), query: z.string().optional().describe("Optional extra filter words"),
      include_applied: z.boolean().optional().describe("Also list roles already applied to, withdrawn or closed out"),
    },
    annotations: RO,
  }, async (o) => {
    const r = await wrap((o: { limit?: number; postedWithinDays?: number; minScore?: number; query?: string; include_applied?: boolean }) => {
      const { byJob, rows } = applicationIndex();
      return listMatches({ limit: o.limit ?? 15, postedWithinDays: o.postedWithinDays, minScore: o.minScore, query: o.query,
        showActed: o.include_applied ? undefined : [] })
        .map(m => ({ score: m.score, reasons: m.reasons, ...brief(m.job, 160), ...(m.alsoOn ? { alsoOn: m.alsoOn } : {}),
          ...(ageNote(m.job) ? { age: ageNote(m.job) } : {}), ...priorFields(m.job, rows),
          ...(byJob.has(m.job.id) ? { application: byJob.get(m.job.id) } : {}) }));
    })(o);
    // The rows stay the first block, so callers that parse it are unchanged; a first-run reason rides in a second one.
    const note = !("isError" in r) && r.content[0].text === "[]" ? emptyMatchesNote() : undefined;
    return note ? { content: [...r.content, { type: "text" as const, text: note }] } : r;
  });

  server.registerTool("index_stats", {
    title: "Index stats", description: "Size and freshness of the local job index.", annotations: RO,
  }, wrap(() => db.jobStats()));

  server.registerTool("discover_company", {
    title: "Discover company board",
    description: "Find a company's job board on any supported ATS by name, add it to the index, and sync it now. For a Workday employer pass its career-site URL (https://<tenant>.wd<N>.myworkdayjobs.com/<site>) instead of the name.",
    inputSchema: { name: z.string() }, annotations: { openWorldHint: true },
  }, wrap(async ({ name }) => {
    const hits = await discoverCompany(name);
    const live = hits.filter(h => h.jobCount > 0);
    if (live.length) {
      addUserBoards(live);
      const r = await sync({ boards: live, feeds: false });
      return { found: hits, synced: { newJobs: r.newJobs, jobsSeen: r.jobsSeen } };
    }
    return { found: hits, note: hits.length ? "Board exists but has no open roles." : "No board found on supported ATSes." };
  }));

  // ---- tailoring ----
  server.registerTool("get_tailoring_brief", {
    title: "Get tailoring brief",
    description: "Everything needed to write a tailored application for one job: the posting, the master resume, the profile, and the rules. Write the tailored resume (same JSON shape as the master), a cover letter, and answers, then call save_application_pack. formQuestions are the form's real questions (read from the employer's ATS): answer the ones with needsAnswer, keyed by the exact question text; questionsHint is only a generic fallback when the form could not be read.",
    inputSchema: { ...JOB }, annotations: RO,
  }, wrapJob(({ job_id }) => tailoringBrief(job_id)));

  server.registerTool("save_application_pack", {
    title: "Save application pack",
    description: "Store the tailored resume, cover letter and answers for a job. Runs the truth guard against the master resume and renders resume.pdf and cover-letter.pdf (or uses resume_pdf, the user's own finished resume, as is). Required form questions left unanswered are added as \"TODO (you)\" answers, and answers that match no form question are flagged \"Not on the form\". Fix any warnings and save again before applying. Returns {jobId, status, warnings, todos, notOnForm, resumePdf, coverLetterPdf, answers: count}; get_application_pack has the whole pack.",
    inputSchema: {
      ...JOB,
      resume: z.any().optional().describe("Tailored Resume object, same shape as the master. Optional with resume_pdf: the master resume is used"),
      cover_letter: z.string().optional().describe("Plain text, paragraphs separated by blank lines"),
      answers: z.record(z.string(), z.string()).optional().describe("Application question -> answer"),
      resume_pdf: z.string().optional().describe("Absolute path to the user's own finished resume PDF. Uploaded as is (keeps its filename) instead of rendering resume.pdf"),
    },
  }, wrapJob(async ({ job_id, resume, cover_letter, answers, resume_pdf }) => {
    if (!resume && !resume_pdf) throw new Error("Send resume or resume_pdf.");
    const r = resume ?? loadResume();
    if (!r) throw new Error("No master resume yet. Import one first.");
    return packSummary(await savePack(job_id, { resume: r, coverLetter: cover_letter, answers, resumePdf: resume_pdf }));
  }));

  server.registerTool("update_application_pack", {
    title: "Update application pack",
    description: "Edit a saved pack without resending the resume: change answers to the pack's own questions (exact question text), the cover letter, or keep drafted answers as they are (reviewed). " +
      "The fact and voice checks run again, and a filled form is voided so it must be filled again. Returns the same summary as save_application_pack.",
    inputSchema: {
      ...JOB,
      answers: z.record(z.string(), z.string()).optional().describe("Pack question -> new answer"),
      cover_letter: z.string().optional().describe("New cover letter text, paragraphs separated by blank lines"),
      reviewed: z.array(z.string()).optional().describe("Drafted answers the user read and keeps as they are"),
    },
  }, wrapJob(async ({ job_id, answers, cover_letter, reviewed }) => {
    if (answers === undefined && cover_letter === undefined && reviewed === undefined) throw new Error("Send answers, cover_letter and/or reviewed.");
    const run = getRun(job_id);
    if (run && (run.state === "queued" || run.state === "running")) throw new Error(`Busy: a ${run.kind} run is ${run.state} for this job`);
    return packSummary(await updatePack(job_id, { answers, coverLetter: cover_letter, reviewed }));
  }));

  server.registerTool("draft_why_us", {
    title: "Draft a why-us answer",
    description: "Draft answers to \"Why do you want to work at X?\" / \"What interests you in X?\" for a job's pack. " +
      "With job_id only: returns the pack's why-us questions (state todo, drafted or written), companyFacts (the posting, why-now signals), " +
      "evidence (the user's real resume bullets, projects and proof points, with ids), the avoid list (claims the user's records do not back), examples of answers they already sent, and the rules. " +
      "With question and answer: checks and saves that answer as a DRAFT for the user's review (the dashboard shows it as \"Drafted, review\"; fill stays locked until they edit or keep it) and returns the warnings for it. " +
      "Set no_link when nothing honestly ties the company to the user's work: a short stub is saved that the user must rewrite. Never invent a reason; never submit anything.",
    inputSchema: {
      ...JOB,
      question: z.string().optional().describe("Exact question text as it appears in the pack"),
      answer: z.string().optional().describe("The drafted paragraph (60 to 110 words). Optional with no_link"),
      no_link: z.boolean().optional().describe("No honest link between the company and the user's work: save a stub for the user to rewrite"),
      link: z.string().optional().describe("One line: the company fact and the evidence id the draft ties together"),
      replace: z.boolean().optional().describe("Overwrite an answer the user wrote themselves. Only when the user says so"),
    },
  }, wrapJob(async ({ job_id, question, answer, no_link, link, replace }) => {
    const w = await import("./whyus.js");
    if (question === undefined) return w.whyUsBrief(job_id);
    return w.saveWhyUs(job_id, { question, answer, noLink: no_link, link, replace });
  }));

  server.registerTool("get_application_pack", {
    title: "Get application pack", description: "The saved tailored pack for a job, with PDF paths, warnings and todos (the questions still open before fill).",
    inputSchema: { ...JOB }, annotations: RO,
  }, wrapJob(({ job_id }) => {
    const pack = reviewPack(job_id);
    return pack ? { ...pack, todos: packOpenTodos(job_id, pack) } : { error: "No pack yet. Use get_tailoring_brief then save_application_pack." };
  }));

  // ---- applying ----
  server.registerTool("inspect_application", {
    title: "Inspect application form",
    description: "Open the employer's application form in the browser and list every field, what OpenApply would fill from the profile and pack, and which required questions still need answers.",
    inputSchema: { ...JOB }, annotations: { readOnlyHint: true, openWorldHint: true },
  }, wrapJob(({ job_id }) => inspectForm(job_id)));

  server.registerTool("fill_application", {
    title: "Fill application form",
    description: "Fill the employer's form in a visible browser window (does NOT submit). On LinkedIn Easy Apply it walks the steps up to LinkedIn's review page, paced like a person, and returns userSubmits: true and a note: the user clicks Submit application themselves (OpenApply never does on LinkedIn), and it refuses a fill that comes too soon after another LinkedIn job or past the daily LinkedIn limit. Uploads the tailored resume and cover letter. Refuses when the same company and a similar title were already applied to under another job id (pass force only if the user says to apply again), and refuses while any answer, or a required form question with no answer, is still TODO or blank. Returns what was filled, what was skipped, a screenshot path, and a one-time confirmation code. Show the user the result and get an explicit yes before submit_application. " +
      "When the running dashboard holds the fill browser, the dashboard fills it instead (answers passed here are saved to the pack first) and the result carries heldBy: \"dashboard\" and no code: the user approves and submits it on the dashboard's Review page.",
    inputSchema: {
      ...JOB,
      answers: z.record(z.string(), z.string()).optional().describe("Answers for questions, keyed by the field label from inspect_application"),
      remember: z.boolean().optional().describe("Save these answers to the profile for future forms"),
      force: z.boolean().optional().describe("Apply even though this role (same company, similar title) was already applied to. Only when the user says so"),
    },
    annotations: { openWorldHint: true },
  }, wrapJob(({ job_id, answers, remember, force }) => fillOrHandOff(job_id, answers, remember, force)));

  server.registerTool("submit_application", {
    title: "Submit application",
    description: "Submit the filled form. On LinkedIn it never clicks Submit: it records the submission once the user has clicked Submit application and LinkedIn shows the application was sent, and otherwise returns needs_human. Elsewhere it requires the confirmation code from fill_application, which you may only pass after the user explicitly approved this exact application (or the user approved it in the dashboard). Stops with needs_human on a CAPTCHA or login wall; the user then finishes in the open browser. Returns verification_failed when the employer's form refused the submission (Lever: 'There was an error verifying your application', resume dropped): nothing went in, and the user finishes in their own normal browser at applyUrl, attaching resume. On Lever only the /thanks page or 'Application submitted!' counts as submitted.",
    inputSchema: {
      ...JOB,
      confirmation_code: z.string().optional().describe("Code from fill_application, only after the user said yes"),
    },
    annotations: { destructiveHint: true, openWorldHint: true },
  }, wrapJob(({ job_id, confirmation_code }) => submitForm(job_id, confirmation_code)));

  server.registerTool("add_linkedin_job", {
    title: "Add LinkedIn job",
    description: "Add a LinkedIn posting (one with Easy Apply) so it can get a pack and an Easy Apply fill. LinkedIn is not synced: read the company, title, location and posting text off the job page and pass them. Returns the job (id other:linkedin:<id>) and any earlier application to the same company and a similar title: if there is one, stop and ask the user. Adding the same URL again refreshes it.",
    inputSchema: {
      url: z.string().describe("The job's LinkedIn URL, e.g. https://www.linkedin.com/jobs/view/4499443288/ (a search URL with currentJobId works too)"),
      company: z.string(), title: z.string(),
      location: z.string().optional(),
      description: z.string().optional().describe("The posting text as shown on LinkedIn"),
    },
  }, wrap(input => addLinkedInJob(input)));

  server.registerTool("close_browser", {
    title: "Close browser", description: "Close the application browser window.",
  }, wrap(async () => { await closeBrowser(); return { closed: true }; }));

  // ---- tracking ----
  server.registerTool("save_job", {
    title: "Save job", description: "Bookmark a job in the pipeline.",
    inputSchema: { ...JOB, notes: z.string().optional() },
  }, wrapJob(({ job_id, notes }) => {
    const application = saveJob(job_id, notes);
    return { ...application, ...priorFields(db.getJob(job_id)!) };
  }));

  server.registerTool("update_application", {
    title: "Update application",
    description: "Move an application to a new status (saved, drafted, filled, submitted, needs_human, interview, offer, rejected, withdrawn, ghosted) with an optional note. Use 'submitted' when the user finished an application themselves. On a Lever job, say in the note that the user saw the /thanks page or 'Application submitted!'; without that a note records that no confirmation was seen. Approval to submit is not a status you can set: it comes from the confirmation code the user agreed to, or from the user approving in the dashboard.",
    inputSchema: {
      ...JOB,
      status: appStatus,
      note: z.string().optional(),
    },
  }, wrapJob(({ job_id, status, note }) => updateStatus(job_id, status, note)));

  server.registerTool("list_applications", {
    title: "List applications",
    description: "Applications in the pipeline, newest update first, optionally filtered by status. Returns {total, items}; notes holds only the latest note line (get_job has the rest).",
    inputSchema: { status: appStatus.optional(), limit: z.number().optional().describe("Default 50") }, annotations: RO,
  }, wrap(({ status, limit }) => {
    const apps = db.listApplications(status);
    return {
      total: apps.length,
      items: apps.slice(0, limit ?? 50).map(a => ({
        jobId: a.jobId, status: a.status, updatedAt: a.updatedAt, submittedAt: a.submittedAt, notes: a.notes?.split("\n").pop(), source: a.source,
        title: a.job?.title, company: a.job?.company, url: a.job?.url,
      })),
    };
  }));

  server.registerTool("export_history", {
    title: "Export application history",
    description: "Export dated application history locally as JSON. The history format can be re-imported; tracker uses snake_case fields and a stable external ID. No notes, resumes, approval codes, or network calls. Only call when the user requests export; review before sharing.",
    inputSchema: { format: z.enum(HISTORY_EXPORT_FORMATS).optional() },
    annotations: RO,
  }, wrap(({ format }) => exportHistory(format)));

  server.registerTool("import_history", {
    title: "Import application history",
    description: "Record applications made before OpenApply (from the old tracker, email, another tool). Each record attaches to the matching job (same url, or same company and title) or gets a closed placeholder job that never shows in search or matches; the application takes the status and date given and an 'Imported from history' event. Safe to run again: returns {created, attached, unchanged}. Imported rows show source: \"history\" and feed the duplicate warnings (priorApplications).",
    inputSchema: {
      records: z.array(z.object({
        company: z.string(), title: z.string(),
        appliedAt: z.string().describe("Date applied, e.g. 2026-08-28"),
        status: z.enum(HISTORY_STATUSES as [string, ...string[]]),
        url: z.string().optional().describe("The posting URL, when known: matches an indexed job exactly"),
      })),
    },
  }, wrap(({ records }) => importHistory(records as any)));

  server.registerTool("log_applied_offsite", {
    title: "Log application sent elsewhere",
    description: "Record an application the user already sent outside OpenApply (LinkedIn Easy Apply, a company site). Goes through import_history, so it attaches to the matching job (the posting at that url, else the same company and title, since a LinkedIn url is not the board posting) or a closed placeholder, and never changes an application that already went in. Only for applications the user actually sent.",
    inputSchema: {
      company: z.string(), title: z.string(),
      url: z.string().optional().describe("The posting URL, when known"),
      date: z.string().describe("Date applied, YYYY-MM-DD with the year, e.g. 2026-11-02"),
    },
  }, wrap(({ company, title, url, date }) => logAppliedOffsite({ company, title, url, date })));

  server.registerTool("apply_outcomes", {
    title: "Apply outcomes from mail",
    description: "Call after reading mail; never invent outcomes. Records what employers said: kind rejected, interview or ack (application received). Silence is not an outcome: pipeline_summary's ageOut proposes those. Each item matches one application by company (and title when given); several matches come back as ambiguous and nothing changes. Status only moves forward, never touches saved, drafted, filled or approved applications, and never changes an offer, rejected or withdrawn one. A rejection or ack dated before the application went in is skipped. An interview adds a dated event. A rejection returns proposals to close open outreach at that company (close them with update_outreach only if the user agrees). Each source_id applies once per application (one mail that names two roles can be sent as two items with the same source_id), so re-running the same mail is safe. Returns {applied, skipped, ambiguous, proposals}.",
    inputSchema: {
      items: z.array(z.object({
        company: z.string(),
        title: z.string().optional().describe("The role the mail names, when it names one"),
        kind: z.enum(OUTCOME_KINDS as [string, ...string[]]),
        date: z.string().describe("When the mail arrived, or the interview time, starting YYYY-MM-DD, e.g. 2026-11-06T10:00"),
        source_id: z.string().describe("The mail's message id: the same id never applies twice to one application"),
        snippet: z.string().optional().describe("The line from the mail that shows the outcome"),
        date_source: z.string().optional().describe("Interview only: invite or invite-wall-time when date is the invitation's start, mail when it is the day the mail came"),
        mail_date: z.string().optional().describe("Interview only: the day the mail came, when date is the invitation's start"),
      })),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, wrap(({ items }) => applyOutcomes(items as any)));

  server.registerTool("apply_connections", {
    title: "Apply LinkedIn connections",
    description: "Call after reading the user's own LinkedIn connections page (linkedin.com/mynetwork/invite-connect/connections/, newest first) in their signed-in browser; never invent a connection. " +
      "Each sent LinkedIn request whose person is in the list moves to accepted (they accepted, no reply yet), with a dated note; its nudges then read as a message to a connection. " +
      "Forward only and safe to re-run: accepted, replied, meeting, closed and draft rows are never changed. A name that fits sent requests at two companies comes back in ambiguous and nothing changes. " +
      "Pass the top of the list (the newest 20 to 40 is plenty). dry_run reports without writing. Returns {accepted, already, unmatched, ambiguous}.",
    inputSchema: {
      connections: z.array(z.object({
        name: z.string().describe("As the page shows it"),
        connected_on: z.string().optional().describe("The page's 'Connected on' date, e.g. December 11, 2026"),
        headline: z.string().optional(),
      })),
      dry_run: z.boolean().optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, wrap(({ connections, dry_run }) => applyConnections(connections.map(c => ({ name: c.name, connectedOn: c.connected_on, headline: c.headline })), { dryRun: dry_run })));

  server.registerTool("pipeline_summary", {
    title: "Pipeline summary",
    description: "counts: current applications, made through OpenApply or logged with log_applied_offsite, by status. history: applications imported from before OpenApply (import_history), by status, kept apart as the dashboard's Pipeline page does, so an old offer or rejection is not read as a current one. " +
      "Also the 10 most recent events, and ageOut: up to 10 submitted current applications (never history) with no answer for 45+ days (oldest first, ageOutTotal says how many there are), proposed as ghosted (move them with update_application only if the user agrees).",
    annotations: RO,
  }, wrap(() => {
    const p = pipeline();
    const ageOut = ageOutProposals();
    // The dashboard's split (ui/app.js isPast): an application with source "history" was imported, not made here.
    const history = Object.fromEntries(Object.keys(p.counts).map(s => [s, 0])) as typeof p.counts;
    const counts = { ...history };
    for (const a of p.items) (a.source === "history" ? history : counts)[a.status]++;
    return { counts, history, recent: p.recent.slice(0, 10), ageOut: ageOut.slice(0, 10), ageOutTotal: ageOut.length };
  }));

  server.registerTool("log_event", {
    title: "Log event",
    description: "Record something that happened on an application: recruiter_reply, interview_scheduled, assessment, follow_up_sent, referral, etc.",
    inputSchema: { ...JOB, kind: z.string(), detail: z.string().optional() },
  }, wrapJob(({ job_id, kind, detail }) => {
    if (!db.getJob(job_id)) throw new Error(`Unknown job ${job_id}`);
    db.addEvent(job_id, kind, detail);
    return { logged: true };
  }));

  server.registerTool("open_dashboard", {
    title: "Open dashboard",
    description: "Start the local review dashboard (matches, packs, approvals, pipeline) and return its URL for the user.",
  }, wrap(async () => {
    const { startServer } = await import("./server/http.js");
    try {
      const s = await startServer(Number(process.env.OPENAPPLY_PORT) || 4646);
      return { url: s.url };
    } catch (e: any) {
      if (e?.code === "EADDRINUSE") return { url: `http://127.0.0.1:${Number(process.env.OPENAPPLY_PORT) || 4646}`, note: "Already running." };
      throw e;
    }
  }));

  // ---- research + outreach (recruiters: warm outbound and real understanding beat volume) ----
  server.registerTool("company_brief", {
    title: "Company brief",
    description: "Research scaffold for one job: hiring signals from the index (open roles, growth by team), why-now inferences from the posting, a checklist to research with your web tools, proof-of-work project ideas, and sharp questions to ask. Use before tailoring and before outreach.",
    inputSchema: { ...JOB }, annotations: RO,
  }, wrapJob(async ({ job_id }) => {
    const b = await companyBrief(job_id);
    return { ...b, job: b.job ? brief(b.job, 600) : undefined };
  }));

  server.registerTool("hiring_signals", {
    title: "Hiring signals", description: "How a company is hiring right now, from the local index: open and new roles, departments, locations, seniority mix.",
    inputSchema: { company: z.string() }, annotations: RO,
  }, wrap(({ company }) => hiringSignals(company)));

  server.registerTool("get_outreach_brief", {
    title: "Get outreach brief",
    description: "Who to contact at a company (recruiter, hiring manager, team member, founder), which channel, and the rules for a short message in the user's own voice. OpenApply never invents people or contact details: get names and addresses from the user or your own research. Draft, show the user, and let them send it.",
    inputSchema: { company: z.string(), ...OPTIONAL_JOB }, annotations: RO,
  }, wrap(({ company, job_id }) => outreachBrief(company, job_id)));

  server.registerTool("log_outreach", {
    title: "Log outreach",
    description: "Record a message the user sent (email, LinkedIn, X, text) so follow-ups can be tracked. For an introduction, a referral or someone met in person, use log_warm_intro instead: only those count as warm on the scoreboard.",
    inputSchema: {
      company: z.string(), person: z.string(), channel: z.string(),
      ...OPTIONAL_JOB, role: z.string().optional(), contact: z.string().optional(),
      message: z.string().optional(), notes: z.string().optional(),
    },
  }, wrap((a) => logOutreach({ company: a.company, person: a.person, channel: a.channel, jobId: a.job_id, role: a.role, contact: a.contact, message: a.message, notes: a.notes })));

  server.registerTool("log_warm_intro", {
    title: "Log a warm intro",
    description: "Record a warm touch, past or new: an introduction or referral someone made for the user, or a person they met at an event or in person. " +
      "Only these count as warm on the scoreboard and in the digest (a cold LinkedIn note or email to a stranger never does). " +
      "For a past one, pass its real date and what came of it, so it lands in the right week and starts no nudges. " +
      "Only log what the user told you happened: never guess an intro or its outcome.",
    inputSchema: {
      company: z.string(), person: z.string().describe("The person at the company; if nobody there is known, the person who made the intro"),
      via: z.string().optional().describe("Who made the introduction or referral"),
      kind: z.enum(WARM_KINDS).optional().describe("intro (default), referral, or event (met in person)"),
      date: z.string().optional().describe("When it happened, YYYY-MM-DD. Defaults to today"),
      outcome: z.enum(["waiting", "replied", "conversation", "no_reply"]).optional().describe("waiting (default), replied, conversation (a call, screen or interview came of it), or no_reply"),
      ...OPTIONAL_JOB, role: z.string().optional(), contact: z.string().optional(), notes: z.string().optional(),
    },
  }, wrap((a) => logWarm({ company: a.company, person: a.person, via: a.via, kind: a.kind, date: a.date, outcome: a.outcome, jobId: a.job_id, role: a.role, contact: a.contact, notes: a.notes })));

  server.registerTool("draft_outreach", {
    title: "Draft outreach",
    description: "Save a message for the user to send themselves. It shows in the dashboard under Outreach, Ready to send, with copy and 'I sent it' buttons; marking it sent starts follow-up tracking. warnings flag voice notes and any name from avoidNamesInProse, with the phrase to say instead; the draft is saved either way, so rewrite it with update_outreach before the user sends it.",
    inputSchema: {
      company: z.string(), person: z.string(), channel: z.string(), message: z.string(),
      ...OPTIONAL_JOB, role: z.string().optional(), contact: z.string().optional(), notes: z.string().optional(),
    },
  }, wrap((a) => draftOutreach({ company: a.company, person: a.person, channel: a.channel, message: a.message, jobId: a.job_id, role: a.role, contact: a.contact, notes: a.notes })));

  server.registerTool("update_outreach", {
    title: "Update outreach",
    description: "Mark an outreach touch as sent (a draft the user just sent), accepted (a LinkedIn connection request they accepted without replying; sent rows only, and it stays in the nudge sequence), replied, meeting, closed, or record that a follow-up was sent. " +
      "message rewrites the text of an unsent draft (status draft only; same rules as draft_outreach). The voice check runs again: rewrite anything in warnings flagged \"Voice:\" before the user sends it. " +
      "A sent message is the record of what went out and is refused; log a follow-up instead. " +
      "contact saves or corrects where to reach the person (e.g. their LinkedIn profile URL) at any status; only save a profile you verified is this person at this company. " +
      "nudge saves the drafted next nudge on a sent or accepted row (empty string clears it); it waits in the dashboard for the user to send it themselves. followed_up then moves the drafted nudge to nudgesSent. Never mark followed_up unless the user says they sent it. " +
      "notes REPLACES the notes: include the old text you want kept. " +
      "feedback records the user's own verdict on the message (good: write more like this; not_quite: with feedback_reason when they said why; clear takes it back). Later drafts get these as examples. Only pass it when the user said so themselves, never from your own reading of the message.",
    inputSchema: {
      id: z.number(), status: z.enum(["sent", "accepted", "replied", "meeting", "no_reply", "closed"]).optional(),
      followed_up: z.boolean().optional(), notes: z.string().optional(), message: z.string().optional(),
      contact: z.string().optional().describe("Profile URL, email or handle; empty string clears it"),
      nudge: z.string().optional().describe("The drafted next nudge for a sent or accepted row, for the user to send; empty string clears it"),
      feedback: z.enum(["good", "not_quite", "clear"]).optional().describe("The user's verdict on this message, in their words"),
      feedback_reason: z.string().optional().describe("Why it is not quite right, when the user said"),
    },
  }, wrap(({ id, status, followed_up, notes, message, contact, nudge, feedback, feedback_reason }) => {
    const out = updateOutreach(id, { status, followedUp: followed_up, notes, message, contact, nudge });
    return feedback ? { ...out, feedback: rateOutreach(id, feedback === "clear" ? null : feedback, feedback_reason).feedback } : out;
  }));

  server.registerTool("grade_outreach", {
    title: "Grade outreach with the voice panel",
    description: "Run the voice panel on one outreach message: five judges (the person it is to, whether it is the right person to contact, an AI-slop allergist, the user's own voice, and fit to this person and role) each score it 1-10 with one line on why and up to two fixes; rules a script checks (length, never-list, a call ask, a sign-off on a DM, naming the tool, a founder or exec contact) cap the score. A grade that says \"Wrong person?\" needs a different contact, not a rewrite: tell the user and suggest the backup the judge names. " +
      "target message grades an unsent draft; target nudge grades a sent row's drafted nudge. The grade is kept with the text and shows on the dashboard card until the text changes. " +
      "revise: true also rewrites it against the panel's fixes and grades again, up to panelRounds rounds (ask.json, default 3) or until it reaches panelTarget (default 9); returns every round and the best version. Revising saves nothing: show the user the best version and save it with update_outreach only if they want it. " +
      "Uses the user's own Ask setup (their claude login or API key) and takes 20-90 seconds.",
    inputSchema: {
      id: z.number(), target: z.enum(["message", "nudge"]).optional().describe("Default message"),
      revise: z.boolean().optional().describe("Rewrite until the panel scores it at the target"),
      fresh: z.boolean().optional().describe("Grade again even if this exact text was graded"),
    },
  }, wrap(async ({ id, target, revise, fresh }) => revise ? reviseOutreach(id, { target }) : { id, grade: await gradeOutreach(id, { target, fresh }) }));

  server.registerTool("outreach_lessons", {
    title: "Outreach lessons",
    description: "The lessons the user kept from editing outreach drafts (~/.openapply/lessons.md, read by every outreach drafter and the voice panel), and the proposals waiting for the user. Proposals are made automatically when the user edits a draft in the dashboard or marks one Not quite with a reason. " +
      "To keep or drop a proposal pass decide {id, keep, text?}, but only with the user's own say-so on that lesson (quote or show it to them first); never decide one yourself. text rewords it before keeping.",
    inputSchema: {
      decide: z.object({ id: z.number(), keep: z.boolean(), text: z.string().optional() }).optional(),
    },
  }, wrap(({ decide }) => decide ? decideProposal(decide.id, decide.keep, decide.text) : { file: lessonsFile(), lessons: loadLessons(), proposals: listProposals().map(p => ({ id: p.id, lesson: p.lesson, why: p.why, source: p.source })) }));

  server.registerTool("find_anywhere", {
    title: "Find anywhere",
    description: "One search across everything OpenApply keeps: people in outreach (name, company, role, contact or LinkedIn URL, notes, message), the strategy's lead companies and bench (including the path to a person), applications (company, title, notes), saved and per-application answers, each application's history (outcome emails, logged notes) and the open roles index (title and company). " +
      "Use it before anything else when someone new shows up (\"who is this person, have I applied there?\"): a LinkedIn profile URL works as a query. " +
      "Returns {query, total, counts per kind, hits (up to per_kind per kind, best first; kind is person, company, application, answer, note or role), searched: how many records of each kind were looked at}. total 0 means the name is nowhere in OpenApply. Read-only.",
    inputSchema: { query: z.string().describe("A name, company, LinkedIn URL, title or any words"), per_kind: z.number().optional().describe("Hits per kind, default 8") },
    annotations: RO,
  }, wrap(({ query, per_kind }) => findEverywhere(query, { perKind: per_kind })));

  server.registerTool("list_outreach", {
    title: "List outreach",
    description: "Outreach history, newest touch first, optionally for one company or status. Returns {total, items}: up to limit rows (default 20), each compact: id, company, person, role, channel, status, jobId, followUps, message, and notes cut to 200 characters (notesTruncated says so). " +
      "Pass id for that one row in full, or detail: true for full rows.",
    inputSchema: {
      company: z.string().optional(), status: z.string().optional().describe("draft, sent, accepted, replied, meeting, no_reply or closed"),
      id: z.number().optional().describe("One row, in full"), limit: z.number().optional().describe("Default 20"),
      detail: z.boolean().optional().describe("Full rows: every field and the whole notes"),
    }, annotations: RO,
  }, wrap(({ company, status, id, limit, detail }) => {
    const rows = id !== undefined ? listOutreach().filter(o => o.id === id) : listOutreach({ company, status: status as any });
    const items = rows.slice(0, limit ?? 20);
    return { total: rows.length, items: detail || id !== undefined ? items : items.map(outreachRow) };
  }));

  server.registerTool("due_follow_ups", {
    title: "Follow-ups due",
    description: "Outreach that needs a decision, each row with a `kind` and a suggestion. " +
      "kind send_or_close: a draft the user has not sent for draft_days (default 2) or more. It was never sent, so never write a follow-up for it or mark followed_up; ask the user to send it (then update_outreach status sent) or close it. " +
      "If it has waitingOn \"submit\", hold it until the application is submitted. " +
      "kind propose_close: the linked application was rejected or withdrawn. Propose closing it to the user; never close it without their yes. " +
      "kind propose_no_reply: a sent message still quiet after 3 follow-ups. Propose closing it as no_reply; close it with update_outreach only if the user agrees. " +
      "kind follow_up: a sent message whose next nudge is due on the nudge sequence (nudge 1 four days after the note, nudge 2 a week later, the final nudge ten days after that; strategy.json nudgeDays), or quiet for `days` when given (a flat gap, up to 3 follow-ups). Only these get a nudge, and the suggestion says what new value to add. Draft it with update_outreach nudge; the user sends it. " +
      "notAccepted: a LinkedIn request still pending when the nudge is due. The suggestion then says to try someone else at the company too: backups lists the people named in the row's notes (name, title, profile URL). Draft a new note to one with draft_outreach; never invent a backup. " +
      "Every sent row in list_outreach carries next {step, of, dueAt} (step \"close\" after the final nudge) and any drafted nudge. " +
      "Returns {total, byKind: rows per kind, items}: up to limit rows (default 20, oldest touch first; pass kind for one kind), each compact (id, company, person, role, channel, status, jobId, followUps, kind, daysSinceTouch, waitingOn, suggestion, message, and notes cut to 200 characters with notesTruncated). " +
      "Pass detail: true for full rows, or list_outreach with id for one. " +
      "Read-only: this tool changes nothing.",
    inputSchema: {
      days: z.number().optional(), draft_days: z.number().optional(),
      kind: z.enum(["send_or_close", "propose_close", "propose_no_reply", "follow_up"]).optional().describe("Only rows of this kind"),
      limit: z.number().optional().describe("Default 20"),
      detail: z.boolean().optional().describe("Full rows: every field and the whole notes"),
    }, annotations: RO,
  }, wrap(({ days, draft_days, kind, limit, detail }) => {
    const all = dueFollowUps({ days, draftDays: draft_days, readOnly: true });
    const byKind: Record<string, number> = {};
    for (const r of all) byKind[r.kind] = (byKind[r.kind] ?? 0) + 1;
    const rows = kind ? all.filter(r => r.kind === kind) : all;
    const items = rows.slice(0, limit ?? 20);
    return { total: rows.length, byKind, items: detail ? items : items.map(outreachRow) };
  }));

  server.registerTool("strategy_scoreboard", {
    title: "Strategy scoreboard",
    description: "Read-only. The job-search strategy's scoreboard (strategy.json in the data dir; built-in defaults with a warning when there is none, and this tool never writes it): " +
      "this week's warm asks sent (new people reached through an introduction, referral or in-person meeting; cold notes are counted apart as notes), applications sent, first conversations and rounds passed against the weekly targets (halved once if too few lead companies are in by the end of week 1); " +
      "48-hour flags (submitted applications with no named person contacted within 48 hours, with hours elapsed and any ready draft not on HOLD); " +
      "day-7 follow-ups due; the lead companies (applied, asked, person named, last touch, next action, the strategy's first move); live processes and the gate verdict; days to each milestone. " +
      "It counts sends and conversations, never artifacts made. Use it for the weekly scoreboard and to pick the next send; it changes nothing.",
    annotations: RO,
  }, wrap(() => strategyScoreboard()));

  server.registerTool("outcome_report", {
    title: "What is working",
    description: "Read-only. Reply rates from the user's own sent applications, grouped by job board, role family, whether outreach went out, and which resume was sent. " +
      "A group's rate is null until it has 10 sends, so a handful of results is never read as a trend. Use it to decide where the next applications go; it changes nothing.",
    annotations: RO,
  }, wrap(() => outcomeReport()));

  // ---- prompts ----
  server.registerPrompt("find_and_apply", {
    title: "Find roles and get the best one ready",
    description: "Search, rank, tailor and prepare an application, holding it for approval.",
    argsSchema: { goal: z.string().optional().describe("e.g. remote product design roles") },
  }, ({ goal }) => ({
    messages: [{
      role: "user", content: {
        type: "text",
        text: `Using OpenApply: ${goal ? `find ${goal}.` : "find roles that fit me."} Start with get_started. Rank matches, pick the strongest 3 and tell me why. For the best one, write a tailored pack (no invented facts), inspect and fill the form, then show me exactly what would be sent and wait for my yes before submitting.`,
      },
    }],
  }));
}
