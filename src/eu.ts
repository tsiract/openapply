import type { Job } from "./types.js";

/**
 * firstseen.eu's value-add, derived from the boards OpenApply already crawls.
 *
 * firstseen reads the same employer Greenhouse/Lever/Ashby boards OpenApply syncs; what it adds is a reading of each
 * posting — an EU/EEA focus (Switzerland, Norway and Iceland included) plus visa-sponsorship and seniority tags. This
 * module computes those from a posting's own location and text, so nothing new is fetched or scraped.
 */

/** Lowercase with accents folded away: "Zürich" and "zurich" compare equal. Kept local so db.ts can import this. */
const fold = (s: string): string => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Country (and union) names of the EU, the EEA and Switzerland, folded for comparison. */
const COUNTRIES = new Set([
  "austria", "belgium", "bulgaria", "croatia", "cyprus", "czechia", "czech republic", "denmark",
  "estonia", "finland", "france", "germany", "greece", "hungary", "ireland", "italy", "latvia",
  "lithuania", "luxembourg", "malta", "netherlands", "holland", "poland", "portugal", "romania",
  "slovakia", "slovenia", "spain", "sweden",
  "norway", "iceland", "liechtenstein", "switzerland",
  "europe", "european union", "eu", "eea",
]);

/** ISO 3166 alpha-2 codes for the same countries. Matched only uppercase, so "IN"/"IT"/"IS" as words never trigger. */
const CODES = new Set([
  "at", "be", "bg", "hr", "cy", "cz", "dk", "ee", "fi", "fr", "de", "gr", "hu", "ie", "it", "lv",
  "lt", "lu", "mt", "nl", "pl", "pt", "ro", "sk", "si", "es", "se", "no", "is", "li", "ch",
]);

/**
 * Whether a posting's location names an EU/EEA country, Switzerland, Norway or Iceland (or Europe itself).
 * Matches whole country names and uppercase ISO codes ("Berlin, DE"); a bare city with no country ("Berlin") is
 * not tagged, to keep US cities that share European names from slipping in.
 */
export function isEuLocation(location: string | undefined): boolean {
  if (!location) return false;
  const words = fold(location).split(/[^a-z0-9]+/).filter(Boolean);
  if (words.some(w => COUNTRIES.has(w))) return true;
  if (/\b(czech republic|european union)\b/.test(fold(location))) return true;
  return location.split(/[^A-Za-z0-9]+/).some(t => t.length === 2 && t === t.toUpperCase() && CODES.has(t.toLowerCase()));
}

export type Seniority = "intern" | "junior" | "senior" | "lead" | "director" | "executive";

const LEVEL_RULES: Array<[Seniority, RegExp]> = [
  ["intern", /\b(interns?hip|intern|co-?op|apprentice(ship)?|werkstudent|working student|stagiaire|alternance|trainee|summer analyst|placement student)\b/i],
  ["executive", /\b(chief|ceo|cto|cfo|coo|cpo|cmo|cio|founder|co-?founder|president|owner)\b/i],
  ["director", /\b(director|head of|vice president|s?vp|e?vp)\b/i],
  ["lead", /\b(lead|leader|principal|staff|architect|supervisor)\b/i],
  ["senior", /\b(senior|snr|experienced|seasoned)\b/i],
  ["junior", /\b(junior|entry[- ]level|graduate|early career|new grad|associate)\b/i],
];

/** The seniority a title names, coarsest first (an "Intern" never reads as "lead"); undefined when nothing matches. */
export function seniorityLevel(title: string | undefined): Seniority | undefined {
  if (!title) return undefined;
  return LEVEL_RULES.find(([, re]) => re.test(title))?.[0];
}

const NO_SPONSOR = [
  /\bno\s+(visa\s+)?sponsorship\b/,
  /\bsponsorship\s+(is\s+)?not\s+(available|offered|provided)\b/,
  /\b(not|unable|cannot|can ?not|can't|won't|will not|do(?:es)? not|don't)\b[^.]{0,30}\bsponsor/,
  /\bwithout\s+(visa\s+)?sponsorship\b/,
];
const YES_SPONSOR = [
  /\bvisa\s+sponsorship\b/,
  /\bsponsorship\s+(is\s+)?(available|offered|provided|possible)\b/,
  /\b(we|we'll|we will|we can|are able to|happy to|open to|willing to|able to)\s+(sponsor|providing? sponsorship)/,
  /\b(sponsor|provide|offer)s?\s+(work\s+)?visas?\b/,
  /\bvisa\s+support\b/,
];

/**
 * Whether a posting's text offers or rules out visa sponsorship: "no" when it says it will not sponsor (or asks for
 * work authorization without sponsorship), "yes" when it offers it, undefined when it says nothing either way.
 */
export function visaSponsorship(text: string | undefined): "yes" | "no" | undefined {
  if (!text) return undefined;
  const t = fold(text);
  if (NO_SPONSOR.some(re => re.test(t))) return "no";
  if (YES_SPONSOR.some(re => re.test(t))) return "yes";
  return undefined;
}

/** Distinctive function words per language, already accent-folded (see fold); English posts score zero on all of them. */
const LANGUAGE_WORDS: Array<[string, RegExp]> = [
  ["German", /\b(und|der|die|das|nicht|sind|wir|eine|bewerbung|erfahrung|kenntnisse|deutsch)\b/g],
  ["French", /\b(et|nous|vous|pour|avec|dans|rejoindre|candidature|connaissances|notre|equipe)\b/g],
  ["Spanish", /\b(para|nuestro|nuestra|equipo|puesto|buscamos|solicitamos|conocimientos)\b/g],
  ["Dutch", /\b(het|een|wij|met|voor|niet|zijn|onze|ervaring|functie|kennis)\b/g],
  ["Italian", /\b(gli|nostro|squadra|candidatura|conoscenze|cerchiamo|posizione)\b/g],
  ["Portuguese", /\b(para|nosso|nossa|equipe|vaga|candidatura|procuramos|conhecimentos)\b/g],
];

/** The posting's language when a non-English one is unmistakable (several distinctive words), else undefined. */
export function postingLanguage(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const t = " " + fold(text).replace(/[^\p{L}\s]/gu, " ").replace(/\s+/g, " ") + " ";
  let best: [string, number] = ["", 0];
  for (const [lang, re] of LANGUAGE_WORDS) {
    const n = (t.match(re) || []).length;
    if (n > best[1]) best = [lang, n];
  }
  return best[1] >= 5 ? best[0] : undefined;
}

/** The firstseen-style reading of one posting: where it is, how senior it is, and what its text says about a visa. */
export interface EuTags { eu: boolean; level?: Seniority; sponsorship?: "yes" | "no"; language?: string }

export function euTags(job: Pick<Job, "location" | "title" | "description">): EuTags {
  const level = seniorityLevel(job.title);
  const sponsorship = visaSponsorship(job.description);
  const language = postingLanguage(job.description);
  return {
    eu: isEuLocation(job.location),
    ...(level ? { level } : {}),
    ...(sponsorship ? { sponsorship } : {}),
    ...(language ? { language } : {}),
  };
}
