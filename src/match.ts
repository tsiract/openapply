import { listApplications, searchJobs } from "./db.js";
import { companyKeys, fold, sameCompany } from "./prior.js";
import { loadProfile, loadResume } from "./profile.js";
import { targetLocations } from "./regions.js";
import { postingAge } from "./age.js";
import type { ApplicationStatus, Job, MatchResult, Profile, Resume } from "./types.js";

const STOP = new Set(("a an and are as at be by for from has have in is it of on or our that the their this to we with you your will " +
  "can all any not but if more most other such than then them they who what when where which while about across into over per via " +
  "experience work working team teams role company years year strong ability skills including etc using use new help build building " +
  "looking join us job position candidate responsibilities requirements qualifications benefits equal opportunity employer").split(" "));

/**
 * Tools named after ordinary words. As a resume skill one counts only when the posting names it ("notes in Reflect"),
 * never for the plain word ("pay should reflect"). Letters only, lowercase.
 */
const WORD_SKILLS = new Set(("reflect notion linear slack excel word sheets docs office teams outlook pages numbers keynote mail " +
  "go rust swift ruby dart julia spark react express flask mode segment amplitude looker sigma hex coda monday craft things bear " +
  "obsidian arc cursor copilot gemini codex grok expo stripe clerk granola dia loom zoom gather framer make render bubble vault " +
  "snowflake gong outreach apollo clay close front drift intercom lattice rippling gusto ramp mercury plaid chime square atlas " +
  "compass beacon signal telegram discord superhuman grain otter fathom bard").split(" "));

/** The usual casing of common skills, for keywords the user typed in lowercase. */
const CASING: Record<string, string> = Object.fromEntries(("AI LLM LLMs TypeScript JavaScript Python Docker Next.js SQL API APIs GTM CRM " +
  "ChatGPT Codex Stripe React Node.js AWS GCP iOS").split(" ").map(w => [w.toLowerCase(), w]));

const stem = (w: string) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);
/**
 * Ordinary words that are not skills at all. A resume skill or bullet term that is one never counts (named or not);
 * it counts only as a profile keyword the user typed. Stemmed as `tokens` gives them.
 */
const NOT_SKILLS = new Set("customer customers team teams product products growth sales data design strategy operations startup startups"
  .split(" ").map(stem));

const tokens = (s: string) => (s.toLowerCase().match(/[a-z0-9][a-z0-9+#.]*[a-z0-9+#]|[a-z0-9]/g) ?? []).map(stem);
const sig = (s: string) => tokens(s).filter(t => !STOP.has(t) && t.length > 1);
/** Seniority is scored on its own, so level words do not count as title words. */
const LEVEL_WORDS = new Set(["senior", "sr", "staff", "principal", "lead", "junior", "jr", "i", "ii", "iii", "iv"]);
const titleSig = (s: string) => sig(s).filter(t => !LEVEL_WORDS.has(t));
/** Entry-level sales seats: "Business Development Representative" is not a "Business Development" target. */
const SALES_SEAT = /\b(representative|bdr|sdr|development rep)\b/i;
/** Junior or volume sales seats too: an "SMB" segment, or a sales title numbered "I"/"II"/"1"/"2" ("Executive II, Retention").
 *  Outside sales a number is only a level ("Software Engineer II"). */
const SALES_TITLE = /\b(sales|business development|account (executive|manager))\b/i;
const LEVEL_SUFFIX = /\s(?:I{1,2}|[12])(?=\s*(?:$|[,(]|[-–—]))/;
const seatMarks = (title: string) => [SALES_SEAT.test(title) && "rep", /\bsmb\b/i.test(title) && "smb",
  SALES_TITLE.test(title) && LEVEL_SUFFIX.test(title) && "level"].filter(Boolean);
/** Other engineering disciplines: "Mechanical Design Engineer" is not a "Design Engineer" target (tokens as `tokens` gives them). */
const DISCIPLINES = new Set(("mechanical electrical hardware civil structural rf analog asic pcb process manufacturing chemical industrial " +
  "packaging thermal").split(" "));
/** Pipeline postings, not real openings: Search keeps them, Matches leaves them out. */
const NOT_OPENING = /\b(future opportunit(y|ies)|talent pool|general application|evergreen)\b/i;

/** Everything about the user that scoring needs, computed once per profile/resume object. */
interface Ctx {
  titles: string[][];           // tokenized target titles
  titleSrc: string[];           // the same titles as written
  titlesInferred: boolean;
  keywords: Array<{ phrase: string; toks: string[]; named?: boolean; label: string }>;   // explicit: targets.keywords + skills; named: see WORD_SKILLS
  bulletTerms: string[];        // significant terms from resume bullets
  locations: string[];
  remoteOk: boolean;
  seniority: number[];
  seniorityInferred: boolean;   // taken from level words in the titles, not set by the user
  excludeCompanies: string[];
  excludeKeywords: string[];
  minSalary?: number;
  userYears?: number;           // whole years from the resume's earliest start to now
}

/** Stored profiles may hold a bare string (or null) where a list belongs. */
const list = (v: unknown): string[] => (Array.isArray(v) ? v : typeof v === "string" && v ? [v] : []);

function buildCtx(profile?: Profile, resume?: Resume): Ctx {
  const t = profile?.targets ?? {};
  let titleSrc = list(t.titles);
  const inferred = !titleSrc.some(x => titleSig(x).length) && !!resume;
  if (inferred) titleSrc = (resume!.experience ?? []).slice(0, 2).map(e => e.title ?? "");
  titleSrc = titleSrc.filter(x => titleSig(x).length);
  const titles = titleSrc.map(titleSig);

  const explicit = new Map<string, { named: boolean; label: string }>();   // named: a resume skill that must be named, see WORD_SKILLS
  const own = list(t.keywords).length;
  for (const [i, k] of [...list(t.keywords), ...list(resume?.skills)].entries()) {
    const written = k.replace(/\s*\(.*\)\s*/g, " ").trim();
    const phrase = written.toLowerCase();
    if (i >= own && tokens(phrase).every(w => NOT_SKILLS.has(w))) continue;
    // Reasons show the user's own casing ("TypeScript"); a keyword typed in lowercase gets the usual one when known.
    const label = /\p{Lu}/u.test(written) ? written : CASING[phrase] ?? written;
    if (phrase && phrase.length < 40 && !explicit.has(phrase)) explicit.set(phrase, { named: i >= own && WORD_SKILLS.has(phrase), label });
  }
  const keywords = [...explicit].map(([phrase, k]) => ({ phrase, toks: tokens(phrase), ...k })).filter(k => k.toks.length);

  const freq = new Map<string, number>();
  for (const e of resume?.experience ?? []) for (const b of e.bullets ?? []) for (const w of sig(b)) {
    if (!/^\d/.test(w) && w.length > 3 && !NOT_SKILLS.has(w)) freq.set(w, (freq.get(w) ?? 0) + 1);
  }
  const known = new Set(keywords.flatMap(k => k.toks));
  const bulletTerms = [...freq].filter(([w]) => !known.has(w)).sort((a, b) => b[1] - a[1]).slice(0, 40).map(([w]) => w);

  let seniority = list(t.seniority).map(levelOf).filter((n): n is number => n !== undefined);
  const seniorityInferred = !seniority.length;
  if (seniorityInferred) {
    // "Senior Software Engineer" as a target means senior; an unmarked target title counts as the default level.
    const lv = titleSrc.map(x => levelOf(sig(x).filter(w => LEVEL_WORDS.has(w)).join(" ")));
    if (lv.some(n => n !== undefined)) seniority = [...new Set(lv.map(n => n ?? 2))];
  }

  const starts = (resume?.experience ?? []).map(e => Number(/\b(?:19|20)\d{2}\b/.exec(e.start ?? "")?.[0])).filter(n => n > 0);
  const userYears = starts.length ? Math.max(0, new Date().getFullYear() - Math.min(...starts)) : undefined;

  let locations = targetLocations(profile).map(l => l.toLowerCase());
  if (!locations.length && profile?.location) locations = [profile.location.split(",")[0].trim().toLowerCase()];
  return {
    titles, titleSrc, titlesInferred: inferred, keywords, bulletTerms, locations,
    remoteOk: t.remoteOk ?? true,
    seniority, seniorityInferred,
    excludeCompanies: list(t.excludeCompanies).map(c => c.toLowerCase()),
    excludeKeywords: list(t.excludeKeywords).map(c => c.toLowerCase()),
    minSalary: t.minSalary, userYears,
  };
}

let last: { profile?: Profile; resume?: Resume; ctx: Ctx } | undefined;

/** listMatches scores thousands of jobs against the same profile; build the context once. */
function ctxFor(profile?: Profile, resume?: Resume): Ctx {
  if (!last || last.profile !== profile || last.resume !== resume) last = { profile, resume, ctx: buildCtx(profile, resume) };
  return last.ctx;
}

/** 1 intern/junior ... 5 director+, the highest one in the title ("Senior Director" is 5). 2 is the default for an unmarked title. */
function levelOf(s: string): number | undefined {
  // "Member of Technical Staff" is a job name (any level), not the Staff level
  const x = s.toLowerCase().replace(/\bmember of (?:the )?technical staff\b/g, "");
  if (/\b(director|head|vp|vice president|chief|cto|ceo|coo)\b/.test(x)) return 5;
  if (/\b(staff|principal|lead)\b/.test(x)) return 4;
  if (/\b(senior|sr)\b/.test(x)) return 3;
  if (/\b(mid|mid-level|intermediate)\b/.test(x)) return 2;
  if (/\b(junior|jr|entry|graduate|new grad|associate)\b/.test(x)) return 1;
  if (/\b(intern|internship|trainee|apprentice)\b/.test(x)) return 0;
  // "Manager" is a job name as often as a level: it counts only when nothing else sets one.
  if (/\bmanager\b/.test(x)) return 4;
  return undefined;
}

/** Does the title state a level above the highest one the user targets (set in the profile or read from target titles)? */
export function aboveTargetLevel(title: string, profile?: Profile, resume?: Resume): boolean {
  const c = ctxFor(profile, resume);
  const jl = levelOf(title);
  return c.seniority.length > 0 && jl !== undefined && jl > Math.max(...c.seniority);
}

const hasWord = (hay: string, needle: string) =>
  new RegExp(`(^|[^a-z0-9])${needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`).test(hay);

/** Names one metro goes by; a target matching any of them matches all of them. */
const METROS = [
  ["new york", "nyc", "new york city", "brooklyn", "manhattan"],
  ["san francisco", "sf", "bay area"],
  ["los angeles", "la"],
];

/** Does the job location name the target place, as whole words or through a metro alias? */
const placeIn = (loc: string, target: string) =>
  (METROS.find(g => g.includes(target)) ?? [target]).some(name => hasWord(loc, name));

const nameWords = (n: string) => fold(n).replace(/&/g, " and ").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** "Meta" excludes "Meta" and "Meta Platforms Inc", not "Metabase": the same company, or its name's leading whole words. */
const isCompany = (company: string, excluded: string) => {
  if (sameCompany(company, excluded)) return true;
  const ex = nameWords(excluded), co = nameWords(company);
  return ex.length > 0 && ex.every((w, i) => co[i] === w);
};

/** The largest "8+ years", "5 or more years", "at least 6 years", "minimum of 7 years" or "5-7 years" the posting asks for. */
function yearsAsked(text: string): number | undefined {
  const re = /(\w+\s+)?(?:(\d{1,2})\s*\+\s*years|(\d{1,2})\s+or\s+more\s+years|(?:at least|minimum of|a minimum of)\s+(\d{1,2})\+?\s+years|(\d{1,2})\s*(?:-|–|to)\s*\d{1,2}\+?\s+years)/g;
  let best: number | undefined;
  for (const m of text.matchAll(re)) {
    if (/^(for|over|past|than|since|nearly|almost)\s/.test(m[1] ?? "")) continue;   // "for 10+ years we have": about the company
    const n = Number(m[2] ?? m[3] ?? m[4] ?? m[5]);
    if (n > 0 && n <= 25 && (best === undefined || n > best)) best = n;
  }
  return best;
}

const money = (n: number) => `$${Math.round(n / 1000)}k`;

const US = /\b(us|u\.s\.|usa|united states|americas?|north america)\b/;
/** "Anywhere" fits only when no other region narrows it ("Anywhere in Latin America" does not). */
const ANYWHERE = /\b(anywhere|worldwide|global|earth)\b/;
const ABROAD = /\b(uk|united kingdom|england|london|emea|europe|european|eu|cet|cest|gmt|germany|berlin|munich|france|paris|spain|madrid|barcelona|portugal|lisbon|italy|netherlands|amsterdam|ireland|dublin|poland|warsaw|sweden|stockholm|norway|denmark|finland|switzerland|zurich|austria|belgium|czech|romania|ukraine|israel|tel aviv|india|bangalore|bengaluru|hyderabad|pune|delhi|apac|asia|singapore|japan|tokyo|korea|seoul|china|hong kong|taiwan|philippines|vietnam|indonesia|australia|sydney|melbourne|brisbane|new zealand|oceania|anz|latam|latin america|south america|central america|brazil|argentina|mexico|colombia|chile|peru|canada|toronto|vancouver|montreal|africa|nigeria|kenya|egypt|south africa|dubai|uae|turkey|macedonia|serbia|croatia|greece|estonia|lithuania|latvia|bulgaria|hungary|pakistan|bangladesh)\b/;

/** For remote roles: can the user work from where the role allows? */
function remoteRegion(loc: string, c: Ctx): "fits" | "outside" | "unknown" {
  const abroadTargets = c.locations.filter(l => ABROAD.test(l));
  if (abroadTargets.some(l => placeIn(loc, l))) return "fits";
  const us = US.test(loc.replace(/\b(latin|south|central) americas?\b/g, " "));
  if (us || (ANYWHERE.test(loc) && !ABROAD.test(loc)) || c.locations.some(l => l !== "remote" && placeIn(loc, l))) return "fits";
  if (ABROAD.test(loc)) return "outside";
  return "unknown";
}

/**
 * Whether a job sits in the user's target places, read the way scoring reads location: a target place named in its
 * location, or remote in a region the user can work from (when remote is OK). "none" when the profile names no place.
 */
export function placeFit(job: Pick<Job, "location" | "remote">, profile: Profile | undefined, resume?: Resume): "target" | "remote" | "outside" | "none" {
  const c = ctxFor(profile, resume);
  if (!c.locations.length) return "none";
  const loc = job.location.toLowerCase();
  if (c.locations.some(l => l !== "remote" && placeIn(loc, l))) return "target";
  const remoteOk = c.remoteOk || c.locations.includes("remote");
  if ((job.remote || /\bremote\b/.test(loc)) && remoteOk && remoteRegion(loc, c) !== "outside") return "remote";
  return "outside";
}

/** The word capitalized mid-sentence ("notes in Reflect, ..."), not the verb or a sentence-initial "Reflect on". */
function namedIn(text: string, word: string): boolean {
  for (const m of text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${word}(?![\\p{L}\\p{N}])`, "giu"))) {
    if (/\p{Lu}/u.test(m[0][0]) && /[\p{L}\p{N},;)]\s+$/u.test(text.slice(Math.max(0, m.index! - 3), m.index))) return true;
  }
  return false;
}

export function scoreJob(job: Job, profile: Profile | undefined, resume: Resume | undefined): MatchResult {
  const c = ctxFor(profile, resume);
  const reasons: string[] = [];
  const titleLow = job.title.toLowerCase();
  const textLow = `${job.title} ${job.department ?? ""} ${job.description}`.toLowerCase();

  // hard exclusions
  const co = c.excludeCompanies.find(x => isCompany(job.company, x));
  if (co) return { job, score: 0, reasons: [`Excluded company: ${co}`] };
  const kw = c.excludeKeywords.find(x => hasWord(textLow, x));
  if (kw) return { job, score: 0, reasons: [`Contains excluded keyword: ${kw}`] };

  let score = 0;

  // title (40)
  const jt = new Set(titleSig(job.title));
  let bestTitle = 0;
  let bestTitleToks: string[] = [];
  const jtList = titleSig(job.title);
  const jtSeq = jtList.join(" ");
  const seat = seatMarks(job.title);
  for (const [i, tt] of c.titles.entries()) {
    if (seat.some(x => !seatMarks(c.titleSrc[i]).includes(x))) continue;
    // A discipline word right before the matched words or among them, which the target does not name, is another job.
    const at = jtList.flatMap((w, k) => (tt.includes(w) ? [k] : []));
    if (at.length && jtList.slice(Math.max(0, at[0] - 1), at[at.length - 1] + 1).some(w => DISCIPLINES.has(w) && !tt.includes(w))) continue;
    let frac = tt.filter(w => jt.has(w)).length / tt.length;
    // All words but not in order ("Product Security Engineer" for "product engineer"): partial credit.
    if (frac === 1 && tt.length > 1 && !` ${jtSeq} `.includes(` ${tt.join(" ")} `)) frac = 0.75;
    if (frac > bestTitle) { bestTitle = frac; bestTitleToks = tt; }
  }
  if (bestTitle > 0) {
    const w = c.titlesInferred ? 24 : 40;
    score += w * (bestTitle === 1 ? 1 : bestTitle * bestTitle * 0.8);
    reasons.push(bestTitle === 1
      ? `Title matches ${c.titlesInferred ? "your recent role" : "a target title"} (${bestTitleToks.join(" ")})`
      : `Title partly matches (${Math.round(bestTitle * 100)}% of "${bestTitleToks.join(" ")}")`);
  } else if (c.titles.length) reasons.push("Title does not match your targets");

  // keywords (35): explicit keywords and skills count fully, resume bullet terms count a third
  if (c.keywords.length || c.bulletTerms.length) {
    const body = new Set(tokens(textLow));
    const titleToks = new Set(tokens(titleLow));
    let matched = 0;
    const hits: string[] = [];
    for (const k of c.keywords) {
      const ok = k.named ? namedIn(job.description, k.phrase) : k.toks.length === 1 ? body.has(k.toks[0]) : textLow.includes(k.phrase);
      if (!ok) continue;
      matched += k.toks.every(t => titleToks.has(t)) ? 1.6 : 1;
      hits.push(k.label);
    }
    let bulletHits = 0;
    for (const w of c.bulletTerms) if (body.has(w)) bulletHits++;
    matched += bulletHits * 0.35;
    const denom = Math.min(Math.max(c.keywords.length, 4), 9);
    score += 35 * Math.min(1, matched / denom);
    if (hits.length) reasons.push(`Mentions ${hits.slice(0, 6).join(", ")}${hits.length > 6 ? ` and ${hits.length - 6} more` : ""}`);
    else if (bulletHits >= 3) reasons.push(`Shares ${bulletHits} terms with your resume bullets`);
  }

  // location (15, -30 when clearly outside the user's targets)
  const loc = job.location.toLowerCase();
  const locHit = c.locations.find(l => l !== "remote" && placeIn(loc, l));
  const region = remoteRegion(loc, c);
  // Some boards flag an office role remote (Ashby isRemote on "San Francisco"): one place named and no word of
  // remote work in the posting earns no remote points, and no penalty either, since the stored text may be cut short.
  const onePlace = region === "unknown" && !!job.location.trim() && !/;|\||\bor\b/i.test(job.location)
    && !/\b(remote|distributed|work from home|wfh)\b/i.test(`${job.title} ${job.location} ${job.description}`);
  if (locHit) { score += 15; reasons.push(`Location matches ${locHit}`); }
  else if (job.remote && onePlace) reasons.push(`Board marks it remote, but the posting names only ${job.location}`);
  else if (job.remote && c.remoteOk && region !== "outside") {
    score += region === "fits" ? 15 : 9;
    reasons.push(region === "fits" ? "Remote in a region you can work from" : "Remote (region not stated)");
  } else if (!c.locations.length && !job.remote) score += 7;
  else if (job.remote && region === "outside") { score -= 30; reasons.push(`Remote only in ${job.location}`); }
  else if (job.remote) reasons.push("Remote, but you prefer on-site");
  else { score -= 30; reasons.push(`Location (${job.location || "unspecified"}) is outside your targets`); }

  // seniority (-15..+5)
  const jl = levelOf(job.title);
  // Seniority read from the target titles only marks down titles that state a level.
  if (c.seniority.length && !(c.seniorityInferred && jl === undefined)) {
    const level = jl ?? 2;
    const dist = Math.min(...c.seniority.map(s => Math.abs(s - level)));
    if (dist === 0) { score += 5; if (jl !== undefined) reasons.push("Seniority fits"); }
    else { score -= Math.min(15, dist * 7); reasons.push(`Seniority mismatch (${job.title})`); }
  }

  // experience asked for (0..-20): only marks down, never adds
  if (c.userYears !== undefined) {
    const asked = yearsAsked(textLow);
    const gap = asked === undefined ? 0 : asked - c.userYears;
    if (gap >= 3) { score -= Math.min(20, gap * 3); reasons.push(`Asks for ${asked}+ years, your resume shows about ${c.userYears}`); }
  }

  // salary floor
  if (c.minSalary) {
    const top = job.salaryMax ?? job.salaryMin;
    if (top && top < c.minSalary) { score -= 20; reasons.push(`Pays up to ${money(top)}, below your ${money(c.minSalary)} floor`); }
    else if (top) { score += 5; reasons.push(`Pays up to ${money(top)}`); }
  }

  // recency (10)
  const age = postingAge({ postedAt: job.postedAt, firstSeen: job.firstSeen }); // the age alone: scoring is not about the board
  if (age.days !== undefined) {
    const days = age.days;
    const pts = days <= 3 ? 10 : days <= 7 ? 8 : days <= 14 ? 6 : days <= 30 ? 4 : days <= 60 ? 2 : 0;
    score += pts;
    if (days <= 7) reasons.push(`Posted ${Math.max(0, Math.round(days))} day${Math.round(days) === 1 ? "" : "s"} ago`);
    // Old postings are often filled: -5 once age.ts calls them stale (past 60 days), -10 past 120. Search sorts the same
    // stale postings lower (search.ts STALE_WEIGHT) and every view notes them.
    if (age.stale) {
      score -= days > 120 ? 10 : 5;
      const months = Math.floor(days / 30);
      reasons.push(`Posted ${months} month${months === 1 ? "" : "s"} ago`);
    }
  }

  return { job, score: Math.max(0, Math.min(100, Math.round(score))), reasons };
}

/** Candidate pool: per target title / top keyword, the 200 best text matches plus the 200 newest, merged.
 *  The newest page lets a posting from today in through a crowd of older rows that rank higher on text.
 *  Falls back to recent open jobs. */
function candidates(c: Ctx, profile: Profile | undefined, opts: { postedWithinDays?: number; query?: string }): Job[] {
  const byId = new Map<string, Job>();
  const add = (jobs: Job[]) => { for (const j of jobs) byId.set(j.id, j); };
  const days = opts.postedWithinDays;
  const both = (query: string) => {
    add(searchJobs({ query, postedWithinDays: days, limit: 200 }).jobs);
    add(searchJobs({ query, postedWithinDays: days, limit: 200, sort: "recent" }).jobs);
  };
  if (opts.query) {
    both(opts.query);
    return [...byId.values()];
  }
  const queries = [
    ...(profile?.targets?.titles ?? []).slice(0, 8),
    ...(profile?.targets?.keywords ?? []).slice(0, 4),
  ];
  for (const q of queries) both(q);
  if (!queries.length) {
    for (let offset = 0; offset < 600; offset += 200) {
      const page = searchJobs({ postedWithinDays: days, limit: 200, offset }).jobs;
      add(page);
      if (page.length < 200) break;
    }
  }
  return [...byId.values()];
}

const norm = (s: string) => fold(s).replace(/[^\p{L}\p{N}]+/gu, " ").trim();

type Listed = MatchResult & { duplicates?: number; alsoOn?: string };
/** A board that relists other companies' roles: "Form3 (via Otta)". */
const VIA = /\(via [^)]*\)/i;
const boardOf = (j: Job) => `${j.ats}:${j.boardSlug.toLowerCase()}`;

/** One row per posting: the same company, title and location posted under several ids (or board-slug cases, or on an
 *  aggregator and the company's own board) keeps the company's own board over an aggregator, then the best score, then
 *  the newest, and counts the others in `duplicates`; `alsoOn` names how many other boards carry it. Input is already
 *  sorted; a group keeps the place of its best row. */
function collapse(ms: MatchResult[]): Listed[] {
  const groups = new Map<string, MatchResult[]>();
  for (const m of ms) {
    const key = [companyKeys(m.job.company)[0] ?? norm(m.job.company), norm(m.job.title), norm(m.job.location)].join("|");
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  return [...groups.values()].map(g => {
    const keep = g.find(m => !VIA.test(m.job.company)) ?? g[0];
    const boards = new Set(g.map(m => boardOf(m.job)).filter(b => b !== boardOf(keep.job))).size;
    return { ...keep, ...(g.length > 1 ? { duplicates: g.length - 1 } : {}),
      ...(boards ? { alsoOn: `Also on ${boards} other board${boards === 1 ? "" : "s"}` } : {}) };
  });
}

/** Statuses that mean the user already acted on the role: match lists leave these out unless asked. */
export const ACTED: ApplicationStatus[] = ["submitted", "interview", "offer", "rejected", "withdrawn", "ghosted"];

/** A withdrawal recorded because the posting closed (Pipeline's Withdraw on a saved or drafted row): says nothing about the company. */
export const POSTING_CLOSED = "posting closed";
const closedPosting = (notes?: string) => (notes ?? "").split("\n").some(l => l.replace(/^\d{4}-\d{2}-\d{2}:\s*/, "") === POSTING_CLOSED);

/** What the withdrawal rule left out of one list: how many roles, at which companies. */
export interface WithdrawnHidden { count: number; companies: string[] }

/** `showActed`, when given, drops roles whose application has an ACTED status not in that list (before the limit).
 *  Unless it keeps "withdrawn", a withdrawal also drops the company's other roles (a withdrawal means "not this
 *  company"), except companies listed in targets.allowCompanies and withdrawals because the posting closed.
 *  `showWithdrawn` turns that company rule off for one list; `hiddenOut` receives what it left out. A rejection
 *  hides only its own role. */
export function listMatches(opts: { limit?: number; postedWithinDays?: number; minScore?: number; query?: string; remote?: boolean; showActed?: ApplicationStatus[]; showWithdrawn?: boolean; hiddenOut?: WithdrawnHidden } = {}): Listed[] {
  const profile = loadProfile();
  const resume = loadResume();
  const c = ctxFor(profile, resume);
  const minScore = opts.minScore ?? 25;
  const keep = opts.showActed;
  const apps = keep ? listApplications() : [];
  const hidden = new Set(apps.filter(a => ACTED.includes(a.status) && !keep!.includes(a.status)).map(a => a.jobId));
  const allowed = profile?.targets?.allowCompanies ?? [];
  const gone = keep && !keep.includes("withdrawn")
    ? apps.filter(a => a.status === "withdrawn" && a.job && !closedPosting(a.notes) && !allowed.some(x => sameCompany(a.job!.company, x))).map(a => a.job!.company) : [];
  const out = opts.hiddenOut;
  if (out) { out.count = 0; out.companies = []; }
  return collapse(candidates(c, profile, opts)
    .map(j => scoreJob(j, profile, resume))
    .filter(m => m.score >= minScore && m.score > 0 && (!opts.remote || m.job.remote) && !NOT_OPENING.test(m.job.title))
    .sort((a, b) => b.score - a.score || (b.job.postedAt ?? "").localeCompare(a.job.postedAt ?? "")))
    .filter(m => {
      if (hidden.has(m.job.id)) return false;
      const g = gone.find(x => sameCompany(m.job.company, x));
      if (g === undefined) return true;
      if (out) { out.count++; if (!out.companies.includes(g)) out.companies.push(g); }
      return !!opts.showWithdrawn;
    })
    .slice(0, opts.limit ?? 25);
}

