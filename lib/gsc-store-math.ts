/** Pure helpers for the full Search Console store and explorer (no server imports, so scripts/test-gsc-store.mjs can load it). */

export const GSC_STORE = {
  /** Google keeps 16 months; 486 days covers it with a day to spare. */
  keepDays: 486,
  /** Google's data is usually final after 2–3 days. Days that aren't final yet come back empty and are tried again on a later run. */
  lagDays: 2,
  /** Google returns at most about 50,000 rows per day per search type; reaching it means the long tail of that day is cut. */
  dayRowLimit: 50000,
  /** Explorer page size cap (the connector pages past it with offset). */
  maxLimit: 5000,
} as const;

const DAY = 86400000;
export const shiftDay = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/** Days still to load, newest first: from (today − lag) back to the 16-month edge, skipping days already stored. */
export function daysToLoad(today: string, loaded: Set<string>, max: number): string[] {
  const out: string[] = [];
  for (let back = GSC_STORE.lagDays; back <= GSC_STORE.keepDays && out.length < max; back++) {
    const d = shiftDay(today, -back);
    if (!loaded.has(d)) out.push(d);
  }
  return out;
}

export type ApiRow = { keys: string[]; clicks: number; impressions: number; position: number };
export type FactRow = { date: string; query: string; page: string; country: string; device: string; clicks: number; impressions: number; positionSum: number };

/** Query-level rows come as [query, country, device]; page-level rows as [query, page, country, device]. */
export function toFacts(date: string, rows: ApiRow[], withPage: boolean): FactRow[] {
  return rows.map((r) => {
    const [query, a, b, c] = r.keys;
    const [page, country, device] = withPage ? [a, b, c] : ["", a, b];
    return { date, query: (query ?? "").slice(0, 500), page: (page ?? "").slice(0, 2000), country: country ?? "", device: device ?? "", clicks: r.clicks, impressions: r.impressions, positionSum: r.position * r.impressions };
  });
}

/** Common ISO 3166 alpha-2 codes and names → Search Console's lowercase alpha-3. Alpha-3 passes through. */
const COUNTRIES: Record<string, string> = {
  in: "ind", india: "ind", us: "usa", usa: "usa", "united states": "usa", gb: "gbr", uk: "gbr", "united kingdom": "gbr", ae: "are", uae: "are", "united arab emirates": "are",
  sa: "sau", "saudi arabia": "sau", ca: "can", canada: "can", au: "aus", australia: "aus", sg: "sgp", singapore: "sgp", np: "npl", nepal: "npl", bd: "bgd", bangladesh: "bgd",
  lk: "lka", "sri lanka": "lka", pk: "pak", pakistan: "pak", de: "deu", germany: "deu", fr: "fra", france: "fra", my: "mys", malaysia: "mys", qa: "qat", qatar: "qat",
  om: "omn", oman: "omn", kw: "kwt", kuwait: "kwt", bh: "bhr", bahrain: "bhr", ke: "ken", kenya: "ken", ng: "nga", nigeria: "nga", za: "zaf", "south africa": "zaf",
  ph: "phl", philippines: "phl", id: "idn", indonesia: "idn", nl: "nld", netherlands: "nld", it: "ita", italy: "ita", es: "esp", spain: "esp", nz: "nzl", "new zealand": "nzl",
};
export function countryCode(input: string | null | undefined): string | null {
  const v = (input ?? "").trim().toLowerCase();
  if (!v) return null;
  if (/^[a-z]{3}$/.test(v) && !COUNTRIES[v]) return v;
  return COUNTRIES[v] ?? null;
}
export const DEVICES = ["DESKTOP", "MOBILE", "TABLET"] as const;
export function deviceCode(input: string | null | undefined): string | null {
  const v = (input ?? "").trim().toUpperCase();
  if (!v) return null;
  if (v === "PHONE") return "MOBILE";
  if (v === "COMPUTER") return "DESKTOP";
  return (DEVICES as readonly string[]).includes(v) ? v : null;
}

export const GROUPS = ["query", "page", "date", "country", "device"] as const;
export type Group = (typeof GROUPS)[number];

/** Normalise a pasted keyword list: one per line or comma, lower case, single spaces, no duplicates, at most 2,000. */
export function keywordList(input: string | string[] | null | undefined): string[] {
  const raw = Array.isArray(input) ? input : String(input ?? "").split(/[\n,]+/);
  const seen = new Set<string>();
  for (const k of raw) { const n = k.toLowerCase().replace(/\s+/g, " ").trim(); if (n && n.length <= 300) seen.add(n); }
  return [...seen].slice(0, 2000);
}

export type ExplorerRow = Partial<Record<Group, string>> & { clicks: number; impressions: number; ctr: number; position: number | null; volume?: number | null };
/** Turns summed rows into CTR % and weighted position. */
export function finish(r: Partial<Record<Group, string>> & { clicks: number; impressions: number; positionSum: number; volume?: number | null }): ExplorerRow {
  const { positionSum, ...rest } = r;
  return { ...rest, ctr: r.impressions ? Math.round((r.clicks / r.impressions) * 10000) / 100 : 0, position: r.impressions ? Math.round((positionSum / r.impressions) * 10) / 10 : null };
}

/** For a bulk keyword lookup: every keyword asked for, with its rows, or a "no impressions" row so nothing silently disappears. */
export function withMissing(keywords: string[], rows: ExplorerRow[]): (ExplorerRow & { found: boolean })[] {
  const seen = new Set(rows.map((r) => r.query));
  return [...rows.map((r) => ({ ...r, found: true })), ...keywords.filter((k) => !seen.has(k)).map((k) => ({ query: k, clicks: 0, impressions: 0, ctr: 0, position: null, found: false }))];
}

export type PageRow = { query: string; page: string; clicks: number; impressions: number; position: number };
export type Competing = { query: string; impressions: number; clicks: number; pages: { page: string; clicks: number; impressions: number; position: number; share: number }[] };
/** Every query where two or more pages got impressions, biggest first. */
export function competingPages(rows: PageRow[], minPageImpressions = 1): Competing[] {
  const by = new Map<string, PageRow[]>();
  for (const r of rows) if (r.impressions >= minPageImpressions && r.page) by.set(r.query, [...(by.get(r.query) ?? []), r]);
  const out: Competing[] = [];
  for (const [query, list] of by) {
    if (list.length < 2) continue;
    const impressions = list.reduce((a, r) => a + r.impressions, 0), clicks = list.reduce((a, r) => a + r.clicks, 0);
    out.push({ query, impressions, clicks, pages: list.sort((a, b) => b.impressions - a.impressions).map((r) => ({ page: r.page, clicks: r.clicks, impressions: r.impressions, position: Math.round(r.position * 10) / 10, share: Math.round((r.impressions / impressions) * 100) / 100 })) });
  }
  return out.sort((a, b) => b.impressions - a.impressions);
}

/** Readable search appearance names (Google's API codes are internal names). */
const APPEARANCE: Record<string, string> = {
  REVIEW_SNIPPET: "Review stars", FAQ_RICH_RESULT: "FAQ", PRODUCT_SNIPPETS: "Product snippets", MERCHANT_LISTINGS: "Merchant listings", VIDEO: "Video",
  BREADCRUMB: "Breadcrumbs", AMP_BLUE_LINK: "AMP", AMP_TOP_STORIES: "AMP top stories", WEBLITE: "Web Light", RECIPE_FEATURE: "Recipes", RECIPE_RICH_SNIPPET: "Recipe snippets",
  ORGANIC_SHOPPING: "Shopping (free listings)", TRANSLATED_RESULT: "Translated result", SPECIAL_ANNOUNCEMENT: "Special announcement", JOB_LISTING: "Job listing", JOB_DETAILS: "Job details",
  EVENT_DETAILS: "Event details", EVENT_LISTING: "Event listing", HOWTO: "How-to", LEARNING_VIDEOS: "Learning videos", MATH_SOLVERS: "Math solvers", PRACTICE_PROBLEMS: "Practice problems",
};
export const appearanceName = (code: string) => APPEARANCE[code] ?? code.toLowerCase().replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

/** How much of a range is stored: the explorer says so when the answer is partial. */
export function rangeCoverage(start: string, end: string, loaded: Set<string>) {
  let days = 0, have = 0;
  for (let d = start; d <= end; d = shiftDay(d, 1)) { days++; if (loaded.has(d)) have++; if (days > 800) break; }
  return { days, loaded: have, complete: days > 0 && have === days };
}

const NAMES: Record<string, string> = {
  ind: "India", usa: "United States", gbr: "United Kingdom", are: "UAE", sau: "Saudi Arabia", can: "Canada", aus: "Australia", sgp: "Singapore", npl: "Nepal", bgd: "Bangladesh",
  lka: "Sri Lanka", pak: "Pakistan", deu: "Germany", fra: "France", mys: "Malaysia", qat: "Qatar", omn: "Oman", kwt: "Kuwait", bhr: "Bahrain", ken: "Kenya", nga: "Nigeria",
  zaf: "South Africa", phl: "Philippines", idn: "Indonesia", nld: "Netherlands", ita: "Italy", esp: "Spain", nzl: "New Zealand",
};
export const countryName = (code: string) => NAMES[code] ?? code.toUpperCase();

export type ExplorerView = "searches" | "competing" | "appearance" | "volumes";
export type ExplorerSort = "clicks" | "impressions" | "ctr" | "position" | "volume";
export type ExplorerParams = {
  view: ExplorerView; start: string | null; end: string | null; groupBy: Group[]; keywords: string[]; q: string; page: string;
  country: string | null; device: string | null; appearance: string; compare: boolean; sort: ExplorerSort; offset: number;
  /** Search volumes view: only searches with demand where the site got no impressions. */
  unseen: boolean;
};
const iso = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
/** Reads the Search data screen's (and its CSV export's) URL parameters. Unknown values fall back to defaults. */
export function explorerParams(sp: Record<string, string | string[] | undefined>): ExplorerParams {
  const one = (k: string) => { const v = sp[k]; return Array.isArray(v) ? v[0] ?? "" : v ?? ""; };
  const all = (k: string) => { const v = sp[k]; return (Array.isArray(v) ? v : v ? [v] : []).flatMap((x) => x.split(",")); };
  const view = (["searches", "competing", "appearance", "volumes"] as const).find((v) => v === one("view")) ?? "searches";
  const keywords = keywordList(one("keywords"));
  let groupBy = all("by").filter((g): g is Group => (GROUPS as readonly string[]).includes(g));
  groupBy = [...new Set(groupBy)];
  if (!groupBy.length) groupBy = keywords.length ? ["query", "page"] : ["query"];
  const sort = (["clicks", "impressions", "ctr", "position", "volume"] as const).find((v) => v === one("sort")) ?? "clicks";
  let start = iso(one("from")), end = iso(one("to"));
  if (start && end && start > end) [start, end] = [end, start];
  return {
    view, start, end, groupBy, keywords, q: one("q").slice(0, 200), page: one("page").slice(0, 500),
    country: countryCode(one("country")), device: deviceCode(one("device")), appearance: one("appearance").replace(/[^A-Z_]/g, "").slice(0, 60),
    compare: one("compare") === "1", unseen: one("unseen") === "1", sort, offset: Math.max(0, Math.min(1_000_000, parseInt(one("offset"), 10) || 0)),
  };
}
