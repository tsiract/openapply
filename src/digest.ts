import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { sqlite } from "./db.js";
import { adoptionLine, readAdoption, summarizeAdoption, type AdoptionSummary } from "./adoption.js";
import { nextNudge, onHold } from "./outreach.js";
import { home, paths, writeFileAtomic } from "./paths.js";
import { computeScoreboard, outreachSent, type OutcomeGroup, type ScoreboardInput } from "./scoreboard.js";
import { loadStrategy } from "./strategy.js";
import { STATUSES } from "./track.js";

/**
 * The overview a user mails themselves: what changed since the last one, what waits on them, outreach that is due, and
 * the pipeline counts. It only reads: the database is opened read-only, so a digest can run beside a fill, a sync or the
 * dashboard and never moves a status, closes outreach or runs a migration. The one file it writes is digest-state.json
 * (when the last digest was sent), and only when asked to with markDigestSent. It reads adoption.json when there is one
 * and never fetches it: "openapply adoption" does that.
 */

const DAY = 86400e3;
const HOUR = 3600e3;
/** A draft left unsent this long is flagged: the moment it was written for has passed. */
export const STALE_DRAFT_HOURS = 72;
/** The no-reply mark for a submitted application, and how early the digest starts naming it. */
export const NO_REPLY_DAYS = 21;
export const NO_REPLY_WARN_DAYS = 18;
/** Lists longer than this are cut in the text and HTML (the JSON keeps every row). */
const LIST_MAX = 8;

type Row = Record<string, any>;

export interface DigestOptions {
  /** Start of the window, ISO. Default: the last digest that was sent (digest-state.json), else 24 hours before `now`. */
  since?: string;
  now?: Date;
  /** Folder of an inbox sweep (its sweep.log and runs/<stamp>/job-outcomes.json). Optional: missing or unreadable is fine. */
  sweepDir?: string;
  /** Rows that mention any of these words (company, role, person) are left out of every list. */
  omit?: string[];
  dashboardUrl?: string;
  /** Database file. Default: the one in the data folder. */
  dbPath?: string;
}

export interface DigestRole { jobId: string; company: string; title: string; url: string; appliedAt?: string }
export interface DigestOutreach { id: number; person: string; company: string; channel: string }

export interface Digest {
  generatedAt: string;
  since: string;
  /** Where the window start came from: --since, the last sent digest, or the 24-hour default. */
  sinceFrom: "flag" | "last-digest" | "default";
  /** morning before noon, midday until 3pm, evening after. */
  slot: "morning" | "midday" | "evening";
  subject: string;
  headline: string;
  needsYou: {
    /** Forms filled (or stopped at a CAPTCHA or login) that wait for the user's own Submit click. */
    waitingOnSubmit: Array<DigestRole & { status: string; since: string }>;
    /** Interviews logged in the window, or dated today or later. */
    interviews: Array<DigestRole & { date?: string; summary: string }>;
    /** People whose outreach is marked replied: the next move is the user's. daysAgo is known only when the row is linked to an application. */
    replies: Array<DigestOutreach & { daysAgo?: number }>;
    /** Mail the inbox sweep found but could not classify: nothing was recorded for these. */
    mailToCheck: Array<{ company: string; subject: string; date: string }>;
  };
  changes: Record<"rejected" | "interview" | "acknowledged" | "submitted" | "ghosted" | "withdrawn", DigestRole[]>;
  outreach: {
    nudgesDue: Array<DigestOutreach & { step: string; dueAt: string; daysOverdue: number; drafted: boolean }>;
    drafts: Array<DigestOutreach & { ageHours: number; stale: boolean; onHold: boolean; waitingOnSubmit: boolean }>;
    /** Replies and meetings logged in the window (from the linked application's events; unlinked rows carry no reply time). */
    replies: Array<{ person: string; company: string; kind: "replied" | "meeting" }>;
    /** Open outreach whose application was rejected or withdrawn. */
    toClose: number;
  };
  pipeline: {
    counts: Record<string, number>;
    /** Change per status across the window, from status events. Statuses that did not move are absent. */
    delta: Record<string, number>;
    /** Submitted NO_REPLY_WARN_DAYS or more days ago and still waiting, oldest first. Imported history is left out: it was never tracked live. */
    nearingNoReply: Array<DigestRole & { days: number; past: boolean }>;
  };
  /** All-time rates, from the scoreboard's outcomes (the same warm, note and cold lanes), plus outreach and the week's pace. */
  metrics: {
    /** Every application that went in: answered is an interview, offer or rejection; interviews reached a conversation. */
    all: OutcomeGroup & { waiting: number };
    /** Applications with a cold note to someone at the company within 48 hours (no introduction there). */
    note: OutcomeGroup;
    /** Applications with neither. */
    cold: OutcomeGroup;
    /** Messages that went out, and how many of those cards stand at replied or meeting now (a floor: a closed card keeps no reply). */
    outreach: { sent: number; replied: number; meetings: number };
    /** The scoreboard's warm lane, by company: an introduction, referral or in-person touch is on record there (outreach.isWarm). */
    intro: OutcomeGroup;
    /** LinkedIn requests that went out and how many were accepted (accepted, or past it: replied, meeting). tracked is false until any card has ever been marked accepted. */
    linkedin: { sent: number; accepted: number; tracked: boolean };
    /** Applications submitted in the last 7 days and in the 7 before. */
    week: { submitted: number; previous: number };
  };
  thoughtful?: string;
  /** Stars, forks and traffic of the public repository you maintain, when "openapply adoption" has saved a snapshot (adoption.json). */
  adoption?: AdoptionSummary;
  footer: { lastSweepAt?: string; dashboardUrl: string };
}

/** The one file a digest run may write: when the last digest was sent, so the next one picks up from there. */
export const digestStatePath = () => join(home(), "digest-state.json");

export function lastDigestSentAt(): string | undefined {
  try {
    const at = JSON.parse(readFileSync(digestStatePath(), "utf8"))?.lastSentAt;
    return typeof at === "string" && !Number.isNaN(Date.parse(at)) ? new Date(at).toISOString() : undefined;
  } catch { return undefined; }
}

/** Record a digest as sent. Call it only after the mail went out: a failed send keeps the old window. */
export function markDigestSent(at: string = new Date().toISOString()): string {
  if (Number.isNaN(Date.parse(at))) throw new Error(`--mark-sent needs an ISO time, like 2026-12-11T12:30:00Z (got ${JSON.stringify(at)})`);
  const iso = new Date(at).toISOString();
  writeFileAtomic(digestStatePath(), JSON.stringify({ lastSentAt: iso }, null, 2) + "\n");
  return iso;
}

function openReadOnly(file: string): DatabaseSync {
  if (!existsSync(file)) throw new Error(`No OpenApply database at ${file}. Run "openapply init" first.`);
  return new (sqlite().DatabaseSync)(file, { readOnly: true });
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The inbox sweep's last run and the mail it left for a human, when a sweep folder is given and readable. */
function readSweep(dir: string | undefined): { lastSweepAt?: string; review: Digest["needsYou"]["mailToCheck"] } {
  const out: ReturnType<typeof readSweep> = { review: [] };
  if (!dir) return out;
  try { out.lastSweepAt = statSync(join(dir, "sweep.log")).mtime.toISOString(); } catch { /* no log: no time */ }
  try {
    const runs = readdirSync(join(dir, "runs")).filter(n => /^\d{4}-\d{2}-\d{2}/.test(n)).sort();
    const last = runs.at(-1);
    if (last) {
      const data = JSON.parse(readFileSync(join(dir, "runs", last, "job-outcomes.json"), "utf8"));
      for (const r of Array.isArray(data?.review) ? data.review : []) {
        out.review.push({ company: String(r?.company ?? "Unknown sender"), subject: String(r?.snippet ?? "").slice(0, 120), date: String(r?.date ?? "").slice(0, 10) });
      }
    }
  } catch { /* no runs, or a run without outcomes */ }
  return out;
}

export function buildDigest(opts: DigestOptions = {}): Digest {
  const now = opts.now ?? new Date();
  const nowIso = now.toISOString();
  const lastSent = opts.since ? undefined : lastDigestSentAt();
  const sinceFrom: Digest["sinceFrom"] = opts.since ? "flag" : lastSent && lastSent < nowIso ? "last-digest" : "default";
  const since = opts.since ? new Date(opts.since) : sinceFrom === "last-digest" ? new Date(lastSent!) : new Date(now.getTime() - DAY);
  if (Number.isNaN(since.getTime())) throw new Error(`--since must be an ISO date or time, like 2026-12-10T07:30:00Z (got ${JSON.stringify(opts.since)})`);
  const sinceIso = since.toISOString();
  const omit = (opts.omit ?? []).map(w => w.trim().toLowerCase()).filter(Boolean);
  const kept = (...parts: Array<string | undefined>) => !omit.some(w => parts.some(p => p?.toLowerCase().includes(w)));
  const dashboardUrl = opts.dashboardUrl ?? "http://127.0.0.1:4646";

  const d = openReadOnly(opts.dbPath ?? paths.db);
  try {
    const role = (r: Row): DigestRole => ({ jobId: r.job_id, company: r.company ?? r.job_id, title: r.title ?? "", url: r.apply_url || r.url || "",
      ...(r.submitted_at ? { appliedAt: r.submitted_at } : {}) });
    const keptRole = (r: DigestRole) => kept(r.company, r.title);
    const apps = d.prepare(`SELECT a.job_id, a.status, a.submitted_at, a.updated_at, a.source, j.company, j.title, j.url, j.apply_url
      FROM applications a LEFT JOIN jobs j ON j.id = a.job_id`).all() as Row[];
    const byJob = new Map(apps.map(a => [a.job_id as string, a]));

    // ---- status changes in the window: per application, where it stood before the window and where it ended in it
    const moved = d.prepare(`SELECT job_id, detail FROM events WHERE kind = 'status' AND at >= ? AND at <= ? ORDER BY id`).all(sinceIso, nowIso) as Row[];
    const before = d.prepare(`SELECT detail FROM events WHERE job_id = ? AND kind = 'status' AND at < ? ORDER BY id DESC LIMIT 1`);
    const acked = new Set((d.prepare(`SELECT DISTINCT job_id FROM events WHERE kind = 'note' AND detail LIKE 'ack (mail%' AND at >= ? AND at <= ?`)
      .all(sinceIso, nowIso) as Row[]).map(r => r.job_id as string));
    const last = new Map<string, string>();
    for (const e of moved) last.set(e.job_id, e.detail);
    const changes: Digest["changes"] = { rejected: [], interview: [], acknowledged: [], submitted: [], ghosted: [], withdrawn: [] };
    const delta: Record<string, number> = {};
    for (const [jobId, to] of last) {
      const from = (before.get(jobId, sinceIso) as Row | undefined)?.detail as string | undefined;
      if (from === to) continue;
      delta[to] = (delta[to] ?? 0) + 1;
      if (from) delta[from] = (delta[from] ?? 0) - 1;
      const r = role(byJob.get(jobId) ?? { job_id: jobId });
      if (!keptRole(r)) continue;
      const bucket = to === "submitted" && acked.has(jobId) ? "acknowledged" : to;
      if (bucket in changes) changes[bucket as keyof Digest["changes"]].push(r);
    }
    for (const k of Object.keys(delta)) if (!delta[k]) delete delta[k];

    // ---- interviews: logged in the window, or dated today or later
    const today = localDay(now);
    const interviews: Digest["needsYou"]["interviews"] = [];
    for (const e of d.prepare(`SELECT job_id, at, detail FROM events WHERE kind = 'interview' ORDER BY id`).all() as Row[]) {
      let o: Row = {};
      try { o = JSON.parse(e.detail ?? "{}") ?? {}; } catch { o = { summary: e.detail }; }
      const date = typeof o.date === "string" ? o.date : undefined;
      const inWindow = e.at >= sinceIso && e.at <= nowIso;
      if (!inWindow && !(date && date.slice(0, 10) >= today)) continue;
      const r = role(byJob.get(e.job_id) ?? { job_id: e.job_id });
      if (!keptRole(r) || interviews.some(i => i.jobId === r.jobId && i.date === date)) continue;
      interviews.push({ ...r, date, summary: String(o.summary ?? date ?? "") });
      if (inWindow && !changes.interview.some(c => c.jobId === r.jobId)) changes.interview.push(r);
    }

    const waitingOnSubmit = apps.filter(a => ["filled", "approved", "needs_human"].includes(a.status))
      .sort((a, b) => String(a.updated_at).localeCompare(String(b.updated_at)))
      .map(a => ({ ...role(a), status: a.status as string, since: a.updated_at as string })).filter(keptRole);

    // ---- outreach
    const rows = d.prepare(`SELECT o.*, a.status AS app_status FROM outreach o LEFT JOIN applications a ON a.job_id = o.job_id
      WHERE o.status IN ('draft', 'sent', 'replied') ORDER BY o.last_touch_at, o.id`).all() as Row[];
    const line = (o: Row): DigestOutreach => ({ id: o.id, person: o.person, company: o.company, channel: o.channel });
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toISOString();
    const outreach: Digest["outreach"] = { nudgesDue: [], drafts: [], replies: [], toClose: 0 };
    const recentReplies: Digest["needsYou"]["replies"] = [];
    // A reply is stamped only as an event on the linked application ("<person> at <company>: replied").
    // The event alone is not proof of a reply: a card moved to replied and then closed (a status tidy-up beside a
    // rejection, or a mistake that was undone) leaves the same event. Only a card that still stands at replied or
    // meeting counts.
    const standing = new Set((d.prepare(`SELECT person, company FROM outreach WHERE status IN ('replied', 'meeting')`).all() as Row[])
      .map(o => `${o.person}|${o.company}`));
    const replyAt = new Map<string, string>();
    for (const e of d.prepare(`SELECT at, detail FROM events WHERE kind = 'outreach' AND (detail LIKE '%: replied' OR detail LIKE '%: meeting') ORDER BY id`).all() as Row[]) {
      const m = String(e.detail).match(/^(.+) at (.+): (replied|meeting)$/);
      if (!m || !kept(m[1], m[2]) || !standing.has(`${m[1]}|${m[2]}`)) continue;
      replyAt.set(`${m[1]}|${m[2]}`, e.at);
      if (e.at >= sinceIso && e.at <= nowIso) outreach.replies.push({ person: m[1], company: m[2], kind: m[3] as "replied" | "meeting" });
    }
    for (const o of rows) {
      if (!kept(o.company, o.person)) continue;
      const touched = Date.parse(o.last_touch_at);
      if (o.status === "replied") {
        const at = replyAt.get(`${o.person}|${o.company}`);
        recentReplies.push({ ...line(o), ...(at ? { daysAgo: Math.max(0, Math.floor((now.getTime() - Date.parse(at)) / DAY)) } : {}) });
        continue;
      }
      if (o.app_status === "rejected" || o.app_status === "withdrawn") { outreach.toClose++; continue; }
      if (o.status === "draft") {
        const ageHours = Math.max(0, Math.floor((now.getTime() - touched) / HOUR));
        outreach.drafts.push({ ...line(o), ageHours, stale: ageHours >= STALE_DRAFT_HOURS, onHold: onHold({ notes: o.notes ?? undefined } as any),
          waitingOnSubmit: ["saved", "drafted", "filled", "approved", "needs_human"].includes(o.app_status) });
        continue;
      }
      const next = nextNudge({ status: "sent", followUps: o.follow_ups, lastTouchAt: o.last_touch_at });
      if (!next || next.dueAt >= endOfToday) continue;
      outreach.nudgesDue.push({ ...line(o), step: next.step === "close" ? "no reply after the final nudge: close it" : `nudge ${next.step} of ${next.of}`,
        dueAt: next.dueAt, daysOverdue: Math.max(0, Math.floor((now.getTime() - Date.parse(next.dueAt)) / DAY)), drafted: !!o.nudge });
    }
    outreach.nudgesDue.sort((a, b) => a.dueAt.localeCompare(b.dueAt));

    // ---- pipeline
    const counts: Record<string, number> = Object.fromEntries(STATUSES.map(s => [s, 0]));
    for (const a of apps) counts[a.status] = (counts[a.status] ?? 0) + 1;
    const nearingNoReply = apps.filter(a => a.status === "submitted" && a.source !== "history" && a.submitted_at && now.getTime() - Date.parse(a.submitted_at) >= NO_REPLY_WARN_DAYS * DAY)
      .map(a => { const days = Math.floor((now.getTime() - Date.parse(a.submitted_at)) / DAY); return { ...role(a), days, past: days >= NO_REPLY_DAYS }; })
      .filter(keptRole).sort((a, b) => b.days - a.days);

    // ---- metrics: the scoreboard's own outcomes (pure), fed from this read-only handle
    const input: ScoreboardInput = {
      applications: (d.prepare(`SELECT a.job_id, a.status, a.submitted_at, a.source, j.company, j.title,
        (SELECT min(e.at) FROM events e WHERE e.job_id = a.job_id AND (e.kind = 'imported'
          OR (e.kind = 'status' AND e.detail IN ('submitted', 'interview', 'offer', 'rejected', 'ghosted')))) AS recorded_at
        FROM applications a JOIN jobs j ON j.id = a.job_id`).all() as Row[]).filter(r => kept(r.company, r.title)).map(r => ({
        jobId: r.job_id, company: r.company, title: r.title, status: r.status,
        submittedAt: r.submitted_at ?? undefined, source: r.source ?? undefined, recordedAt: r.recorded_at ?? undefined })),
      events: (d.prepare(`SELECT e.job_id, e.at, e.kind, e.detail FROM events e WHERE e.kind != 'imported'
        AND NOT (e.kind = 'status' AND EXISTS (SELECT 1 FROM events i WHERE i.job_id = e.job_id AND i.kind = 'imported'
          AND abs(julianday(i.at) - julianday(e.at)) < 2 / 86400.0))
        ORDER BY e.id`).all() as Row[]).map(r => ({ jobId: r.job_id, at: r.at, kind: r.kind, detail: r.detail ?? undefined })),
      outreach: (d.prepare(`SELECT * FROM outreach ORDER BY id`).all() as Row[]).filter(r => kept(r.company, r.person)).map(r => ({
        id: r.id, company: r.company, jobId: r.job_id ?? undefined, person: r.person, channel: r.channel,
        sentAt: r.sent_at, status: r.status, followUps: r.follow_ups, lastTouchAt: r.last_touch_at })),
      followUps: [],
    };
    const cfg = loadStrategy(now).config;
    const oc = computeScoreboard(input, cfg, now).outcomes;
    const isAccepted = (o: { status: string }) => o.status === "accepted";
    const sentRows = input.outreach.filter(o => isAccepted(o) || outreachSent(o, input.events, input.outreach));
    const li = sentRows.filter(o => /linkedin/i.test(o.channel));
    const inDays = (from: number, to: number) => input.applications.filter(a => {
      const ms = a.submittedAt ? now.getTime() - Date.parse(a.submittedAt) : NaN;
      return ms >= from * DAY && ms < to * DAY;
    }).length;
    const metrics: Digest["metrics"] = {
      all: { applications: oc.applications, answered: oc.answered, interviews: oc.interviews, waiting: oc.waiting },
      note: oc.note, cold: oc.cold,
      outreach: { sent: sentRows.length, replied: sentRows.filter(o => o.status === "replied" || o.status === "meeting").length,
        meetings: sentRows.filter(o => o.status === "meeting").length },
      intro: oc.warm,
      linkedin: { sent: li.length, accepted: li.filter(o => isAccepted(o) || o.status === "replied" || o.status === "meeting").length,
        tracked: input.outreach.some(isAccepted) },
      week: { submitted: inDays(0, 7), previous: inDays(7, 14) },
    };

    const sweep = readSweep(opts.sweepDir);
    const thoughtfulFile = join(home(), "thoughtful-applications.md");
    const thoughtful = existsSync(thoughtfulFile)
      ? readFileSync(thoughtfulFile, "utf8").split("\n").filter(l => kept(l)).join("\n").trim() || undefined : undefined;

    const adoptionStore = readAdoption();
    const adoption = adoptionStore ? summarizeAdoption(adoptionStore, sinceIso, now) : undefined;

    const count = (n: number, one: string, many?: string) => n ? plural(n, one, many) : undefined;
    const parts = [
      count(changes.rejected.length, "new rejection"), count(changes.interview.length, "interview"),
      waitingOnSubmit.length ? `${plural(waitingOnSubmit.length, "form")} waiting on your Submit` : undefined,
      outreach.nudgesDue.length ? `${plural(outreach.nudgesDue.length, "nudge")} due` : undefined,
    ].filter((p): p is string => !!p);
    const headline = parts.length ? parts.join(", ") : "Nothing new, nothing waiting on you";
    const hour = now.getHours();
    const slot: Digest["slot"] = hour < 12 ? "morning" : hour < 15 ? "midday" : "evening";

    return {
      generatedAt: nowIso, since: sinceIso, sinceFrom, slot,
      subject: `OpenApply digest, ${slot}, ${dayLabel(now)}`,
      headline,
      needsYou: { waitingOnSubmit, interviews, replies: recentReplies, mailToCheck: sweep.review.filter(r => kept(r.company, r.subject)) },
      changes, outreach,
      pipeline: { counts, delta, nearingNoReply },
      metrics,
      ...(thoughtful ? { thoughtful } : {}),
      ...(adoption ? { adoption } : {}),
      footer: { ...(sweep.lastSweepAt ? { lastSweepAt: sweep.lastSweepAt } : {}), dashboardUrl },
    };
  } finally { d.close(); }
}


const localDay = (t: Date) => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
const dayLabel = (t: Date) => t.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }).replace(/,/g, "");
const shortDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const when = (iso: string) => `${dayLabel(new Date(iso))} ${clock(iso)}`;
const age = (hours: number) => hours < 48 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
const list = (names: string[]) => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
/** The first `max` names, "and others" when there are more. */
const some = (names: string[], max: number) => names.length > max ? `${names.slice(0, max).join(", ")} and others` : list(names);
/** "ashbyhq.com" from an apply link, for the link's label. */
function site(url: string): string | undefined {
  try { return new URL(url).hostname.split(".").slice(-2).join("."); } catch { return undefined; }
}

/** The digest as it reads: one lead story picked by rule, then sections of one-line items. The text and the HTML render this. */
interface Link { href: string; label: string }
interface Item { lead: string; rest?: string; link?: Link }
interface Layout {
  kicker: string;
  big: { headline: string; body: string; why: string; link?: Link };
  sections: Array<{ title: string; items: Item[]; notes?: string }>;
  footer: string;
  dashboard: Link;
}

const CHANGE_MAX: Record<keyof Digest["changes"], number> = { rejected: 12, interview: 12, acknowledged: 5, submitted: 5, ghosted: 5, withdrawn: 5 };

function layout(g: Digest): Layout {
  const n = g.needsYou, c = g.changes, o = g.outreach, p = g.pipeline;
  const now = Date.parse(g.generatedAt);
  const dash: Link = { href: g.footer.dashboardUrl, label: "open in dashboard" };
  const formLink = (url: string): Link | undefined => /^https?:\/\//i.test(url) ? { href: url, label: site(url) ?? "open form" } : undefined;
  const applied = (r: DigestRole) => [r.title, r.appliedAt ? `applied ${shortDay(r.appliedAt)}` : ""].filter(Boolean).join(", ");
  const dot = (s: string) => s ? `${s}.` : undefined;
  const waitedHours = (iso: string) => Math.max(0, Math.floor((now - Date.parse(iso)) / HOUR));

  // ---- needs you
  const needs: Item[] = [
    ...n.interviews.map(r => ({ lead: `Interview with ${r.company}.`, rest: dot([r.title, r.summary].filter(Boolean).join(". ")), link: dash })),
    ...n.replies.map(r => ({ lead: `${r.person} replied.`, rest: `${r.company}, ${r.channel}${r.daysAgo === undefined ? "" : r.daysAgo === 0 ? ", today" : `, ${r.daysAgo}d ago`}. Your move.`, link: dash })),
    ...n.waitingOnSubmit.map(r => ({
      lead: r.status === "needs_human" ? `${r.company} stopped at a CAPTCHA or login.` : `${r.company} is waiting on your Submit.`,
      rest: dot([r.title, `filled ${age(waitedHours(r.since))} ago`].filter(Boolean).join(", ")), link: formLink(r.url) ?? dash })),
  ];
  if (n.mailToCheck.length === 1) {
    const r = n.mailToCheck[0];
    needs.push({ lead: `Check the mail from ${r.company}.`, rest: `"${r.subject}"${r.date ? `, ${shortDay(`${r.date}T12:00:00`)}` : ""}. The inbox sweep could not tell a rejection from an update, so nothing was recorded.` });
  } else if (n.mailToCheck.length) {
    needs.push({ lead: `${n.mailToCheck.length} mails need a human read.`,
      rest: `From ${some(n.mailToCheck.map(r => r.company), LIST_MAX)}. The inbox sweep could not tell a rejection from an update, so nothing was recorded for them.` });
  }

  // ---- since the last digest
  const verbs: Record<keyof Digest["changes"], (r: DigestRole) => string> = {
    rejected: r => `${r.company} rejected you.`, interview: r => `${r.company} moved you to interview.`,
    acknowledged: r => `${r.company} confirmed your application.`, submitted: r => `Submitted to ${r.company}.`,
    ghosted: r => `${r.company} marked ghosted.`, withdrawn: r => `Withdrew from ${r.company}.`,
  };
  const more: Record<keyof Digest["changes"], string> = { rejected: "more rejections", interview: "more interviews",
    acknowledged: "more confirmed", submitted: "more submitted", ghosted: "more marked ghosted", withdrawn: "more withdrawn" };
  const changed: Item[] = [];
  for (const k of ["rejected", "interview", "acknowledged", "submitted", "ghosted", "withdrawn"] as const) {
    const rows = c[k], max = CHANGE_MAX[k];
    for (const r of rows.slice(0, max)) changed.push({ lead: verbs[k](r), rest: dot(k === "submitted" || k === "acknowledged" ? r.title : applied(r)) });
    if (rows.length > max) changed.push({ lead: `${rows.length - max} ${more[k]}.`, rest: `${some(rows.slice(max).map(r => r.company), 6)}.`, link: dash });
  }
  const changeCount = Object.values(c).reduce((sum, rows) => sum + rows.length, 0);

  // ---- outreach
  const out: Item[] = [
    ...o.replies.map(r => ({ lead: `${r.person} ${r.kind === "meeting" ? "set a meeting" : "replied"}.`, rest: `${r.company}.`, link: dash })),
    ...o.nudgesDue.slice(0, LIST_MAX).map(r => ({ lead: r.step.startsWith("nudge") ? `${r.step.replace(/^n/, "N")} to ${r.person} is due.` : `${r.person} never replied.`,
      rest: `${[r.company, r.channel, r.daysOverdue ? `${r.daysOverdue}d overdue` : "due today", r.drafted ? "nudge drafted" : ""].filter(Boolean).join(", ")}.${r.step.startsWith("nudge") ? "" : " The final nudge is a week old: close it."}`, link: dash })),
  ];
  if (o.nudgesDue.length > LIST_MAX) out.push({ lead: `${o.nudgesDue.length - LIST_MAX} more nudges are due.`, link: dash });
  if (o.drafts.length) {
    const oldest = [...o.drafts].sort((a, b) => b.ageHours - a.ageHours);
    const stale = oldest.filter(r => r.stale);
    for (const r of stale.slice(0, 5)) out.push({ lead: `The draft to ${r.person} will be skipped.`, rest: `${r.company}, ${r.channel}, ${age(r.ageHours)} unsent, past the ${STALE_DRAFT_HOURS}h mark.`, link: dash });
    out.push({ lead: `${plural(o.drafts.length, "draft is", "drafts are")} unsent.`,
      rest: `Oldest: ${list(oldest.slice(0, 3).map(r => `${r.person} at ${r.company} (${age(r.ageHours)})`))}.${stale.length > 5 ? ` ${stale.length} are past ${STALE_DRAFT_HOURS}h and will be skipped.` : ""}`, link: dash });
  }
  if (o.toClose) out.push({ lead: `${plural(o.toClose, "open thread sits", "open threads sit")} at a closed application.`, rest: "Close them or keep them on purpose.", link: dash });

  // ---- pipeline: always shown
  const sign = (v: number) => v > 0 ? `+${v}` : String(v);
  const total = Object.values(p.counts).reduce((a, b) => a + b, 0);
  const waiting = p.counts.submitted ?? 0;
  const past = p.nearingNoReply.filter(r => r.past).reverse(), soon = p.nearingNoReply.filter(r => !r.past);
  const pipe: Item[] = [{ lead: `${plural(total, "application")} tracked.`,
    rest: `${Object.entries(p.counts).filter(([, v]) => v > 0).map(([s, v]) => `${s.replace("_", " ")} ${v}${p.delta[s] ? ` (${sign(p.delta[s])})` : ""}`).join(", ") || "None yet"}.`, link: dash }];
  // the numbers: always shown, right under the counts
  const m = g.metrics;
  const pct = (a: number, b: number) => b ? `${Math.round(a / b * 100)}%` : "n/a";
  const of = (a: number, b: number) => `${a} of ${b} (${pct(a, b)})`;
  pipe.push({ lead: `${of(m.all.interviews, m.all.applications)} applications reached a conversation, all time.`,
    rest: `${of(m.all.answered, m.all.applications)} got any answer, ${m.all.waiting} still waiting. Imported history included.` });
  // Not called warm and cold here: a note to someone at the company is not an introduction.
  pipe.push({ lead: `With a note to someone there: ${of(m.note.interviews, m.note.applications)} reached a conversation.`,
    rest: `Without one: ${of(m.cold.interviews, m.cold.applications)}.` });
  pipe.push(m.intro.applications
    ? { lead: `With an introduction: ${of(m.intro.interviews, m.intro.applications)} reached a conversation.`, rest: `${of(m.intro.answered, m.intro.applications)} got any answer. Counted by company: introductions, referrals and people met in person.` }
    : { lead: "No introductions on record yet.", rest: "Log one with Log a warm intro on the Scoreboard (or openapply intro) and its rate shows here." });
  pipe.push({ lead: `${of(m.outreach.replied, m.outreach.sent)} sent notes have a reply on record.`, rest: `${plural(m.outreach.meetings, "meeting")} from them.` });
  pipe.push(m.linkedin.tracked
    ? { lead: `${of(m.linkedin.accepted, m.linkedin.sent)} LinkedIn requests were accepted.`, rest: "Counts a request marked accepted, replied or meeting." }
    : { lead: "LinkedIn accepts are not on record yet.", rest: `${plural(m.linkedin.sent, "request")} sent; none is marked accepted.` });
  pipe.push({ lead: `${plural(m.week.submitted, "application")} submitted in the last 7 days.`,
    rest: `${m.week.previous} in the 7 days before.` });
  for (const r of soon.slice(0, LIST_MAX)) {
    const left = NO_REPLY_DAYS - r.days;
    pipe.push({ lead: `${r.company} hits 3 weeks ${left === 1 ? "tomorrow" : `in ${left} days`}.`, rest: dot(`${applied(r)}, no reply`) });
  }
  if (past.length) pipe.push({ lead: `${plural(past.length, "submitted application is", "submitted applications are")} past 3 weeks with no reply.`,
    rest: `Most recent: ${list(past.slice(0, 5).map(r => `${r.company} (day ${r.days})`))}.`, link: dash });

  // ---- the lead story, picked by rule
  let big: Layout["big"];
  const first = n.interviews[0], reply = n.replies[0], forms = n.waitingOnSubmit;
  if (first) {
    big = { headline: `Interview with ${first.company}`, body: `${[first.title, first.summary].filter(Boolean).join(". ")}.`,
      why: first.date ? `It is dated ${shortDay(first.date.length > 10 ? first.date : `${first.date}T12:00:00`)}. Confirm the time and prepare before anything else today.` : "An interview outranks everything else in the pipeline. Answer it first.", link: { ...dash, label: "Open in dashboard" } };
  } else if (reply) {
    big = { headline: `${reply.person} at ${reply.company} replied`, body: `Your ${reply.channel} note got an answer${reply.daysAgo === undefined ? "" : reply.daysAgo === 0 ? " today" : ` ${reply.daysAgo} ${reply.daysAgo === 1 ? "day" : "days"} ago`}, and it is still marked as waiting on you.`,
      why: "A person who answered is the warmest path you have. Reply before sending anything cold.", link: { ...dash, label: "Open in dashboard" } };
  } else if (forms.length) {
    const oldest = Math.max(...forms.map(r => waitedHours(r.since)));
    const f = formLink(forms[0].url);
    big = { headline: `${plural(forms.length, "form is", "forms are")} waiting on your Submit`,
      body: `${some(forms.map(r => r.company), 6)}: filled and checked, and each needs one click from you.`,
      why: `The oldest has waited ${age(oldest)}. Nothing reaches the employer until you press Submit.`, ...(f ? { link: { href: f.href, label: `Open the ${forms[0].company} form` } } : {}) };
  } else if (c.rejected.length) {
    big = { headline: `${plural(c.rejected.length, "rejection")} came in`, body: `${some(c.rejected.map(r => r.company), 6)}.`,
      why: `${plural(waiting, "submitted application is", "submitted applications are")} still waiting on an answer.`, link: { ...dash, label: "Open in dashboard" } };
  } else if (o.nudgesDue.length) {
    big = { headline: `${plural(o.nudgesDue.length, "nudge is", "nudges are")} due`, body: `${some(o.nudgesDue.map(r => `${r.person} at ${r.company}`), 6)}.`,
      why: `The oldest was due ${o.nudgesDue[0].daysOverdue ? `${o.nudgesDue[0].daysOverdue}d ago` : "today"}. A follow-up is what gets most replies.`, link: { ...dash, label: "Open in dashboard" } };
  } else {
    big = { headline: "A quiet stretch", body: "No status changed and nothing is waiting on you.",
      why: `${plural(waiting, "submitted application is", "submitted applications are")} still waiting on an answer.` };
  }

  const waitingOnYou = n.waitingOnSubmit.length + n.interviews.length + n.replies.length;
  const sinceTitle = g.sinceFrom === "last-digest" ? "Since the last digest" : g.sinceFrom === "default" ? "Since yesterday" : `Since ${when(g.since)}`;
  const sections: Layout["sections"] = [
    { title: "Needs you", items: needs }, { title: sinceTitle, items: changed }, { title: "Outreach", items: out },
  ].filter(s => s.items.length);
  sections.push({ title: "Pipeline", items: pipe });
  if (g.adoption) sections.push({ title: "Adoption", items: [{ ...adoptionLine(g.adoption), link: { href: `https://github.com/${g.adoption.repo}/graphs/traffic`, label: "traffic on GitHub" } }] });
  if (g.thoughtful) sections.push({ title: "Thoughtful applications", items: [], notes: g.thoughtful });
  return {
    kicker: `${dayLabel(new Date(g.generatedAt))} ${g.slot}: ${plural(changeCount, "status change")}, ${waitingOnYou} waiting on you, 1-minute read`,
    big, sections, dashboard: { href: g.footer.dashboardUrl, label: "Dashboard" },
    footer: `From your local OpenApply database (read-only)${g.footer.lastSweepAt ? " and the inbox sweep" : ""}. Covers ${when(g.since)} to ${when(g.generatedAt)}.${g.footer.lastSweepAt ? ` Inbox sweep last ran ${when(g.footer.lastSweepAt)}.` : ""}`,
  };
}

export function digestText(g: Digest): string {
  const l = layout(g);
  const out: string[] = ["OPENAPPLY DIGEST", l.kicker, "", "1 BIG THING", l.big.headline, l.big.body, `Why it matters: ${l.big.why}`];
  if (l.big.link) out.push(`${l.big.link.label}: ${l.big.link.href}`);
  for (const s of l.sections) {
    out.push("", s.title.toUpperCase());
    if (s.notes) out.push(s.notes);
    for (const i of s.items) out.push(`- ${i.lead}${i.rest ? ` ${i.rest}` : ""}${i.link && i.link.label !== "open in dashboard" ? ` ${i.link.href}` : ""}`);
  }
  out.push("", l.footer, `${l.dashboard.label}: ${l.dashboard.href}`);
  return out.join("\n") + "\n";
}

const esc = (s: string) => s.replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!);
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const INK = "#16181c", MUTED = "#5b6470", ACCENT = "#c2410c", LINK = "#1d4ed8", RULE = "#e6e8eb";
const href = (l: Link) => /^https?:\/\//i.test(l.href) ? esc(l.href) : undefined;

const bullet = (inner: string) => `<tr><td valign="top" style="padding:0 10px 10px 0;font:16px/1.55 ${FONT};color:${ACCENT}">&bull;</td><td valign="top" style="padding:0 0 10px 0;font:16px/1.55 ${FONT};color:${INK}">${inner}</td></tr>`;

/** The user's own notes file: headings, bullets and paragraphs, everything escaped. */
function notesHtml(md: string): string {
  const out: string[] = [];
  let rows: string[] = [];
  const close = () => { if (rows.length) { out.push(`<table role="presentation" cellpadding="0" cellspacing="0" border="0">${rows.join("")}</table>`); rows = []; } };
  for (const raw of md.split("\n")) {
    const line = raw.trim();
    if (!line) { close(); continue; }
    const h = line.match(/^#{1,6}\s+(.*)$/), b = line.match(/^[-*]\s+(.*)$/);
    if (b) { rows.push(bullet(esc(b[1]))); continue; }
    close();
    out.push(`<p style="margin:0 0 10px 0;font:${h ? "700 " : ""}16px/1.55 ${FONT};color:${INK}">${esc(h ? h[1] : line)}</p>`);
  }
  close();
  return out.join("");
}

/** Table layout and inline styles only, one 600px column, no images: it reads the same in Gmail on a phone and on a desktop. */
export function digestHtml(g: Digest): string {
  const l = layout(g);
  const cell = (inner: string, first = false) => `<tr><td style="padding:24px 32px;${first ? "" : `border-top:1px solid ${RULE};`}">${inner}</td></tr>`;
  const label = (t: string) => `<div style="font:700 11px/1.4 ${FONT};letter-spacing:.12em;text-transform:uppercase;color:${ACCENT};margin-bottom:12px">${esc(t)}</div>`;
  const arrow = (k: Link) => { const u = href(k); return u ? ` <a href="${u}" style="color:${LINK};text-decoration:none;white-space:nowrap">${esc(k.label)} &#8599;</a>` : ""; };
  const bigLink = l.big.link && href(l.big.link);
  const rows = [
    cell(`<div style="font:800 13px/1.4 ${FONT};letter-spacing:.14em;text-transform:uppercase;color:${INK}">OpenApply digest</div>`
      + `<div style="font:14px/1.5 ${FONT};color:${MUTED};margin-top:4px">${esc(l.kicker)}</div>`, true),
    cell(label("1 big thing")
      + `<div style="font:800 24px/1.2 ${FONT};color:${INK};margin-bottom:12px">${esc(l.big.headline)}</div>`
      + `<p style="margin:0 0 12px 0;font:16px/1.55 ${FONT};color:${INK}">${esc(l.big.body)}</p>`
      + `<p style="margin:0;font:16px/1.55 ${FONT};color:${INK}"><b>Why it matters:</b> ${esc(l.big.why)}</p>`
      + (bigLink ? `<p style="margin:14px 0 0 0"><a href="${bigLink}" style="font:600 15px/1.4 ${FONT};color:${LINK};text-decoration:none">${esc(l.big.link!.label)} &rarr;</a></p>` : "")),
    ...l.sections.map(s => cell(label(s.title) + (s.notes ? notesHtml(s.notes) : "") + (s.items.length
      ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">${s.items.map(i => bullet(`<b>${esc(i.lead)}</b>${i.rest ? ` ${esc(i.rest)}` : ""}${i.link ? arrow(i.link) : ""}`)).join("")}</table>` : ""))),
    cell(`<div style="font:12px/1.5 ${FONT};color:${MUTED}">${esc(l.footer)}${arrow(l.dashboard)}</div>`),
  ];
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(g.subject)}</title></head>
<body style="margin:0;padding:0;background:#ffffff">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#ffffff"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;text-align:left">
${rows.join("\n")}
</table>
</td></tr></table>
</body></html>
`;
}
