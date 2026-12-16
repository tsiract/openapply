import type { Profile } from "./types.js";

/**
 * Country/region presets behind the profile's region checkboxes (targets.regions).
 *
 * A posting is placed by the free text in its location field ("Berlin, Germany", "Remote (EMEA)"), so a region
 * expands to the country names and the region words (EMEA, APAC, EU) that locations use. Checking "Europe" is the
 * same as typing every European country into targets.locations, plus "europe"/"emea"/"eu" for posts that name no
 * single country. Terms are lowercase; matching (match.ts placeIn) is whole-word, so "us" does not match "Belarus".
 */
export interface RegionPreset { key: string; label: string; terms: string[] }

export const REGION_PRESETS: RegionPreset[] = [
  { key: "europe", label: "Europe", terms: [
    "europe", "european", "eu", "eea", "emea",
    "albania", "andorra", "austria", "belarus", "belgium", "bosnia", "bosnia and herzegovina", "bulgaria", "croatia",
    "cyprus", "czech republic", "czechia", "denmark", "estonia", "finland", "france", "germany", "greece", "hungary",
    "iceland", "ireland", "italy", "kosovo", "latvia", "liechtenstein", "lithuania", "luxembourg", "malta", "moldova",
    "monaco", "montenegro", "netherlands", "north macedonia", "macedonia", "norway", "poland", "portugal", "romania",
    "serbia", "slovakia", "slovenia", "spain", "sweden", "switzerland", "ukraine", "united kingdom", "uk", "england",
    "scotland", "wales", "northern ireland",
  ] },
  { key: "north-america", label: "North America", terms: [
    "north america", "united states", "usa", "u.s.", "us", "canada", "mexico",
  ] },
  { key: "latin-america", label: "Latin America", terms: [
    "latam", "latin america", "south america", "central america",
    "argentina", "bolivia", "brazil", "chile", "colombia", "costa rica", "cuba", "dominican republic", "ecuador",
    "el salvador", "guatemala", "honduras", "nicaragua", "panama", "paraguay", "peru", "uruguay", "venezuela", "puerto rico",
  ] },
  { key: "asean", label: "Southeast Asia (ASEAN)", terms: [
    "asean", "southeast asia", "south east asia",
    "brunei", "cambodia", "indonesia", "laos", "malaysia", "myanmar", "philippines", "singapore", "thailand", "vietnam",
  ] },
  { key: "asia", label: "Asia (East & South)", terms: [
    "asia", "apac", "east asia", "south asia",
    "bangladesh", "china", "hong kong", "india", "japan", "mongolia", "nepal", "pakistan", "south korea", "korea",
    "sri lanka", "taiwan",
  ] },
  { key: "middle-east", label: "Middle East", terms: [
    "middle east", "mena",
    "bahrain", "egypt", "iran", "iraq", "israel", "jordan", "kuwait", "lebanon", "oman", "qatar", "saudi arabia",
    "turkey", "united arab emirates", "uae", "yemen",
  ] },
  { key: "africa", label: "Africa", terms: [
    "africa",
    "algeria", "angola", "benin", "botswana", "burkina faso", "cameroon", "ethiopia", "ghana", "ivory coast", "kenya",
    "libya", "madagascar", "malawi", "mali", "morocco", "mozambique", "namibia", "nigeria", "rwanda", "senegal",
    "south africa", "sudan", "tanzania", "tunisia", "uganda", "zambia", "zimbabwe",
  ] },
  { key: "oceania", label: "Oceania (ANZ)", terms: [
    "oceania", "anz", "australia", "new zealand", "fiji", "papua new guinea",
  ] },
];

/** The location words for a set of region keys, in preset order; unknown keys are ignored. */
export function expandRegions(keys: readonly string[] | undefined): string[] {
  if (!keys?.length) return [];
  const want = new Set(keys);
  return REGION_PRESETS.filter(r => want.has(r.key)).flatMap(r => r.terms);
}

/** Stored profiles may hold a bare string (or null) where a list belongs. */
const asList = (v: unknown): string[] => (Array.isArray(v) ? v : typeof v === "string" && v ? [v] : []);

/**
 * The user's target places: the locations they typed, plus every country a checked region expands to. All the
 * geography readers (match scoring, the Focus list, search's place reading, company intel) go through this so a
 * region selection behaves the same everywhere.
 */
export function targetLocations(profile?: Profile): string[] {
  const t = profile?.targets;
  return [...asList(t?.locations), ...expandRegions(asList(t?.regions))];
}
