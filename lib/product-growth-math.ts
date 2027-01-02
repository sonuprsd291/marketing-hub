/** Shopping + SEO checks for one product. Pure: no server imports, so it can be unit-tested. */
import { money, num } from "./format";
import { enoughData } from "./seo-number-rules";

/** One Merchant Center item. A product page can have several (sizes, colours, countries). */
export type Offer = {
  offerId: string; language: string; feedLabel: string; dataSource: string;
  title: string; description: string; link: string;
  brand: string; color: string; size: string; material: string; gtin: boolean; image: string;
  /** Null when the account was never read, or Google has none for this item yet. */
  status: string | null; issues: string[];
  /** In Shopping, last 30 days. Null when the account was never read, or Google's report doesn't say which are this item's. */
  clicks: number | null; impressions: number | null;
  /** Shopping ads, last 30 days. Null when Google Ads is not linked or could not be read. */
  ads: AdNumbers | null;
};
export type AdNumbers = { spend: number; clicks: number; conversions: number; value: number };
export type SeoSide = { issues: string[]; impressions: number; clicks: number; position: number | null; queries: string[] };
/** `fix`: the Hub can draft it, or a person has to do it (in the store, Merchant Center or Google Ads). */
export type Finding = { area: "shopping" | "ads" | "seo"; text: string; fix: "hub" | "person" };
export type GrowthRow = { url: string; name: string; offers: Offer[]; seo: SeoSide | null; findings: Finding[]; missingWords: string[]; score: number };

export const TITLE_MAX = 150;
export const MAX_OFFERS = 50;
const squash = (s: string) => s.replace(/\s+/g, " ").trim();
const wordsOf = (s: string) => s.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
const has = (title: string, part: string) => { const t = ` ${wordsOf(title).join(" ")} `, p = wordsOf(part).join(" "); return !p || t.includes(` ${p} `); };
const key = (o: Pick<Offer, "language" | "feedLabel" | "offerId">) => `${o.language}~${o.feedLabel}~${o.offerId}`;
export const offerKey = key;

/** Offer text Google does not allow in a Shopping title. */
const PROMO = /\s*[([]?\b(?:free (?:shipping|delivery)|(?:best|lowest) price|buy now|shop now|limited (?:time )?offer|(?:flat |up ?to )?\d+ ?% off|on sale|hot sale|best ?seller)\b[)\]]?!*\s*/gi;
export const hasPromo = (s: string) => new RegExp(PROMO.source, "i").test(s);
export const isShouting = (s: string) => { const w = s.match(/\p{L}{2,}/gu) ?? []; return w.length >= 3 && w.every((x) => x === x.toUpperCase() && x !== x.toLowerCase()); };
const calm = (s: string) => s.replace(/\p{L}[\p{L}\p{M}'’]*/gu, (w, at: number) => (w.length <= 3 || /\d/.test(s[at - 1] ?? "") ? w : w[0] + w.slice(1).toLowerCase()));

/**
 * A clearer Shopping title made only from what the store already says (name, brand, colour, size) plus words a person typed.
 * No AI on purpose: Google wants AI-written titles in a separate field, which it ignores when the store sends a normal title.
 */
export function shoppingTitle(o: Pick<Offer, "title" | "brand" | "color" | "size">, addWords = ""): string {
  let t = squash(o.title);
  if (hasPromo(t)) t = squash(t.replace(PROMO, " ")).replace(/^[\s\-–|,:!]+|[\s\-–|,:]+$/g, "");
  if (isShouting(t)) t = calm(t);
  if (!t) return squash(o.title);
  const brand = squash(o.brand);
  if (brand && !has(t, brand) && brand.length + t.length + 1 <= TITLE_MAX) t = `${brand} ${t}`;
  // Whole parts only: a title is never cut in the middle of a word.
  for (const part of [squash(addWords), squash(o.color), squash(o.size)]) if (part && !has(t, part) && t.length + part.length + 3 <= TITLE_MAX) t = `${t} - ${part}`;
  return t;
}

export type TitleChange = Pick<Offer, "offerId" | "language" | "feedLabel" | "dataSource"> & { before: string; after: string };
/** New titles for every item of one product page. Items that already read well are left out. */
export function titleChanges(offers: Offer[], addWords = ""): TitleChange[] {
  return offers.filter((o) => o.title).map((o) => ({ offerId: o.offerId, language: o.language, feedLabel: o.feedLabel, dataSource: o.dataSource, before: o.title, after: shoppingTitle(o, addWords) })).filter((x) => x.after !== squash(x.before) && x.after.length <= TITLE_MAX);
}

/** Popular searches for the page with a word the Shopping title does not have. Whether a word fits the product is a person's call. */
export function missingSearches(title: string, queries: string[]): string[] {
  const own = new Set(wordsOf(title).map(stem));
  return queries.filter((q) => wordsOf(q).some((w) => w.length > 2 && !FILLER.has(w) && !own.has(stem(w)))).slice(0, 3);
}
const stem = (w: string) => (w.length > 3 ? w.replace(/(?<!s)s$/, "") : w);
const FILLER = new Set(["for", "the", "and", "with", "buy", "online", "price", "best", "near", "india", "from", "shop", "review", "reviews"]);

/** Average ad cost per sale across all Shopping products, or null without sales. */
export function averageCostPerSale(offers: Offer[]): number | null {
  const t = sumAds(offers);
  return t && t.conversions >= 1 ? t.spend / t.conversions : null;
}
export function sumAds(offers: Offer[]): AdNumbers | null {
  const a = offers.map((o) => o.ads).filter((x): x is AdNumbers => x !== null);
  return a.length ? a.reduce((s, x) => ({ spend: s.spend + x.spend, clicks: s.clicks + x.clicks, conversions: s.conversions + x.conversions, value: s.value + x.value }), { spend: 0, clicks: 0, conversions: 0, value: 0 }) : null;
}

/** Clicks and views in Shopping for all items of one product. Null when one item's are unknown: the others alone are not the total. */
export const sumViews = (offers: Pick<Offer, "clicks" | "impressions">[]) => offers.reduce<{ clicks: number; impressions: number } | null>((s, o) => (s && o.clicks !== null && o.impressions !== null ? { clicks: s.clicks + o.clicks, impressions: s.impressions + o.impressions } : null), { clicks: 0, impressions: 0 });

/** Everything worth doing for one product, most urgent first. */
export function productFindings(offers: Offer[], seo: SeoSide | null, avgCost: number | null, currency = "INR"): Finding[] {
  const out: Finding[] = [], add = (area: Finding["area"], text: string, fix: Finding["fix"] = "person") => out.push({ area, text, fix });
  const n = (f: (o: Offer) => boolean) => offers.filter(f).length, of = (x: number) => (offers.length > 1 ? ` (${x} of ${offers.length} items)` : "");
  const blocked = n((o) => o.status === "NOT_ELIGIBLE_OR_DISAPPROVED"), limited = n((o) => o.status === "ELIGIBLE_LIMITED");
  const problems = [...new Set(offers.flatMap((o) => o.issues))].slice(0, 2).join(", ");
  if (blocked) add("shopping", `Not showing in Shopping${of(blocked)}${problems ? `: ${problems}` : ""}`);
  else if (limited) add("shopping", `Limited in Shopping${of(limited)}${problems ? `: ${problems}` : ""}`);
  const ads = sumAds(offers);
  if (ads && ads.conversions < 0.5 && (avgCost ? ads.spend >= avgCost * 1.5 : ads.clicks >= 40)) add("ads", `${money(ads.spend, currency)} spent on Shopping ads, no sales in 30 days`);
  if (ads && ads.conversions >= 2 && seo && (seo.position === null || seo.position > 10)) add("seo", `Sells through ads, but ${seo.position === null ? "gets no views in free Google results" : enoughData(seo.impressions) ? `sits at position ${seo.position} in free Google results` : `was seen only ${seo.impressions === 1 ? "once" : `${seo.impressions} times`} in free Google results`}. Improve this page first`, "person");
  if (n((o) => hasPromo(o.title))) add("shopping", "Offer text in the Shopping title (Google does not allow it)", "hub");
  if (n((o) => isShouting(o.title))) add("shopping", "Shopping title in ALL CAPS", "hub");
  if (n((o) => !!o.brand && !has(o.title, o.brand))) add("shopping", "Brand missing from the Shopping title", "hub");
  if (n((o) => (!!o.color && !has(o.title, o.color)) || (!!o.size && !has(o.title, o.size)))) add("shopping", "Colour or size missing from the Shopping title", "hub");
  if (n((o) => !o.brand)) add("shopping", "No brand in the product data");
  if (n((o) => !o.gtin)) add("shopping", "No barcode number (GTIN) in the product data. Add it if the product has one");
  if (n((o) => o.description.length < 150)) add("shopping", "Product description missing or very short");
  if (seo) for (const i of seo.issues) add("seo", i, "hub");
  if (seo && seo.clicks >= 10 && offers.every((o) => o.impressions === 0) && !blocked) add("shopping", `${num(seo.clicks)} free Google clicks, but no views in Shopping`);
  return out;
}

/** Products to do first: blocked or wasting money, then the ones most people see. */
export function growthScore(r: Pick<GrowthRow, "offers" | "seo" | "findings">): number {
  if (!r.findings.length) return 0;
  const seen = r.offers.reduce((s, o) => s + (o.impressions ?? 0), 0) + (r.seo?.impressions ?? 0), spend = sumAds(r.offers)?.spend ?? 0;
  const urgent = r.findings.some((f) => f.area === "ads" || /^Not showing/.test(f.text)) ? 3 : 1;
  return Math.round((1 + Math.log10(1 + seen) + Math.log10(1 + spend)) * urgent * 100 + r.findings.length);
}

/** What is still open: titles and page text already drafted or just gone live are left out. A person's jobs stay until fixed. */
export const openFindings = (r: Pick<GrowthRow, "findings">, done: { title: boolean; page: boolean }) => r.findings.filter((f) => f.fix === "person" || !(f.area === "shopping" ? done.title : done.page));

const blocked = (f: Finding) => f.area === "shopping" && f.text.startsWith("Not showing");
export type Filter = "all" | "blocked" | "spend" | "titles" | "pages";
export const FILTERS: { key: Filter; label: string; test: (r: Pick<GrowthRow, "findings">) => boolean }[] = [
  { key: "all", label: "All", test: (r) => r.findings.length > 0 },
  { key: "blocked", label: "Not showing", test: (r) => r.findings.some(blocked) },
  { key: "spend", label: "Ads without sales", test: (r) => r.findings.some((f) => f.area === "ads") },
  { key: "titles", label: "Shopping title", test: (r) => r.findings.some((f) => f.area === "shopping" && f.fix === "hub") },
  { key: "pages", label: "Google text", test: (r) => r.findings.some((f) => f.area === "seo" && f.fix === "hub") },
];
/** Nobody read the linked account yet, so which products are showing is unknown, not none. Their clicks don't tell: those can be unknown in an account that was read. */
export const isUnread = (rows: Pick<GrowthRow, "offers">[]) => rows.length > 0 && rows.every((r) => r.offers.every((o) => o.status === null));
/** How many products each filter holds. Null for the products that are not showing when that is unknown. */
export const filterCounts = (rows: GrowthRow[]) => Object.fromEntries(FILTERS.map((f) => [f.key, f.key === "blocked" && isUnread(rows) ? null : rows.filter(f.test).length])) as Record<Filter, number | null>;
/** The two problems that cost sales or money now; everything else a person can do is a smaller tip. */
export const isUrgent = (f: Finding) => blocked(f) || f.area === "ads";

/** The titles a person just read and approved. One item: the text as they left it. Several: the suggested ones. */
export function approvedTitles(offers: Offer[], typed?: string): TitleChange[] {
  if (typed === undefined || offers.length !== 1) return titleChanges(offers);
  const [o] = offers, after = squash(typed);
  if (!after) throw new Error("The new title is empty.");
  if (after.length > TITLE_MAX) throw new Error(`The new title is too long (${after.length} of ${TITLE_MAX} characters).`);
  return after === squash(o.title) ? [] : [{ offerId: o.offerId, language: o.language, feedLabel: o.feedLabel, dataSource: o.dataSource, before: o.title, after }];
}

type SourceRef = { self?: boolean; supplementalDataSourceName?: string; primaryDataSourceName?: string };
/** The main feed's source order with the Hub's feed first. Null when it is already linked. Everything else keeps its place, and the feed itself is never dropped. */
export function linkedOrder(current: SourceRef[] | undefined, hubSource: string): SourceRef[] | null {
  const list = current ?? [];
  if (list.some((x) => x.supplementalDataSourceName === hubSource)) return null;
  return [{ supplementalDataSourceName: hubSource }, ...(list.length ? list : [{ self: true }])];
}

export type SentTitle = { key: string; title: string; previous: string | null };
/** Latest title the Hub sent for an item, from its live changes (newest first). */
export const lastSent = (live: { items: SentTitle[] }[], k: string): string | null => live.flatMap((c) => c.items).find((i) => i.key === k)?.title ?? null;

export function draftMessage(r: { products: number; shopping: number; seo: number; notes: string[] }): { ok?: string; error?: string } {
  const notes = r.notes.slice(0, 3).join(" ");
  if (!r.shopping && !r.seo) return { error: `Nothing drafted. ${notes || "The Hub has no title or page fix for these products. Add words to a title, or fix the listed problems in the store or Merchant Center."}` };
  return { ok: `To approve: ${r.shopping} Shopping title${r.shopping === 1 ? "" : "s"}, ${r.seo} page fix${r.seo === 1 ? "" : "es"}.${notes ? ` ${notes}` : ""}` };
}
