import { getDb } from "./db.js";
import { notifyUser } from "./pwa.js";
import type { Job } from "./types.js";

/**
 * The revisit registry for CAPTCHAs and bot checks. OpenApply never solves one; it records which posting threw a
 * challenge, so the user can come back to it — in the visible browser, or from the phone PWA (src/pwa.ts) — and
 * clear it themselves. `src/apply/engine.ts` writes a row whenever a fill or submit meets an interactive challenge.
 */
export type CaptchaStatus = "pending" | "solving" | "solved" | "skipped";

export interface CaptchaRecord {
  jobId: string;
  company?: string;
  title?: string;
  ats?: string;
  url?: string;
  /** The main kind: recaptcha | hcaptcha | turnstile | cloudflare | other. */
  kind: string;
  /** Every kind seen, as detected (may include ":invisible" / ":badge" suffixes). */
  kinds: string[];
  status: CaptchaStatus;
  attempts: number;
  firstSeen: string;
  lastSeen: string;
}

/** The challenge's name from the raw detectCaptcha kinds: the first that is not a background/invisible variant. */
export function primaryKind(kinds: string[]): string {
  const base = (k: string) => k.split(":")[0] || "other";
  const interactive = kinds.find(k => !/:invisible$|:badge$/.test(k));
  return base(interactive ?? kinds[0] ?? "other");
}

interface Row extends Record<string, unknown> { job_id: string }

function rowToCaptcha(r: Row): CaptchaRecord {
  return {
    jobId: String(r.job_id),
    company: (r.company as string) || undefined,
    title: (r.title as string) || undefined,
    ats: (r.ats as string) || undefined,
    url: (r.url as string) || undefined,
    kind: String(r.kind ?? "other"),
    kinds: String(r.kinds ?? "").split(",").filter(Boolean),
    status: (r.status as CaptchaStatus) ?? "pending",
    attempts: Number(r.attempts ?? 1),
    firstSeen: String(r.first_seen),
    lastSeen: String(r.last_seen),
  };
}

/** Record (or refresh) the challenge one job threw. A solved posting that throws again goes back to pending. */
export function recordCaptcha(
  job: Pick<Job, "id"> & Partial<Pick<Job, "company" | "title" | "ats">> & { url?: string },
  kinds: string[],
): CaptchaRecord {
  const d = getDb();
  const now = new Date().toISOString();
  const kind = primaryKind(kinds);
  const joined = [...new Set(kinds)].join(",");
  d.prepare(`INSERT INTO captchas (job_id, company, title, ats, url, kind, kinds, status, attempts, first_seen, last_seen)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 1, ?, ?)
    ON CONFLICT(job_id) DO UPDATE SET
      company = COALESCE(excluded.company, captchas.company),
      title = COALESCE(excluded.title, captchas.title),
      ats = COALESCE(excluded.ats, captchas.ats),
      url = COALESCE(excluded.url, captchas.url),
      kind = excluded.kind,
      kinds = excluded.kinds,
      attempts = captchas.attempts + 1,
      status = CASE WHEN captchas.status = 'solved' THEN 'pending' ELSE captchas.status END,
      last_seen = excluded.last_seen`)
    .run(job.id, job.company ?? null, job.title ?? null, job.ats ?? null, job.url ?? null, kind, joined, now, now);
  const rec = getCaptcha(job.id)!;
  // Tell the phone, if the user turned push on: a challenge is waiting. The tap opens the standalone solver
  // app (ui/solve/), not the dashboard — that app exists only to clear challenges.
  notifyUser({
    title: "A challenge needs you",
    body: `${rec.company ?? "An employer"}${rec.title ? ` — ${rec.title}` : ""} is waiting for you to clear a ${rec.kind} check.`,
    url: "/solve/", tag: `captcha:${rec.jobId}`,
  });
  return rec;
}

export function getCaptcha(jobId: string): CaptchaRecord | undefined {
  const r = getDb().prepare("SELECT * FROM captchas WHERE job_id = ?").get(jobId) as Row | undefined;
  return r ? rowToCaptcha(r) : undefined;
}

/** Every recorded challenge, most recent first. Filter by status (pending by default is the revisit list). */
export function listCaptchas(status?: CaptchaStatus): CaptchaRecord[] {
  const d = getDb();
  const rows = (status
    ? d.prepare("SELECT * FROM captchas WHERE status = ? ORDER BY last_seen DESC").all(status)
    : d.prepare("SELECT * FROM captchas ORDER BY last_seen DESC").all()) as Row[];
  return rows.map(rowToCaptcha);
}

export function setCaptchaStatus(jobId: string, status: CaptchaStatus): CaptchaRecord {
  const r = getDb().prepare("UPDATE captchas SET status = ? WHERE job_id = ?").run(status, jobId);
  if (!r.changes) throw new Error(`No captcha recorded for ${jobId}.`);
  return getCaptcha(jobId)!;
}

/** How many are still waiting on the user, the count the nav and the phone PWA badge. */
export function pendingCaptchas(): number {
  return Number((getDb().prepare("SELECT COUNT(*) AS n FROM captchas WHERE status IN ('pending','solving')").get() as Row)?.n ?? 0);
}
