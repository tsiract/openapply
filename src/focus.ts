import { ftsQuery, getDb, rowToJob } from "./db.js";
import { fold } from "./prior.js";
import { isEuLocation } from "./eu.js";
import { aboveTargetLevel, placeFit, scoreJob } from "./match.js";
import { loadProfile, loadResume } from "./profile.js";
import { targetLocations } from "./regions.js";
import type { Job, Profile } from "./types.js";

/**
 * The Search page's focused mode: the words you type must be in the title (or company), not just somewhere in a
 * description or a stem ("AI Enablement" is not "AI-Enabled"); roles outside your target places, internships and
 * excluded keywords are left out unless you ask for them; and every row is scored, so the list can be filtered by a
 * minimum match score and sorted by it. The plain /api/jobs search is unchanged; this runs only when asked for.
 */

export type FocusSort = "best" | "score" | "recent";

export interface FocusFilters {
  query?: string;
  /** An explicit place wins over the profile's target places. */
  location?: string;
  locationNames?: string[];
  remote?: boolean;
  /** true: only roles located in the EU/EEA (Switzerland, Norway and Iceland too). */
  eu?: boolean;
  /** true: every place, not just the profile's targets. */
  anywhere?: boolean;
  postedWithinDays?: number;
  minScore?: number;
  sort?: FocusSort;
  /** true keeps internships, co-ops and apprenticeships. */
  includeInterns?: boolean;
  limit?: number;
  offset?: number;
}

export interface FocusRow extends Job { score: number; titleMatch?: "phrase" | "words"; aboveLevel?: true }

export interface FocusResult {
  total: number;
  jobs: FocusRow[];
  /** What focus left out, so the page can say so and offer to show it. */
  hidden: { outside: number; interns: number; excluded: number; belowScore: number; looseMatch: number };
  /** The profile's target places used, or [] when a place was given or anywhere was asked for. */
  places: string[];
  /** true when the candidate pool hit its cap (the newest CAP rows were considered). */
  capped: boolean;
}

const CAP = 6000;
const INTERN = /\b(intern|interns|internship|co-?op|apprentice(ship)?|werkstudent|stagiaire|stage|alternance|summer analyst|working student)\b/i;
const words = (s: string) => fold(s).split(/[^\p{L}\p{N}+#]+/u).filter(Boolean);
const STOP = new Set(["and", "or", "the", "a", "an", "of", "for", "in", "at", "to", "with", "&"]);

/** How a title (and company) carries the query: the words in order, all the words, or not every word. A word counts
 *  whole, or with a plural ending ("engineer" in "engineers"), never as a stem ("enablement" is not "enabled"). */
export function titleMatch(query: string, title: string, company = ""): "phrase" | "words" | undefined {
  const q = words(query).filter(w => !STOP.has(w));
  if (!q.length) return "words";
  const t = words(title), all = [...t, ...words(company)];
  const same = (a: string, b: string) => a === b || a === `${b}s` || a === `${b}es`;
  if (!q.every(w => all.some(x => same(x, w)))) return undefined;
  for (let i = 0; i + q.length <= t.length; i++) if (q.every((w, k) => same(t[i + k], w))) return "phrase";
  return "words";
}

function hasWord(text: string, word: string): boolean {
  const w = fold(word).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${w}(?![\\p{L}\\p{N}])`, "u").test(fold(text));
}

export function focusedSearch(f: FocusFilters, profile: Profile | undefined = loadProfile(), resume = loadResume()): FocusResult {
  const d = getDb();
  const where = ["jobs.open = 1"], args: any[] = [];
  let from = "jobs";
  const fts = f.query?.trim() ? ftsQuery(f.query) : "";
  if (f.query?.trim() && !fts) return { total: 0, jobs: [], hidden: { outside: 0, interns: 0, excluded: 0, belowScore: 0, looseMatch: 0 }, places: [], capped: false };
  if (fts) { from = "jobs JOIN jobs_fts ON jobs_fts.rowid = jobs.rowid"; where.push("jobs_fts MATCH ?"); args.push(`{title company} : (${fts})`); }
  if (f.postedWithinDays != null) {
    where.push("COALESCE(jobs.posted_at, jobs.first_seen) >= ?");
    args.push(new Date(Date.now() - Math.min(Math.max(f.postedWithinDays, 1), 3650) * 86400e3).toISOString());
  }
  if (f.remote !== undefined) { where.push("jobs.remote = ?"); args.push(f.remote ? 1 : 0); }
  if (f.location && !f.locationNames?.length) { where.push("lower(jobs.location) LIKE ?"); args.push(`%${f.location.toLowerCase()}%`); }
  const rows = d.prepare(`SELECT jobs.* FROM ${from} WHERE ${where.join(" AND ")} ORDER BY COALESCE(jobs.posted_at, jobs.first_seen) DESC LIMIT ?`)
    .all(...args, CAP + 1) as Record<string, unknown>[];
  const capped = rows.length > CAP;
  const names = f.locationNames?.map(n => new RegExp(`(^|[^\\p{L}\\p{N}])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "iu"));
  const useTargets = !f.anywhere && !f.location && !f.remote;
  const places = useTargets ? targetLocations(profile) : [];
  const excluded = (profile?.targets?.excludeKeywords ?? []).filter(Boolean);
  const hidden = { outside: 0, interns: 0, excluded: 0, belowScore: 0, looseMatch: 0 };
  const out: FocusRow[] = [];
  for (const r of rows.slice(0, CAP)) {
    const j = rowToJob(r as any);
    if (names && !names.some(re => re.test(j.location))) continue;
    if (f.eu && !isEuLocation(j.location)) continue; // an opt-in narrowing filter, like Remote: nothing to offer back
    const tm = f.query?.trim() ? titleMatch(f.query, j.title, j.company) : "words";
    if (!tm) { hidden.looseMatch++; continue; }
    if (!f.includeInterns && INTERN.test(j.title)) { hidden.interns++; continue; }
    if (excluded.some(k => hasWord(j.title, k))) { hidden.excluded++; continue; }
    if (useTargets && places.length && placeFit(j, profile, resume) === "outside") { hidden.outside++; continue; }
    const score = scoreJob(j, profile, resume).score;
    if (f.minScore && score < f.minScore) { hidden.belowScore++; continue; }
    out.push({ ...j, score, ...(tm === "phrase" ? { titleMatch: "phrase" as const } : {}), ...(aboveTargetLevel(j.title, profile, resume) ? { aboveLevel: true as const } : {}) });
  }
  const posted = (j: Job) => j.postedAt || j.firstSeen || "";
  const sort = f.sort ?? "best";
  out.sort((a, b) => sort === "recent" ? posted(b).localeCompare(posted(a))
    : sort === "score" ? b.score - a.score || posted(b).localeCompare(posted(a))
    // best: the query as a phrase in the title first, then in-level before above-level, then match score, then newest
    : Number(!!b.titleMatch) - Number(!!a.titleMatch) || Number(!!a.aboveLevel) - Number(!!b.aboveLevel) || b.score - a.score || posted(b).localeCompare(posted(a)));
  const limit = Math.min(Math.max(Math.trunc(f.limit ?? 25), 1), 200), offset = Math.max(Math.trunc(f.offset ?? 0), 0);
  return { total: out.length, jobs: out.slice(offset, offset + limit), hidden, places, capped };
}
