import { postingAge } from "./age.js";
import { aboveTargetLevel, scoreJob } from "./match.js";
import { loadProfile, loadResume } from "./profile.js";
import { targetLocations } from "./regions.js";
import type { Job, JobFilters, Profile } from "./types.js";

/** Common US metros by the names people type; the label is what the location filter searches for. */
const METROS: Array<{ label: string; names: string[] }> = [
  { label: "New York", names: ["new york", "nyc", "new york city", "manhattan", "brooklyn"] },
  { label: "San Francisco", names: ["san francisco", "sf", "bay area"] },
  { label: "Los Angeles", names: ["los angeles"] },
  ...["Seattle", "Boston", "Chicago", "Austin", "Denver", "Atlanta", "Miami"].map(c => ({ label: c, names: [c.toLowerCase()] })),
];

/** Every name of the metro a location filter names ("NYC" gives New York's names), or undefined for any other place. */
export function placeNames(location: string | undefined): string[] | undefined {
  const name = words(location ?? "").join(" ");
  return METROS.find(m => m.label.toLowerCase() === name || m.names.includes(name))?.names;
}

/** What the server read out of the query: the words it searched and the place it filtered on instead. */
export interface PlaceRead { query: string; location?: string; remote?: boolean }

const words = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** The place a run of lowercase words names: one of the user's target locations first, then a common metro. */
function placeOf(tail: string, targets: string[]): { location?: string; remote?: boolean } | undefined {
  const own = targets.find(t => words(t).join(" ") === tail);
  const name = own ? words(own).join(" ") : tail;
  if (name === "remote") return { remote: true };
  const metro = METROS.find(m => m.names.includes(name));
  if (metro) return { location: metro.label };
  return own ? { location: own.trim() } : undefined;
}

/**
 * "forward deployed engineer new york" searches "forward deployed engineer" in the New York location filter
 * (a trailing "remote" turns on the remote filter). Only the query's last one to three words count, a word must
 * be left to search, and an explicit location or remote filter wins: the query is then searched as typed.
 */
export function readPlace(f: JobFilters, profile: Profile | undefined = loadProfile()): { filters: JobFilters; interpreted?: PlaceRead } {
  if (!f.query?.trim() || f.location || f.remote !== undefined) return { filters: f };
  const raw = f.query.trim().split(/\s+/);
  const targets = targetLocations(profile);
  for (let n = Math.min(3, raw.length - 1); n >= 1; n--) {
    const place = placeOf(words(raw.slice(-n).join(" ")).join(" "), targets);
    if (!place) continue;
    let rest = raw.slice(0, -n);
    if (rest.length > 1 && /^(in|near)$/i.test(rest[rest.length - 1])) rest = rest.slice(0, -1);
    const query = rest.join(" ");
    const interpreted: PlaceRead = { query, ...place };
    return { filters: { ...f, query, ...place }, interpreted };
  }
  return { filters: f };
}

/** How much a stale posting (age.ts postingAge) keeps of its text relevance: enough to sort after fresh rows of similar
 *  relevance, never below a clearly weaker match. */
const STALE_WEIGHT = 0.9;

/** Same idea for titles above the user's level: after in-range rows of similar relevance, never filtered out. */
const ABOVE_WEIGHT = 0.9;

/** The user's "above your level" test for titles, from the profile and resume as matching reads them. */
export function levelAbove(profile: Profile | undefined = loadProfile(), resume = loadResume()): (title: string) => boolean {
  return title => aboveTargetLevel(title, profile, resume);
}

/** Relevance weights for the Search view: titles above the user's level sort later, and, when no Posted within
 *  filter is set, so do stale postings. */
export function relevanceWeight(f: JobFilters, above: (title: string) => boolean = () => false, now = Date.now()): JobFilters["rankWeight"] {
  const ageWeighs = f.postedWithinDays == null;
  return (title, posted) => (ageWeighs && postingAge({ postedAt: posted || undefined }, now).stale ? STALE_WEIGHT : 1) * (above(title) ? ABOVE_WEIGHT : 1);
}

/** The match score Matches shows, for one page of search results (profile and resume read once). */
export function matchScores(jobs: Job[]): Map<string, number> {
  const profile = loadProfile(), resume = loadResume();
  return new Map(jobs.map(j => [j.id, scoreJob(j, profile, resume).score]));
}
