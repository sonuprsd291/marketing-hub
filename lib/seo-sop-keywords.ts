/**
 * SEO SOP steps 1–3: seed keywords per service, sorting (Keep / Exclude / Hold with a reason, priority), clustering,
 * one primary keyword per page, the Action for each page and the rank-tracking group. Free data only: search volumes
 * from Keyword Planner or an uploaded file, Search Console, Google autocomplete and what a person saw on Google.
 * Pure (no server imports) so scripts/test-seo-sop-keywords.mjs can import it.
 */
import { keywordIntent } from "./keyword-research-math";
import { sumVolumes } from "./seo-number-rules";
import { sameSearch } from "./cannibalization";
import { AREA_SHORT, PART_OF, TOWNS_IN, TOWN_NAMES, TOWN_WORDS } from "./india-towns";

// ─── Vocabulary ─────────────────────────────────────────
export type SeedGroup = "service" | "segment" | "problem" | "compare" | "other";
export const SEED_GROUP_LABEL: Record<SeedGroup, string> = { service: "Service terms", segment: "Segment terms", problem: "Problem terms", compare: "Comparison & cost", other: "Other" };
export type SopIntent = "transactional" | "commercial" | "informational" | "navigational";
export const SOP_INTENT_LABEL: Record<SopIntent, string> = { transactional: "Transactional", commercial: "Commercial", informational: "Informational", navigational: "Navigational" };
export const SOP_INTENT_HELP: Record<SopIntent, string> = {
  transactional: "To buy, hire or get a quote → service, product or location page",
  commercial: "To compare options before buying → comparison, “best”, pricing or buyer’s guide",
  informational: "To understand or learn how → blog post, guide or FAQ hub",
  navigational: "A specific brand or page → Home, About, Contact",
};
export type Verdict = "pending" | "keep" | "exclude" | "hold";
export const VERDICT_LABEL: Record<Verdict, string> = { pending: "To check", keep: "Keep", exclude: "Exclude", hold: "Hold" };
export type Priority = "high" | "medium" | "low" | "hold";
export const PRIORITY_LABEL: Record<Priority, string> = { high: "High", medium: "Medium", low: "Low", hold: "Hold" };
export type ExcludeReason = "not_sold" | "different_meaning" | "brand_list" | "info_only" | "unprovable_claim" | "avoid_list" | "competitor" | "location" | "no_volume" | "other";
export const EXCLUDE_REASON_LABEL: Record<ExcludeReason, string> = {
  not_sold: "Wants something the business doesn't sell",
  different_meaning: "Google shows a different meaning",
  brand_list: "Google shows brand lists or news, not providers",
  info_only: "Pure information with no route to the service",
  unprovable_claim: "Needs a claim the business can't prove",
  avoid_list: "On the client's never-say list",
  competitor: "Names a competitor",
  location: "A location the business doesn't serve",
  no_volume: "No search volume and no Search Console impressions",
  other: "Other",
};
/** What a person saw on Google's first page (SOP step 2). Free: tagged by hand or by Claude in the browser. */
export type SerpShows = "service" | "product" | "directory" | "marketplace" | "article" | "brand_list" | "news" | "different" | "mixed";
export const SERP_SHOWS_LABEL: Record<SerpShows, string> = {
  service: "Service pages", product: "Product listings", directory: "Directories", marketplace: "Marketplaces", article: "Blogs & guides",
  brand_list: "Brand lists", news: "News", different: "A different product or meaning", mixed: "Mixed",
};
export type KeywordSource = "area" | "seed" | "research" | "gsc" | "autocomplete" | "ai" | "manual" | "rank" | "profile" | "upload";
export const SOURCE_LABEL: Record<KeywordSource, string> = { area: "Service + area", seed: "Seed", research: "Keyword Planner", gsc: "Search Console", autocomplete: "Google autocomplete", ai: "AI", manual: "Typed", rank: "Rank tracker", profile: "Business profile", upload: "Uploaded file" };
export type PageAction = "new" | "rewrite" | "improve" | "retarget" | "merge" | "keep";
export const ACTION_LABEL: Record<PageAction, string> = { new: "New", rewrite: "Rewrite", improve: "Improve", retarget: "Retarget", merge: "Merge", keep: "Keep" };
export const ACTION_HELP: Record<PageAction, string> = {
  improve: "Ranks 4–20: keep the URL and structure; add missing answers, sections, links, schema",
  rewrite: "Right keyword, but the content is wrong, thin or off-offer: keep the URL, rewrite the body around the intent",
  retarget: "Ranks for a keyword with the wrong intent: change title, H1 and body to the mapped keyword; keep the URL",
  merge: "This page goes into another: move its useful parts there, then 301 it. Only for a page with no clicks and no top-20 rankings; otherwise keep it and link it",
  new: "No page for this cluster yet: create it from a brief",
  keep: "Already in the top 3: protect it, small fixes only",
};
export type PageType = "home" | "service" | "product" | "category" | "location" | "comparison" | "blog" | "faq" | "about" | "contact" | "other";
export const PAGE_TYPE_LABEL: Record<PageType, string> = { home: "Home", service: "Service page", product: "Product page", category: "Category page", location: "Location page", comparison: "Comparison / pricing", blog: "Blog post", faq: "FAQ hub", about: "About / facts", contact: "Contact", other: "Other" };
export type PageStatus = "todo" | "brief" | "writing" | "review" | "live" | "indexed";
export const PAGE_STATUS_LABEL: Record<PageStatus, string> = { todo: "To do", brief: "Brief ready", writing: "Writing", review: "Waiting approval", live: "Live", indexed: "Indexed" };

// ─── Helpers ────────────────────────────────────────────
export const normKw = (s: string) => s.toLowerCase().replace(/[“”"'’`]/g, "").replace(/[^\p{L}\p{M}\p{N}&+ -]+/gu, " ").replace(/\s+/g, " ").trim();
/** Lines or commas → clean, unique list. A comma inside a number (₹1,200) does not split. */
export const splitList = (raw: string | null | undefined, max = 50) => [...new Set(String(raw ?? "").split(/[\n;]|(?<!\d),|,(?!\d)/).map((s) => s.trim()).filter(Boolean))].slice(0, max);
/** One entry per line, nothing else: "250, 330, 500, 750 ml" stays whole. */
export const splitLines = (raw: string | null | undefined, max = 50) => [...new Set(String(raw ?? "").split("\n").map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean))].slice(0, max);
/** A line that lists several things ("hotels, cafes"). A comma inside a number (1,200) doesn't count. */
export const isList = (s: string) => /;|(?<!\d),|,(?!\d)/.test(s);
/** Facts, one per line, semicolon or sentence, so a list of sizes stays with its sentence. */
export const factLines = (raw: string | null | undefined, max = 12) => [...new Set(String(raw ?? "").split(/[\n;]+|(?<=[.!?])(?<!\b(?:Pvt|Ltd|No|Nos|Rs|Dr|Mr|Mrs|St|approx)\.)\s+(?=[\p{Lu}₹])/u).map((s) => s.trim()).filter(Boolean))].slice(0, max);
const UNIT = /^[\d.x×+-]*(ml|l|lt|ltr|ltrs|litres?|liters?|kg|kgs|g|gm|gms|grams?|cm|mm|inch|inches|oz|pcs?|pieces?|and|or|to|in|of)?$/;
/** Has at least one word that isn't a number, size or unit: "500" and "750 ml" are not searches worth a page. */
export const isRealKeyword = (s: string) => normKw(s).split(" ").some((w) => w && !UNIT.test(w));
const words = (s: string) => normKw(s).split(" ").filter((w) => w.length > 2);
const hasWord = (text: string, term: string) => { const t = normKw(term); return !!t && new RegExp(`(^|\\s)${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(s|es)?(\\s|$)`).test(normKw(text)); };

const IRREGULAR: Record<string, string> = { men: "man", women: "woman", children: "child", knives: "knife", shelves: "shelf", leaves: "leaf" };
/** English singular, near enough to compare words: boxes → box, batteries → battery, cups → cup. */
export const singular = (w: string) => IRREGULAR[w] ?? (w.length > 4 && w.endsWith("ies") ? `${w.slice(0, -3)}y` : w.length > 4 && /(x|ch|sh|ss)es$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);

// ─── Step 1: services and seeds ─────────────────────────
/** What the service's buyers want. "auto" reads it from the name. */
export type ServiceKind = "auto" | "service" | "product" | "distributor";
export const SERVICE_KIND_LABEL: Record<ServiceKind, string> = { auto: "Let the Hub decide from the name", service: "Service", product: "Product sale", distributor: "Distributor leads" };
export const DEALER = /\b(distributor(ship)?s?|dealer(ship)?s?|franchisee?s?|stockists?)\b/i;
export const kindOf = (s: { name: string; kind?: string | null }): Exclude<ServiceKind, "auto"> => s.kind === "service" || s.kind === "product" || s.kind === "distributor" ? s.kind : DEALER.test(s.name) ? "distributor" : "service";
export type ServiceInput = { kind?: string | null; name: string; segments: string[]; problems: string[]; alternatives: string[]; areas: string[] };
export type Seed = { keyword: string; group: SeedGroup };

/** The groups every service gets seeds in. Problems are for page briefs: nobody searches them word for word. */
export const SEED_GROUPS: SeedGroup[] = ["service", "segment", "compare"];
/** Short enough and single enough to sit inside a search. */
const seedable = (s: string) => !isList(s) && s.trim().split(/\s+/).length <= 5 && isRealKeyword(s);
/** Segments and alternatives that can't become searches because they are lists or sentences. */
export const notSeedable = (s: Pick<ServiceInput, "segments" | "alternatives">) => [...s.segments, ...s.alternatives].filter((x) => !seedable(x));

/** The product of a distributor service, from its full name to its last word. */
function dealerForms(name: string): string[] | null {
  const product = name.replace(new RegExp(DEALER.source, "gi"), " ").replace(/\b(agency|leads?|enquir(y|ies)|opportunit(y|ies)|business|wanted|for|of|in)\b/g, " ").replace(/\s+/g, " ").trim();
  if (!product || !isRealKeyword(product)) return null;
  const w = product.split(" ");
  return [...new Set([product, w.slice(-2).join(" "), w.slice(-1)[0]])].filter(isRealKeyword);
}

/** Local phrases an area gets besides each service's main one, and the most areas a service may have to get them. */
export const PHRASES_PER_AREA = 3, AREAS_WITH_EXTRAS = 25;
/** What people type to find a service in one of its areas: the main phrase for every service and area, plus a few more while an area has under three. */
export function areaPhrases(services: (ServiceInput & { id: string })[]): { keyword: string; serviceId: string; area: string }[] {
  const phrases = (s: ServiceInput, area: string) => {
    const name = normKw(s.name), a = normKw(area), here = ` ${name} `.includes(` ${a} `), at = (x: string) => (here ? x : `${x} in ${a}`), kind = kindOf(s), forms = kind === "distributor" ? dealerForms(name) : null;
    if (forms) { const mid = forms[Math.min(1, forms.length - 1)]; return [`${forms[0]} distributorship in ${a}`, `${mid} dealership in ${a}`, `${forms[forms.length - 1]} agency in ${a}`]; }
    return [at(name), ...(kind === "product" ? [at(`buy ${name}`), at(`${name} supplier`)] : [at(`${name} company`), at(`best ${name}`)])];
  };
  const out: { keyword: string; serviceId: string; area: string }[] = [], seen = new Set<string>(), count = new Map<string, number>();
  const add = (keyword: string, serviceId: string, area: string) => { if (seen.has(keyword)) return; seen.add(keyword); out.push({ keyword, serviceId, area }); count.set(normKw(area), (count.get(normKw(area)) ?? 0) + 1); };
  const usable = services.filter((s) => normKw(s.name) && !isList(s.name) && isRealKeyword(s.name)).map((s) => ({ s, areas: s.areas.filter(seedable) }));
  for (const { s, areas } of usable) for (const a of areas) add(phrases(s, a)[0], s.id, a);
  for (const i of [1, 2]) for (const { s, areas } of usable) if (areas.length <= AREAS_WITH_EXTRAS) for (const a of areas) if ((count.get(normKw(a)) ?? 0) < PHRASES_PER_AREA) add(phrases(s, a)[i], s.id, a);
  return out;
}

/** Seed keywords for one service. Every seed starts from what the business sells. */
export function seedKeywords(s: ServiceInput): Seed[] {
  const name = normKw(s.name);
  if (!name || isList(s.name) || !isRealKeyword(name)) return [];
  const out: Seed[] = [];
  const add = (keyword: string, group: SeedGroup) => { const k = normKw(keyword); if (k && k.length <= 80 && !out.some((x) => x.keyword === k)) out.push({ keyword: k, group }); };
  const areas = s.areas.filter(seedable), kind = kindOf(s);
  if (kind === "distributor") {
    // "natural mineral water distributorship" → natural mineral water, mineral water, water: how people search for a dealership.
    const forms = dealerForms(name);
    if (!forms) { for (const w of ["", " near me", " opportunity"]) add(name + w, "service"); for (const a of areas) add(`${name} in ${a}`, "service"); return out; }
    const mid = forms[Math.min(1, forms.length - 1)], short = forms[forms.length - 1];
    for (const p of forms) for (const x of ["distributorship", "dealership", "agency"]) add(`${p} ${x}`, "service");
    add(`${mid} franchise`, "service"); add(`${mid} distributorship near me`, "service");
    for (const a of areas) { add(`${mid} distributorship in ${a}`, "service"); add(`${short} agency in ${a}`, "service"); }
    add(`${mid} distributor wanted`, "segment"); add(`how to become a ${mid} distributor`, "segment"); add(`${mid} dealership apply`, "segment"); add(`${mid} business opportunity`, "segment");
    add(`${mid} distributorship cost`, "compare"); add(`${mid} distributorship profit margin`, "compare"); add(`best ${mid} distributorship`, "compare");
    return out;
  }
  // A name that already ends in "supplier" doesn't get it twice.
  const tail = (x: string) => { if (!name.split(" ").includes(x)) add(`${name} ${x}`, "service"); };
  add(name, "service");
  if (kind === "product") { add(`buy ${name}`, "service"); for (const x of ["online", "supplier", "manufacturer", "wholesale"]) tail(x); } else for (const x of ["supplier", "company", "provider"]) tail(x);
  add(`${name} near me`, "service");
  for (const a of areas) add(`${name} in ${a}`, "service");
  for (const seg of s.segments.filter(seedable)) add(`${name} for ${seg}`, "segment");
  add(`${name} price`, "compare"); add(`${name} cost`, "compare"); add(`best ${name}`, "compare");
  for (const alt of s.alternatives.filter(seedable)) add(`${name} vs ${alt}`, "compare");
  return out;
}

const inWords = (k: string, list: string) => { const w = new Set(k.split(" ")); return list.split(" ").some((x) => w.has(x)); };
/** Hindi typed in English or Hindi letters: "alkaline water kya hota hai" asks, "paani ki bottle kitne ki hai" wants a price. */
function hindiIntent(k: string): SopIntent | null {
  if (/\b(kahan?|kidhar) (se |par |pe )?(milega|milegi|milta|milti|milte|kharid\w*|khareed\w*|le)\b/.test(k) || inWords(k, "kharidna kharide khareede khareedna chahiye चाहिए खरीदें खरीदना मिलेगा मिलेगी")) return "transactional";
  if (inWords(k, "kitne kitna kitni kimat keemat qeemat daam कितने कितना कितनी कीमत दाम रेट")) return "commercial";
  if (inWords(k, "kya kyaa kaise kese kaisa kyu kyun kyon kab kaun konsa kaunsa matlab arth fayde fayda faide labh nuksan kehte kahte banta banate banaye banane क्या कैसे क्यों कब कौन कौनसा मतलब अर्थ फायदे फायदा लाभ नुकसान कहते बनता बनाते बनाने") || /\bin hindi\b/.test(k)) return "informational";
  return null;
}
/** The SOP's four intents from the words alone (a person confirms with what Google shows). */
export function sopIntent(keyword: string, brandTerms: string[] = []): SopIntent {
  const k = normKw(keyword);
  if (brandTerms.some((b) => b && hasWord(k, b)) && (/\b(login|contact|address|phone|careers|about|reviews?)\b/.test(k) || words(k).length <= 2)) return "navigational";
  const hindi = hindiIntent(k);
  if (hindi) return hindi;
  const i = keywordIntent(k);
  if (i === "buy" || i === "local") return /\b(price|prices|pricing|cost|costs|rate|rates)\b/.test(k) ? "commercial" : "transactional";
  if (i === "compare") return "commercial";
  if (i === "learn") return "informational";
  return "transactional";
}
/** Page type the intent needs (SOP step 3 table). */
export function pageTypeFor(intent: SopIntent, keyword = ""): PageType {
  if (intent === "transactional") return /\b(in|near)\b/.test(normKw(keyword)) ? "location" : "service";
  if (intent === "commercial") return "comparison";
  if (intent === "informational") return /\b(faq|questions)\b/.test(normKw(keyword)) ? "faq" : "blog";
  return "home";
}

// ─── Step 2: sorting and filtering ──────────────────────
/** Words that point to a searcher who won't buy from a business (jobs, DIY, free stuff…). */
export const OFF_PATH = ["job", "jobs", "vacancy", "vacancies", "salary", "career", "careers", "internship", "diy", "homemade", "how to make", "free download", "pdf", "ppt", "wikipedia", "meaning in hindi", "course", "courses", "training", "drawing", "clipart", "png"];
/** Claims a page can't make without proof (SOP: "certified", "best", "free from"). Allowed when the profile proves them. */
export const CLAIM_WORDS = ["certified", "certification", "iso", "approved", "award winning", "no 1", "number one", "guaranteed", "free from", "100% organic", "fda", "cheapest"];
/** Cities and countries buyers type, to spot areas a business doesn't serve. */
export const PLACES = ["india", "usa", "uk", "uae", "dubai", "australia", "canada", "singapore", "nepal", "bangladesh", "sri lanka", "pakistan", "china", "delhi", "new delhi", "noida", "gurgaon", "gurugram", "faridabad", "ghaziabad", "mumbai", "navi mumbai", "thane", "pune", "bangalore", "bengaluru", "hyderabad", "chennai", "kolkata", "ahmedabad", "surat", "vadodara", "rajkot", "jaipur", "lucknow", "kanpur", "chandigarh", "ludhiana", "amritsar", "indore", "bhopal", "nagpur", "patna", "ranchi", "bhubaneswar", "guwahati", "kochi", "coimbatore", "madurai", "visakhapatnam", "vijayawada", "mysore", "mangalore", "goa", "dehradun", "agra", "varanasi", "meerut", "jodhpur", "udaipur", "raipur", "siliguri", "jammu", "srinagar"];

/** Indian states, next to the cities above. */
export const STATES = ["andhra pradesh", "arunachal pradesh", "assam", "bihar", "chhattisgarh", "goa", "gujarat", "haryana", "himachal pradesh", "jharkhand", "karnataka", "kerala", "madhya pradesh", "maharashtra", "manipur", "meghalaya", "mizoram", "nagaland", "odisha", "punjab", "rajasthan", "sikkim", "tamil nadu", "telangana", "tripura", "uttar pradesh", "uttarakhand", "west bengal"];
/** Cities people write by two names, the usual one first. In the areas served, one name stands for both. */
export const SAME_CITY: string[][] = [["delhi", "new delhi"], ["bangalore", "bengaluru"], ["gurgaon", "gurugram"], ["mumbai", "bombay"], ["kolkata", "calcutta"], ["chennai", "madras"], ["mysore", "mysuru"], ["mangalore", "mangaluru"], ["vadodara", "baroda"], ["prayagraj", "allahabad"], ["varanasi", "banaras"], ["kochi", "cochin"], ["thiruvananthapuram", "trivandrum"], ["visakhapatnam", "vizag"], ["pondicherry", "puducherry"]];
/** The state or region the cities above lie in, so “Haryana” or “Delhi NCR” in the areas served covers its cities. */
export const CITIES_IN: Record<string, string[]> = {
  ncr: ["delhi", "noida", "gurgaon", "faridabad", "ghaziabad"], haryana: ["gurgaon", "faridabad", "chandigarh"], punjab: ["ludhiana", "amritsar", "chandigarh"], "uttar pradesh": ["noida", "ghaziabad", "lucknow", "kanpur", "agra", "varanasi", "meerut", "prayagraj"], uttarakhand: ["dehradun"], kashmir: ["jammu", "srinagar"],
  rajasthan: ["jaipur", "jodhpur", "udaipur"], gujarat: ["ahmedabad", "surat", "vadodara", "rajkot"], maharashtra: ["mumbai", "navi mumbai", "thane", "pune", "nagpur"], "madhya pradesh": ["indore", "bhopal"], chhattisgarh: ["raipur"], bihar: ["patna"], jharkhand: ["ranchi"], odisha: ["bhubaneswar"], "west bengal": ["kolkata", "siliguri"], assam: ["guwahati"],
  telangana: ["hyderabad"], "andhra pradesh": ["visakhapatnam", "vijayawada"], karnataka: ["bangalore", "mysore", "mangalore"], "tamil nadu": ["chennai", "coimbatore", "madurai"], kerala: ["kochi", "thiruvananthapuram"], uae: ["dubai"],
};

export type VerdictContext = {
  /** What the client profile rules out: never sold, never said, competitor brands (profileFilter). */
  block: (keyword: string) => { reason: ExcludeReason; why: string } | null;
  /** Areas served: cities, states or countries. Empty = no location check. */
  areas: string[];
  /** Places outside them (outsideOf). Worked out from the areas when it isn't given. */
  outside?: (place: string) => boolean;
  /** Profile text that proves claims (certifications, key facts). */
  proof: string;
  /** Every word is something the client offers or a plain search word. False = the Hub can't be sure it fits. */
  matches?: (keyword: string) => boolean;
};
export type KeywordFacts = { keyword: string; searches: number | null; volumeKnown: boolean; impressions: number; serpShows: SerpShows | null; intent: SopIntent;
  /** Set by a person; otherwise it follows the intent. */ priority?: Priority | null;
  /** What the last stored live results page showed, and when it was read. */ live?: { shows: SerpShows; date: string } | null;
  /** Why the site counts as already on page one. */ pageOne?: string | null;
  /** A person put it back after the profile ruled it out, or added it from the skipped list. */ allowed?: boolean;
  /** The client's own service in one of its own areas (areaPhrases). */ local?: boolean;
  /** The AI's reading of the keyword against the client profile. */ fit?: { fit: "yes" | "no" | "unsure"; reason: ExcludeReason | null; why: string } | null };
export type VerdictSuggestion = { verdict: Verdict; reason: ExcludeReason | null; priority: Priority | null; why: string };

/** The places in PLACES outside India; every other one is India or a city in it. */
const ABROAD = new Set(["usa", "uk", "uae", "dubai", "australia", "canada", "singapore", "nepal", "bangladesh", "sri lanka", "pakistan", "china"]);
/** Areas the business serves include this place, by either of its names. “India” (also “Pan-India”) covers every Indian city, a state or “Delhi NCR” the cities in it. */
export function placeServed(place: string, areas: string[]): boolean {
  const names = SAME_CITY.find((g) => g.includes(place)) ?? [place], within = Object.keys(CITIES_IN).filter((s) => CITIES_IN[s].some((c) => names.includes(c)));
  return areas.map((a) => a.replace(/-/g, " ")).some((a) => names.some((n) => hasWord(a, n) || hasWord(n, a)) || within.some((s) => hasWord(a, s)) || (!ABROAD.has(place) && hasWord(a, "india")));
}
/**
 * The places a client's areas don't cover, for the rule that excludes. One is only outside when neither the short lists
 * nor the wide one (towns, regions, “UP”) finds it served, so a doubt never excludes. `typed` is the text the areas were
 * read from: a place it names is never ruled out either.
 */
export function outsideOf(areas: string[], typed: string[] = areas): (place: string) => boolean {
  let wide: ReturnType<typeof ownPlaces> | null = null;
  return (place) => areas.length > 0 && !placeServed(place, areas) && !placeServed(place, typed) && !(wide ??= ownPlaces(areas)).covers(place);
}
/** The other names of the cities in the areas served: “Vadodara” is also searched as “baroda”. */
export const otherNames = (areas: string[]) => SAME_CITY.filter((g) => areas.some((a) => g.some((n) => hasWord(a, n)))).flat();
/** Areas that say “everywhere”: beside a client's own places they are a catch-all, not one more place. */
const EVERYWHERE = /(?:^| )(?:india|bharat|nationwide|worldwide|country|world)(?: |$)|^(?:national|global|international|everywhere|anywhere)$/, /* not “World Trade Park” */ WORLDWIDE = /(?:^| )(?:worldwide|(?:the|whole|entire|all over|across|around) world)(?: |$)|^(?:world|global|international|everywhere|anywhere)$/;
/** Every place the Hub can tell apart, the smaller towns too: all its names, and the states, regions and big cities it lies in. Only ownPlaces reads this. It can keep a search from being excluded, never exclude one: that and grouping go by the short lists above. */
const NAMES = new Map([...SAME_CITY, ...TOWN_NAMES].flatMap((g) => g.map((n) => [n, g] as const))), namesOf = (p: string) => NAMES.get(p) ?? [p];
const HOLDS = new Map<string, Set<string>>(), LIES_IN = new Map<string, Set<string>>();
const link = (m: Map<string, Set<string>>, k: string, v: string) => m.set(k, (m.get(k) ?? new Set()).add(v));
for (const [at, list] of [...Object.entries(CITIES_IN), ...Object.entries(TOWNS_IN)]) for (const p of list) { link(HOLDS, at, namesOf(p)[0]); link(LIES_IN, namesOf(p)[0], at); }
/** “Hamirpur” is in two states, so serving it says nothing about either. */
const inOneState = (p: string) => [...(LIES_IN.get(p) ?? [])].filter((r) => STATES.includes(r)).length < 2;
const within = (p: string) => [...(LIES_IN.get(namesOf(p)[0]) ?? [])].flatMap((r) => [r, ...(STATES.includes(r) ? LIES_IN.get(r) ?? [] : [])]).flatMap(namesOf);
/** Longest first, so “new delhi” is read whole. */
const oneOf = (names: string[]) => `(?:${[...new Set(names)].sort((a, b) => b.length - a.length).join("|")})`;
/** Rohtak Road is in Delhi and Rajouri Garden too: a smaller town's name in front of one of these is an address, often in another city. */
const HERE = "(?= |$)(?! (?:(?:main )?(?:road|rd)|highway|bypass|phatak|phata|naka|chungi|gate|house|vihar|nagar|garden|hill|market|bazaa?r|colony|chowk|circle|street|marg|enclave|dham)(?: |$))";
/** Names that also mean something else. They count only where they read as a place (lib/india-towns.ts). */
const SOFT = new Set([...TOWN_WORDS.sold, ...TOWN_WORDS.everyday]);
/** The places a search names: “bihar sharif” before “bihar”. */
const NAMED = new RegExp(`(?<=^| )${oneOf(TOWN_WORDS.clear)}${HERE}|(?<=^| )${oneOf([...PLACES, ...STATES, ...Object.keys(CITIES_IN), ...SAME_CITY.flat()].filter((p) => p !== "india"))}(?= |$)|(?<=(?:^| )(?:in|at|near|from) )${oneOf([...SOFT])}${HERE}|(?<= )${oneOf(TOWN_WORDS.sold)}$|(?<=^| )${oneOf(TOWN_WORDS.sold)}(?= (?:me|mein|city|district|airport)(?: |$))`, "g");
const INDIAN = new RegExp(`(?<=^| )${oneOf([...PLACES, ...STATES, ...Object.keys(CITIES_IN), ...SAME_CITY.flat(), ...Object.keys(TOWNS_IN), ...TOWN_NAMES.flat(), ...Object.values(TOWN_WORDS).flat(), ...Object.keys(AREA_SHORT)].filter((p) => p !== "india" && !ABROAD.has(p)))}(?= |$)`);
const flat = (s: string) => normKw(s).replace(/-/g, " "), areaText = (a: string) => flat(a.replace(/\b(\w)\. ?(?=\w\b)/g, "$1")).replace(/\bbharat\b/g, "india");
/** The places a text names, by their usual names, and the text without them. */
export function readPlaces(text: string): { places: string[]; rest: string } { const t = flat(text); return { places: [...new Set((t.match(NAMED) ?? []).map((p) => namesOf(p)[0]))], rest: t.replace(NAMED, " ") }; }
/** Two places that are the same, or one that lies in the other. */
export const placesMeet = (a: string, b: string) => a === b || within(a).includes(b) || within(b).includes(a);
/** An area that names a city, town, state or region the Hub knows to lie in India. */
export const inIndia = (area: string) => INDIAN.test(areaText(area));
/**
 * Tells the client's own places from other ones, for the order of a pull and for sorting what a person reads. It never
 * excludes. Beside cities, “Pan India” means the cities come first; a client that lists only “India”, also with other
 * countries or with words that name no place, has no other place in India. A place that is part of what the client sells
 * (its name, services, searches or offer) isn't another one: “Assam tea”, and with “Kerala tours” the towns there that
 * are booked by name.
 */
export function ownPlaces(areas: string[], sells: string[] = []) {
  const inside = (text: string, name: string) => ` ${text} `.includes(` ${name} `) || ` ${text} `.includes(` ${name}s `);
  const given = areas.map(areaText).filter(Boolean), open = given.filter((a) => EVERYWHERE.test(a)), world = open.some((a) => WORLDWIDE.test(a)), nation = open.some((a) => !inside(a, "world")), mine = given.filter((a) => !EVERYWHERE.test(a)), texts = sells.map(flat), seen = new Map<string, "own" | "other" | "sold" | "part">();
  // Only a place in India narrows “India”: with “India, UAE” both are served in full.
  const first = !open.length || mine.some((a) => INDIAN.test(a)), all = !given.length || (!first && (world || !open.some((a) => inside(a, "india")))), sold = (n: string) => texts.some((t) => inside(t, n));
  const base = [...new Set([...(first ? mine : given), ...Object.keys(AREA_SHORT).filter((s) => given.some((a) => inside(a, s))).map((s) => AREA_SHORT[s])])];
  const served = (p: string) => { const names = namesOf(p), around = within(p); return base.some((a) => names.some((n) => inside(a, n) || inside(n, a)) || around.some((r) => inside(a, r)) || (!ABROAD.has(p) && inside(a, "india"))); };
  const read = (p: string) => {
    let r = seen.get(p);
    if (!r) seen.set(p, (r = namesOf(p).some(sold) || (SOFT.has(p) && within(p).some(sold)) ? "sold" : served(p) || [...HOLDS].some(([at, towns]) => namesOf(at).some((n) => inside(p, n)) && [...towns].some((t) => inOneState(t) && served(t))) ? "own" : PART_OF[p] && served(PART_OF[p]) ? "part" : "other"));
    return r;
  };
  return {
    /** A city, state or country that isn't one of the client's own. */
    other: (place: string) => { const p = flat(place); return !all && !!p && !EVERYWHERE.test(p) && read(p) === "other"; },
    /** Some area covers this place, a catch-all too. */
    covers: (place: string) => { const p = flat(place); return all || world || (nation && !ABROAD.has(p)) || read(p) !== "other"; },
    /** The place a search is about, or null when it names none. One that names an own place too is about that one, also when only the client's areas know it. */
    named: (keyword: string) => { const k = flat(keyword), at = all ? [] : k.match(NAMED) ?? [], own = at.find((p) => read(p) === "own") ?? (at.length ? mine.find((a) => inside(k, a)) : undefined), place = own ?? at.find((p) => read(p) === "other"); return place ? { place, other: !own } : null; },
  };
}

/**
 * SOP step 2: Keep, Exclude or Hold, with the reason. Judged by the client profile, the words and the areas served,
 * then by what Google shows: a person's tag, the last stored live results, or the site already being on page one. Only
 * High and Medium keywords wait for a look at Google. Always a suggestion: the team has the last word.
 */
export function suggestVerdict(k: KeywordFacts, ctx: VerdictContext): VerdictSuggestion {
  const kw = normKw(k.keyword);
  const ex = (reason: ExcludeReason, why: string): VerdictSuggestion => ({ verdict: "exclude", reason, priority: null, why });
  const cleared = !!k.allowed || !!k.local, block = cleared ? null : ctx.block(kw);
  if (block) return ex(block.reason, block.why);
  const off = OFF_PATH.find((w) => hasWord(kw, w));
  if (off && !cleared) return ex("not_sold", `“${off}” searchers want something other than the service.`);
  const place = PLACES.filter((p) => hasWord(kw, p)).sort((a, b) => b.length - a.length)[0];
  if (place && !cleared && (ctx.outside ?? outsideOf(ctx.areas))(place)) return ex("location", `${place[0].toUpperCase()}${place.slice(1)} isn't in the areas served.`);
  const claim = CLAIM_WORDS.find((w) => hasWord(kw, w));
  if (claim && !cleared && !hasWord(ctx.proof, claim)) return ex("unprovable_claim", `Needs the claim “${claim}”, which the profile doesn't prove.`);
  if (k.fit?.fit === "no" && !cleared) return ex(k.fit.reason ?? "not_sold", `AI: ${k.fit.why || "doesn't fit the client profile."}`);
  if (k.serpShows === "different") return ex("different_meaning", "Google shows a different product or meaning.");
  if (k.serpShows === "brand_list" || k.serpShows === "news") return ex("brand_list", `Google shows ${SERP_SHOWS_LABEL[k.serpShows].toLowerCase()}, not providers.`);
  if (k.local && !k.serpShows && !k.searches && !k.impressions) return { verdict: "hold", reason: null, priority: k.priority ?? "low", why: "The client's own service in an area it serves. No search data: kept on hold. Choose Keep if you plan content for this area." };
  if (k.volumeKnown && !cleared && !k.searches && !k.impressions) return ex("no_volume", "No Google volume and no Search Console impressions: untrack it.");
  // A page-one place or stored results say the site can rank, not that the business sells it.
  const sure = !!k.serpShows || !!k.local || k.fit?.fit === "yes" || (k.fit?.fit !== "unsure" && (ctx.matches?.(kw) ?? true));
  if (!sure) {
    const p = k.priority ?? priorityFor(k.intent), why = "The Hub can't tell if the client sells this";
    return p === "high" || p === "medium" ? { verdict: "pending", reason: null, priority: p, why: `${why}. Decide yourself${k.pageOne ? `, even though ${k.pageOne}` : ""}.` } : { verdict: "hold", reason: null, priority: p, why: `${why}, and it is low priority: parked.` };
  }
  const shows = k.serpShows ?? k.live?.shows ?? null, from = k.serpShows || !k.live ? "" : ` (live results, ${k.live.date})`;
  if (shows === "article" && k.intent === "informational") return { verdict: "keep", reason: null, priority: k.priority ?? "low", why: `Google shows guides${from}: a blog post that links to the service page.` };
  const priority = k.priority ?? priorityFor(k.intent);
  if (shows) return { verdict: "keep", reason: null, priority, why: `${SOP_INTENT_LABEL[k.intent]} search; Google shows ${SERP_SHOWS_LABEL[shows].toLowerCase()}${from}.` };
  if (k.pageOne) return { verdict: "keep", reason: null, priority, why: `${SOP_INTENT_LABEL[k.intent]} search; ${k.pageOne}.` };
  if (priority === "high" || priority === "medium") return { verdict: "pending", reason: null, priority, why: "Check what Google shows before deciding." };
  // Low priority is not worth a look at Google: keep what the site already shows for, park the rest (no new page comes from it).
  return k.impressions ? { verdict: "keep", reason: null, priority, why: "Low priority, but the site already shows for it. No Google check needed." }
    : { verdict: "hold", reason: null, priority, why: "Low priority and the site doesn't show for it: parked. No Google check needed." };
}
/** High = transactional (matches a service), Medium = commercial investigation, Low = informational with a path to the service. */
export function priorityFor(intent: SopIntent): Priority {
  return intent === "transactional" ? "high" : intent === "commercial" ? "medium" : intent === "informational" ? "low" : "hold";
}

/** Keywords to untrack: excluded, or with no volume and no impressions (SOP step 2.5). */
export const shouldUntrack = (k: { verdict: Verdict; searches: number | null; volumeKnown: boolean; impressions: number }) => k.verdict === "exclude" || (k.volumeKnown && !k.searches && !k.impressions);

/** A seed the Hub wrote itself that nobody searches: Google has no volume, the site no impressions, and no person has touched it. */
export const emptySeed = (k: { sources: string[]; verdict: string; serpShows: string | null; pageId: string | null; searches: number | null; volumeKnown: boolean; impressions: number }) =>
  k.verdict === "pending" && !k.serpShows && !k.pageId && k.sources.every((s) => s === "seed") && k.volumeKnown && !k.searches && !k.impressions;

/** A Google search link for the manual SERP check (free; scripted searches get blocked). */
export function googleSearchUrl(keyword: string, country = "in") {
  return `https://www.google.com/search?${new URLSearchParams({ q: keyword, gl: country, hl: "en", pws: "0" })}`;
}

// ─── Step 3: clustering and mapping ─────────────────────
export type ClusterInput = { id: string; keyword: string; searches: number | null; volumeKey?: string | null; impressions: number; intent: SopIntent; pages: string[]; cluster?: string | null };
export type Cluster = { name: string; primary: string; intent: SopIntent; keywordIds: string[]; volume: number; pages: string[] };

const pathOf = (u: string) => { try { return new URL(u).pathname.replace(/\/+$/, "") || "/"; } catch { return u; } };

/**
 * Groups keywords Google answers with the same page: the same page of the site ranks for both (Search Console), or
 * it is the same search in other words. A keyword the team already placed keeps its cluster. Intents never mix.
 * The highest-volume keyword (then impressions) names the cluster and becomes its primary.
 */
/**
 * The keyword without the words that don't change which page answers it: "paper cups supplier", "paper cup
 * manufacturer" and "paper cups near me" are one service page; price/cost/rate are one pricing page; best/top one
 * comparison. Segments ("for cafes"), places ("in delhi") and alternatives ("vs plastic") stay apart.
 */
const SAME_PAGE = /\b(suppliers?|manufacturers?|makers?|company|companies|providers?|dealers?|wholesalers?|wholesale|distributors?|exporters?|traders?|vendors?|near me|nearby|online|buy|shop|store|services?|agency|agencies)\b/g;
export function coreOf(keyword: string) {
  return normKw(keyword).replace(/\b(prices?|costs?|rates?|charges|pricing|quotes?)\b/g, "#price").replace(/\b(best|top|leading)\b/g, "#best")
    .replace(SAME_PAGE, " ").split(" ").filter(Boolean).map(singular).sort().join(" ");
}
const FILLER = new Set("of for in the a an".split(" "));
/** The same words in any order: "red garden chair", "garden red chair" and "red chair for garden" are one search. */
export const variantKey = (keyword: string) => normKw(keyword).split(" ").filter((w) => w && !FILLER.has(w)).map(singular).sort().join(" ");
type Variant = { id: string; keyword: string; searches: number | null; impressions: number; verdict: string; pageId: string | null };
/** Near-duplicates as one group, led by the most searched. Only keywords with the same verdict and page share a group, so no decision is hidden. */
export function groupVariants<T extends Variant>(rows: T[]): { head: T; others: T[] }[] {
  const m = new Map<string, T[]>();
  for (const r of rows) { const k = `${variantKey(r.keyword)}|${r.verdict}|${r.pageId ?? ""}`; m.set(k, [...(m.get(k) ?? []), r]); }
  return [...m.values()].map((g) => { const [head, ...others] = [...g].sort((a, b) => (b.searches ?? 0) - (a.searches ?? 0) || b.impressions - a.impressions || a.keyword.length - b.keyword.length || a.keyword.localeCompare(b.keyword)); return { head, others }; });
}
export function clusterKeywords(rows: ClusterInput[]): Cluster[] {
  const parent = new Map(rows.map((r) => [r.id, r.id]));
  const find = (x: string): string => { const p = parent.get(x)!; if (p === x) return x; const r = find(p); parent.set(x, r); return r; };
  const join = (a: string, b: string) => { const x = find(a), y = find(b); if (x !== y) parent.set(x, y); };
  const byPage = new Map<string, ClusterInput[]>(), byName = new Map<string, ClusterInput[]>();
  for (const r of rows) {
    if (r.cluster) { const k = `${r.intent}|${normKw(r.cluster)}`; byName.set(k, [...(byName.get(k) ?? []), r]); continue; }
    for (const p of r.pages.slice(0, 1)) { const k = `${r.intent}|${pathOf(p)}`; byPage.set(k, [...(byPage.get(k) ?? []), r]); }
  }
  for (const g of [...byName.values(), ...byPage.values()]) for (const r of g.slice(1)) join(g[0].id, r.id);
  const free = rows.filter((r) => !r.cluster);
  for (let i = 0; i < free.length; i++) for (let j = i + 1; j < free.length; j++) if (free[i].intent === free[j].intent && (sameSearch(free[i].keyword, free[j].keyword) || coreOf(free[i].keyword) === coreOf(free[j].keyword) || variantKey(free[i].keyword) === variantKey(free[j].keyword))) join(free[i].id, free[j].id);
  const groups = new Map<string, ClusterInput[]>();
  for (const r of rows) { const k = find(r.id); groups.set(k, [...(groups.get(k) ?? []), r]); }
  const score = (r: ClusterInput) => (r.searches ?? 0) * 10 + r.impressions;
  return [...groups.values()].map((g) => {
    const sorted = [...g].sort((a, b) => score(b) - score(a) || a.keyword.length - b.keyword.length);
    const named = g.find((r) => r.cluster)?.cluster;
    return { name: named ?? sorted[0].keyword, primary: sorted[0].keyword, intent: sorted[0].intent, keywordIds: sorted.map((r) => r.id), volume: sumVolumes(g), pages: [...new Set(g.flatMap((r) => r.pages.slice(0, 1)))] };
  }).sort((a, b) => b.volume - a.volume || a.name.localeCompare(b.name));
}

export type ActionInput = { url: string | null; position: number | null; pageIntent: SopIntent | null; clusterIntent: SopIntent; thin: boolean };
/** SOP step 4 table: the Action column decides the work for every URL. Never “merge”: that ends in a redirect, so a person sets it. */
export function decideAction(a: ActionInput): PageAction {
  if (!a.url) return "new";
  if (a.pageIntent && a.pageIntent !== a.clusterIntent) return "retarget";
  if (a.thin) return "rewrite";
  if (a.position !== null && a.position <= 3) return "keep";
  if (a.position !== null && a.position <= 20) return "improve";
  return "rewrite";
}

export type MapPage = { id: string; url: string | null; primary: string | null; intent: SopIntent | null; cluster: string | null };
export type Cannibal = { kind: "primary" | "intent"; text: string; pageIds: string[] };
/** No two pages share a primary keyword, or the same cluster with the same intent (SOP step 3.5). */
export function cannibalisation(pages: MapPage[]): Cannibal[] {
  const out: Cannibal[] = [];
  const by = (key: (p: MapPage) => string | null) => { const m = new Map<string, MapPage[]>(); for (const p of pages) { const k = key(p); if (k) m.set(k, [...(m.get(k) ?? []), p]); } return [...m.entries()].filter(([, v]) => v.length > 1); };
  for (const [k, v] of by((p) => p.primary ? normKw(p.primary) : null)) out.push({ kind: "primary", text: `“${k}” is the primary keyword of ${v.length} pages. Give each its own primary keyword and link them. Merge only a page with no clicks and no top-20 rankings.`, pageIds: v.map((p) => p.id) });
  for (const [k, v] of by((p) => p.cluster && p.intent ? `${normKw(p.cluster)}|${p.intent}` : null)) {
    if (out.some((o) => o.pageIds.length === v.length && v.every((p) => o.pageIds.includes(p.id)))) continue;
    out.push({ kind: "intent", text: `${v.length} pages serve the same ${SOP_INTENT_LABEL[v[0].intent!].toLowerCase()} cluster “${k.split("|")[0]}”.`, pageIds: v.map((p) => p.id) });
  }
  return out;
}

/** Rank-tracking group per page, named by hierarchy: "Pillar > Cluster > Page" (SOP step 3; the rank tracker keeps group names to 40 characters). */
export function rankGroupName(pillar: string | null, cluster: string | null, page: string | null) {
  const parts = [pillar, cluster, page].map((s) => (s ?? "").trim()).filter(Boolean);
  const uniq = parts.filter((p, i) => i === 0 || normKw(p) !== normKw(parts[i - 1]));
  return uniq.join(" > ").slice(0, 40).trim() || null;
}

/** Work order in the Keyword Review: Home → service and buyer pages → product pages → comparisons → blogs (SOP step 4.2). */
export const WORK_ORDER: Record<PageType, number> = { home: 0, service: 1, location: 2, category: 2, product: 3, comparison: 4, about: 5, contact: 5, faq: 6, blog: 7, other: 8 };
/** Gaps (new pages) go first inside each type: they carry the highest-intent keywords (SOP step 3.7). */
export function workOrderKey(p: { pageType: PageType; action: PageAction; volume: number }) {
  return WORK_ORDER[p.pageType] * 10 + (p.action === "new" ? 0 : 1) - Math.min(0.99, p.volume / 1e7);
}

/** The pillar a page sits under: the service it maps to, or itself for a service page. */
export function pillarOf(serviceName: string | null, pageType: PageType, primary: string) {
  if (serviceName) return serviceName;
  return pageType === "service" ? primary : null;
}

/** Client-friendly verdict cell for the Keyword Review: only this cell is coloured. */
export function reviewVerdict(action: PageAction): { text: string; tone: "green" | "blue" | "amber" | "red" | "gray" } {
  return action === "new" ? { text: "Create", tone: "green" } : action === "keep" ? { text: "Keep", tone: "gray" } : action === "merge" ? { text: "Merge", tone: "red" } : action === "retarget" ? { text: "Retarget", tone: "amber" } : { text: ACTION_LABEL[action], tone: "blue" };
}
