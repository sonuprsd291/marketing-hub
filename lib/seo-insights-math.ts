/**
 * Keyword and competitor insights (the Semrush / Ahrefs style reports) built from Search Console and live Google results.
 * Pure: no server imports, so scripts/test-seo-insights.mjs can import it.
 */
import { expectedCtr } from "./opportunity-rules";
import { redirectRisk } from "./seo-safe-rules";

/** One Search Console row for a single dimension (query, page, device or country). */
export type DimRow = { key: string; clicks: number; impressions: number; position: number };
/** One Search Console row for [query, page]. */
export type PageQueryRow = { query: string; page: string; clicks: number; impressions: number; position: number };

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;
const ratio = (a: number, b: number) => (b > 0 ? a / b : 0);

// ─── Position distribution ──────────────────────────────
export const POSITION_BANDS = [
  { key: "1-3", label: "1–3", max: 3 },
  { key: "4-10", label: "4–10", max: 10 },
  { key: "11-20", label: "11–20", max: 20 },
  { key: "21-50", label: "21–50", max: 50 },
  { key: "51+", label: "51+", max: Infinity },
] as const;
export type BandKey = (typeof POSITION_BANDS)[number]["key"];
export const bandOf = (position: number): BandKey => POSITION_BANDS.find((b) => position <= b.max)!.key;
export type Band = { key: BandKey; label: string; keywords: number; prevKeywords: number; clicks: number; impressions: number };

/** How many keywords rank in each position band now and in the previous period (Ahrefs "Organic positions"). */
export function positionDistribution(cur: DimRow[], prev: DimRow[], minImpressions = 1): Band[] {
  const count = (rows: DimRow[]) => {
    const m = new Map<BandKey, { n: number; clicks: number; impressions: number }>();
    for (const r of rows) {
      if (r.impressions < minImpressions || !(r.position > 0)) continue;
      const k = bandOf(r.position), x = m.get(k) ?? { n: 0, clicks: 0, impressions: 0 };
      x.n++; x.clicks += r.clicks; x.impressions += r.impressions; m.set(k, x);
    }
    return m;
  };
  const c = count(cur), p = count(prev);
  return POSITION_BANDS.map((b) => ({ key: b.key, label: b.label, keywords: c.get(b.key)?.n ?? 0, prevKeywords: p.get(b.key)?.n ?? 0, clicks: c.get(b.key)?.clicks ?? 0, impressions: c.get(b.key)?.impressions ?? 0 }));
}

// ─── Movers: improved, declined, new, lost ──────────────
export type Mover = { query: string; position: number | null; prevPosition: number | null; change: number | null; clicks: number; prevClicks: number; impressions: number; prevImpressions: number };
export type Movers = { improved: Mover[]; declined: Mover[]; gained: Mover[]; lost: Mover[]; enteredTop10: number; leftTop10: number; counts: { improved: number; declined: number; gained: number; lost: number } };

/**
 * Semrush-style position changes between two periods. Change is positive when the keyword moved up.
 * New = shown now but not (or barely) before; lost = shown before, not now. Tiny keywords are ignored so noise doesn't swamp the list.
 */
export function keywordMovers(cur: DimRow[], prev: DimRow[], o: { minImpressions?: number; minChange?: number; limit?: number } = {}): Movers {
  const minImpressions = o.minImpressions ?? 10, minChange = o.minChange ?? 1, limit = o.limit ?? 50;
  const before = new Map(prev.map((r) => [r.key, r])), now = new Map(cur.map((r) => [r.key, r]));
  const improved: Mover[] = [], declined: Mover[] = [], gained: Mover[] = [], lost: Mover[] = [];
  let enteredTop10 = 0, leftTop10 = 0;
  for (const r of cur) {
    const p = before.get(r.key);
    const m: Mover = { query: r.key, position: r1(r.position), prevPosition: p ? r1(p.position) : null, change: p ? r1(p.position - r.position) : null, clicks: r.clicks, prevClicks: p?.clicks ?? 0, impressions: r.impressions, prevImpressions: p?.impressions ?? 0 };
    if (r.impressions >= minImpressions && (!p || p.impressions < Math.max(2, minImpressions / 5))) gained.push(m);
    if (!p || Math.max(r.impressions, p.impressions) < minImpressions) continue;
    if (m.change! >= minChange) improved.push(m);
    else if (m.change! <= -minChange) declined.push(m);
    if (r.position <= 10 && p.position > 10) enteredTop10++;
    if (r.position > 10 && p.position <= 10) leftTop10++;
  }
  for (const p of prev) {
    if (p.impressions < minImpressions) continue;
    const r = now.get(p.key);
    if (r && r.impressions >= Math.max(2, minImpressions / 5)) continue;
    lost.push({ query: p.key, position: r ? r1(r.position) : null, prevPosition: r1(p.position), change: null, clicks: r?.clicks ?? 0, prevClicks: p.clicks, impressions: r?.impressions ?? 0, prevImpressions: p.impressions });
    if (p.position <= 10) leftTop10++;
  }
  // Biggest traffic effect first: a move on a big keyword matters more than a jump on a tiny one.
  const weight = (m: Mover) => Math.abs(m.change ?? 0) * Math.log10(10 + Math.max(m.impressions, m.prevImpressions));
  improved.sort((a, b) => weight(b) - weight(a)); declined.sort((a, b) => weight(b) - weight(a));
  gained.sort((a, b) => b.impressions - a.impressions); lost.sort((a, b) => b.prevImpressions - a.prevImpressions);
  return { improved: improved.slice(0, limit), declined: declined.slice(0, limit), gained: gained.slice(0, limit), lost: lost.slice(0, limit), enteredTop10, leftTop10, counts: { improved: improved.length, declined: declined.length, gained: gained.length, lost: lost.length } };
}

// ─── Branded vs non-branded ─────────────────────────────
const squash = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9ऀ-ॿ]+/g, "");
const GENERIC = new Set(["the", "and", "india", "pvt", "ltd", "private", "limited", "llp", "inc", "co", "company", "group", "www", "com", "in", "net", "org", "shop", "store", "online", "demo", "corp", "corporation", "enterprises", "enterprise", "industries", "international", "solutions", "services"]);
const nameWords = (name: string) => name.toLowerCase().split(/[^a-z0-9ऀ-ॿ]+/).filter((w) => w && !GENERIC.has(w));

/**
 * What marks a search as being for this brand: the full name (legal words such as "Pvt Ltd" dropped) and the domain name,
 * matched however they are spaced ("gabletop pak" = "Gable Top Pak"), plus words the team adds. Single words of a
 * multi-word name never count on their own: "Gable Top Pak" must not turn "gable top packaging" into a brand search.
 */
export function brandTerms(name: string, website?: string | null, extra: string[] = [], notBrand: string[] = []): string[] {
  const out = new Set<string>();
  const words = nameWords(name), full = squash(words.join(""));
  if (full.length >= 3) out.add(full);
  // When every word is generic ("The Packaging Company"), the whole name is the only brand signal.
  const whole = squash(name);
  if (full.length < 3 && whole.length >= 3) out.add(whole);
  const host = String(website ?? "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/:?#]/)[0];
  const root = squash(host.split(".")[0] ?? "");
  if (root.length >= 3) out.add(root);
  for (const e of extra) { const t = squash(e); if (t.length >= 2) out.add(t); }
  for (const n of notBrand) out.delete(squash(n));
  return [...out];
}
/** Brand terms with the client's own additions and exclusions (Client setup → Brand essentials). */
export const clientBrandTerms = (c: { name?: string | null; website?: string | null; brandSearch?: { terms?: string[]; notBrand?: string[] } | null }) =>
  brandTerms(c.name ?? "", c.website, c.brandSearch?.terms ?? [], c.brandSearch?.notBrand ?? []);
/** Long terms match anywhere once spaces are removed; short ones (abbreviations like "gtp") only as a whole word. */
export const isBranded = (query: string, terms: string[]) => {
  const q = squash(query), words = query.toLowerCase().split(/[^a-z0-9ऀ-ॿ]+/);
  return terms.some((t) => (t.length >= 5 ? q.includes(t) : words.includes(t)));
};
/** One per line or comma; for the brand words fields. */
export const termList = (raw: string | null | undefined) => [...new Set(String(raw ?? "").split(/[\n,]+/).map((x) => x.trim().toLowerCase()).filter((x) => x.length >= 2 && x.length <= 60))].slice(0, 40);

export type Split = { key: string; label: string; keywords: number; clicks: number; impressions: number; prevClicks: number; prevImpressions: number; ctr: number; position: number };
function splitBy(cur: DimRow[], prev: DimRow[], groups: { key: string; label: string }[], groupOf: (q: string) => string): Split[] {
  const acc = new Map(groups.map((g) => [g.key, { ...g, keywords: 0, clicks: 0, impressions: 0, prevClicks: 0, prevImpressions: 0, posSum: 0 }]));
  for (const r of cur) { const x = acc.get(groupOf(r.key)); if (!x) continue; x.keywords++; x.clicks += r.clicks; x.impressions += r.impressions; x.posSum += r.position * r.impressions; }
  for (const r of prev) { const x = acc.get(groupOf(r.key)); if (!x) continue; x.prevClicks += r.clicks; x.prevImpressions += r.impressions; }
  return [...acc.values()].map(({ posSum, ...x }) => ({ ...x, ctr: r2(ratio(x.clicks, x.impressions) * 100), position: r1(ratio(posSum, x.impressions)) }));
}
export const brandSplit = (cur: DimRow[], prev: DimRow[], terms: string[]) =>
  splitBy(cur, prev, [{ key: "brand", label: "Brand" }, { key: "generic", label: "Non-brand" }], (q) => (terms.length && isBranded(q, terms) ? "brand" : "generic"));

// ─── Search intent ──────────────────────────────────────
export const INTENTS = [
  { key: "brand", label: "Brand", hint: "Looking for this business by name" },
  { key: "local", label: "Local", hint: "Wants a nearby business: near me, or a city name" },
  { key: "buy", label: "Buy", hint: "Ready to buy, hire or get a price" },
  { key: "compare", label: "Compare", hint: "Comparing options before buying" },
  { key: "learn", label: "Learn", hint: "Looking for information" },
  { key: "product", label: "Product / service", hint: "Names something the site sells, without a buying or question word" },
  { key: "other", label: "Other", hint: "No clear signal and not about what the site sells" },
] as const;
export type Intent = (typeof INTENTS)[number]["key"];
const CITIES = "mumbai|delhi|new delhi|ncr|noida|gurgaon|gurugram|faridabad|ghaziabad|bangalore|bengaluru|chennai|hyderabad|secunderabad|pune|kolkata|ahmedabad|surat|vadodara|rajkot|jaipur|lucknow|kanpur|thane|navi mumbai|indore|bhopal|nagpur|nashik|coimbatore|madurai|kochi|cochin|trivandrum|thiruvananthapuram|chandigarh|ludhiana|amritsar|mohali|patna|ranchi|bhubaneswar|guwahati|visakhapatnam|vizag|vijayawada|mysore|mysuru|mangalore|goa|dehradun|varanasi|agra|meerut|raipur|jodhpur|udaipur|aurangabad|kota|ajmer";
const LOCAL = new RegExp(`\\b(near me|nearby|near by|closest|nearest|${CITIES})\\b`);
const QUESTION = /^(how|what|why|when|where|which|who|whom|whose|can|could|is|are|does|do|did|should|will|would|kya|kaise|kyu|kyon)\b/;
const BUY = /\b(buy|order|price|prices|pricing|cost|costs|rate|rates|cheap|cheapest|discount|offer|offers|deal|deals|sale|for sale|shop|purchase|online|wholesale|wholesaler|bulk|moq|supplier|suppliers|manufacturer|manufacturers|manufacturing|maker|makers|dealer|dealers|distributor|distributors|exporter|exporters|importer|importers|vendor|vendors|quote|quotation|hire|book|booking|rent|rental|service|services|repair|installation|company|companies|agency|agencies|contractor|contractors|kimat|keemat|delivery|coupon|catalogue|catalog)\b/;
const COMPARE = /\b(best|top \d+|top rated|top brands|top 10|vs|versus|review|reviews|rating|ratings|compare|comparison|alternative|alternatives|brands|which|recommended|rated|affordable|premium|list of)\b/;
const LEARN = /\b(how|what|why|when|where|who|kya|kaise|kyu|kyon|kaun|matlab|guide|tips|ideas|meaning|definition|define|tutorial|benefits|uses|use of|examples|example|difference|types|process|steps|explained|history|pdf|ppt|wiki|size chart|dimensions|specification|specifications)\b|\?/;
const STOP = new Set(["the", "and", "for", "with", "from", "near", "best", "top", "of", "in", "on", "to", "a", "an", "my", "your", "our", "me", "is", "are", "what", "how", "buy", "price", "online", "india", "indian"]);
const stem = (w: string) => w.replace(/(ies)$/, "y").replace(/(ses|xes|zes|ches|shes)$/, (m) => m.slice(0, -2)).replace(/(?<!s)s$/, "");
const contentWords = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w)).map(stem);
const SLUG_NOISE = new Set(["blog", "blogs", "category", "categories", "product", "products", "page", "pages", "tag", "tags", "html", "php", "amp", "index", "post", "posts", "news", "about", "contact", "home", "www", "http", "https", "com", "shop", "collection", "collections", "item", "default", "aspx"]);
/**
 * What the site sells, as stemmed words: from the AI profile (what you sell, priority keywords), tracked keywords and
 * the site's own page addresses. A search that uses these words with no other signal is about a product or service.
 */
export function productVocab(texts: (string | null | undefined)[], pages: string[] = [], brand: string[] = []): Set<string> {
  const out = new Set<string>();
  for (const t of texts) for (const w of contentWords(t ?? "")) out.add(w);
  for (const p of pages) { let path = p; try { path = new URL(p).pathname; } catch {} for (const w of contentWords(path.replace(/[-_/]+/g, " "))) if (!SLUG_NOISE.has(w)) out.add(w); }
  for (const b of brand) out.delete(b);
  return out;
}

/** Rule-based search intent. Brand first, then local, then question words, buy, compare, learn, then the site's own product words. */
export function intentOf(query: string, terms: string[] = [], vocab?: Set<string>): Intent {
  const q = query.toLowerCase();
  if (terms.length && isBranded(q, terms)) return "brand";
  if (LOCAL.test(q)) return "local";
  if (QUESTION.test(q) || q.trim().endsWith("?")) return "learn";
  if (BUY.test(q)) return "buy";
  if (COMPARE.test(q)) return "compare";
  if (LEARN.test(q)) return "learn";
  if (vocab?.size && contentWords(q).some((w) => vocab.has(w))) return "product";
  return "other";
}
export const intentMix = (cur: DimRow[], prev: DimRow[], terms: string[], vocab?: Set<string>) => splitBy(cur, prev, INTENTS.map((i) => ({ key: i.key, label: i.label })), (q) => intentOf(q, terms, vocab));

// ─── Click-through by position ──────────────────────────
export type CtrPoint = { position: number; clicks: number; impressions: number; ctr: number; expected: number; keywords: number };
/** This site's CTR at each page-one position against the usual CTR for that spot. Keywords below `minImpressions` are left out. */
export function ctrByPosition(rows: DimRow[], minImpressions = 10): CtrPoint[] {
  const by = new Map<number, { clicks: number; impressions: number; keywords: number }>();
  for (const r of rows) {
    if (r.impressions < minImpressions || !(r.position > 0) || r.position >= 10.5) continue;
    const p = Math.max(1, Math.round(r.position)), x = by.get(p) ?? { clicks: 0, impressions: 0, keywords: 0 };
    x.clicks += r.clicks; x.impressions += r.impressions; x.keywords++; by.set(p, x);
  }
  return Array.from({ length: 10 }, (_, i) => i + 1).map((p) => { const x = by.get(p) ?? { clicks: 0, impressions: 0, keywords: 0 }; return { position: p, ...x, ctr: r2(ratio(x.clicks, x.impressions) * 100), expected: expectedCtr(p) }; });
}

// ─── Top pages with keyword counts ──────────────────────
export type TopPage = { page: string; clicks: number; prevClicks: number; impressions: number; position: number; keywords: number; top10: number; topKeyword: string | null; topKeywordPosition: number | null };
/** Ahrefs "Top pages": each page's traffic plus how many keywords it ranks for and its best keyword. */
export function topPages(pages: DimRow[], prevPages: DimRow[], pq: PageQueryRow[], limit = 50): TopPage[] {
  const before = new Map(prevPages.map((r) => [r.key, r.clicks]));
  const kw = new Map<string, { keywords: number; top10: number; best: PageQueryRow | null }>();
  for (const r of pq) {
    const x = kw.get(r.page) ?? { keywords: 0, top10: 0, best: null };
    x.keywords++; if (r.position <= 10) x.top10++;
    if (!x.best || r.clicks > x.best.clicks || (r.clicks === x.best.clicks && r.impressions > x.best.impressions)) x.best = r;
    kw.set(r.page, x);
  }
  return [...pages].sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions).slice(0, limit).map((p) => {
    const k = kw.get(p.key);
    return { page: p.key, clicks: p.clicks, prevClicks: before.get(p.key) ?? 0, impressions: p.impressions, position: r1(p.position), keywords: k?.keywords ?? 0, top10: k?.top10 ?? 0, topKeyword: k?.best?.query ?? null, topKeywordPosition: k?.best ? r1(k.best.position) : null };
  });
}

// ─── Cannibalization ────────────────────────────────────
/** What kind of page a URL is, from its path. Used to tell "same job" overlaps (merge) from "different jobs" (sharpen). */
export type PageKind = "home" | "article" | "product" | "category" | "page";
export function pageKind(url: string): PageKind {
  let path = url;
  try { path = new URL(url).pathname; } catch { /* already a path */ }
  path = path.toLowerCase().replace(/\/+$/, "");
  if (!path || path === "/") return "home";
  if (/\/(blog|news|articles?|guides?|posts?|insights|resources|learn)(\/|$)|\/\d{4}\/\d{2}\//.test(path)) return "article";
  if (/\/(products?|p|shop|item|buy)\//.test(path)) return "product";
  if (/\/(category|categories|collections?|c)\/|\/(product-category|shop)$/.test(path)) return "category";
  return "page";
}
const KIND_NAME: Record<PageKind, string> = { home: "home page", article: "article", product: "product page", category: "category page", page: "service or info page" };
const aKind = (k: PageKind) => k === "home" ? "the home page" : `${/^[aeiou]/.test(KIND_NAME[k]) ? "an" : "a"} ${KIND_NAME[k]}`;

/** fine = Google has a clear favourite (or a brand search): nothing to do. merge = same kind of page, real harm. sharpen = different jobs, real harm. */
export type OverlapAction = "fine" | "merge" | "sharpen";
export type Cannibal = {
  query: string; impressions: number; clicks: number;
  pages: { page: string; impressions: number; clicks: number; position: number; share: number }[];
  action: OverlapAction; reason: string; harm: string[];
};
const shortPath = (u: string) => { try { return new URL(u).pathname || "/"; } catch { return u; } };
/**
 * Searches where two or more of the site's pages each take a real share of Google's impressions (10%+, top 30).
 * More than one page is not a problem on its own (Google's Mueller: not "just because it's more than 1"): an overlap needs
 * action only when it shows harm — no page on page one, Google switching which page it shows, or a split with no clear main page.
 * Then: same kind of page → merge into the stronger one; different kinds (article vs product) → sharpen each page's focus.
 */
export function cannibalization(pq: PageQueryRow[], o: { minImpressions?: number; minShare?: number; limit?: number; brand?: string[]; prev?: PageQueryRow[] } = {}): Cannibal[] {
  const minImpressions = o.minImpressions ?? 50, minShare = o.minShare ?? 0.1, limit = o.limit ?? 30, brand = o.brand ?? [];
  const group = (rows: PageQueryRow[]) => { const m = new Map<string, PageQueryRow[]>(); for (const r of rows) m.set(r.query, [...(m.get(r.query) ?? []), r]); return m; };
  const by = group(pq), prevBy = group(o.prev ?? []), byPage = new Map<string, PageQueryRow[]>();
  for (const r of pq) { const l = byPage.get(r.page); if (l) l.push(r); else byPage.set(r.page, [r]); }
  const out: Cannibal[] = [];
  for (const [query, rows] of by) {
    const impressions = rows.reduce((a, r) => a + r.impressions, 0);
    if (impressions < minImpressions || rows.length < 2) continue;
    const pages = rows.filter((r) => r.position <= 30 && r.impressions / impressions >= minShare)
      .sort((a, b) => b.impressions - a.impressions)
      .map((r) => ({ page: r.page, impressions: r.impressions, clicks: r.clicks, position: r1(r.position), share: r2(r.impressions / impressions) }));
    if (pages.length < 2) continue;
    const clicks = rows.reduce((a, r) => a + r.clicks, 0), top = pages[0], best = Math.min(...pages.map((p) => p.position));
    const prevTop = (prevBy.get(query) ?? []).sort((a, b) => b.impressions - a.impressions)[0];
    const harm: string[] = [];
    if (best > 10) harm.push("None of these pages is on Google's first page.");
    if (prevTop && prevTop.impressions >= 20 && shortPath(prevTop.page) !== shortPath(top.page) && pages.some((p) => shortPath(p.page) === shortPath(prevTop.page)))
      harm.push(`Google switched the page it shows most (was ${shortPath(prevTop.page)}).`);
    const clear = best <= 3 && (top.share >= 0.7 || (clicks >= 5 && top.clicks / clicks >= 0.8));
    if (top.share < 0.6 && best > 3) harm.push("Impressions are split with no clear main page.");
    let action: OverlapAction, reason: string;
    if (isBranded(query, brand)) { action = "fine"; reason = "Brand search: several of your pages showing is normal."; harm.length = 0; }
    else if (!harm.length || (clear && !harm.some((h) => h.startsWith("Google switched")))) { action = "fine"; reason = "Google has a clear favourite page; nothing to do."; harm.length = 0; }
    else {
      const [k1, k2] = [pageKind(top.page), pageKind(pages[1].page)];
      // A page that still earns clicks or top-20 rankings, for this or any other search, is never redirected away.
      const risk = redirectRisk((byPage.get(pages[1].page) ?? []), true);
      if (k1 === k2 && k1 !== "home" && risk.level === "loses") { action = "sharpen"; reason = `Keep both and link ${shortPath(pages[1].page)} to ${shortPath(top.page)}, with a different main search for each. A redirect${risk.clicks ? ` could lose ${risk.clicks} click${risk.clicks === 1 ? "" : "s"}` : ""}${risk.searches.length ? `${risk.clicks ? " and" : " could lose"} ${risk.searches.length} top-20 ranking${risk.searches.length === 1 ? "" : "s"}` : ""}.`; }
      else if (k1 === k2 && k1 !== "home") { action = "merge"; reason = `Both are ${KIND_NAME[k1]}s for the same search. ${shortPath(pages[1].page)} has no clicks or top-20 rankings to lose: combine the useful parts into ${shortPath(top.page)}, then redirect it there.`; }
      else { action = "sharpen"; reason = `These pages do different jobs: ${shortPath(top.page)} is ${aKind(k1)}, ${shortPath(pages[1].page)} is ${aKind(k2)}. Keep both: make each clearly about its own search, and link ${shortPath(pages[1].page)} to ${shortPath(top.page)} with this search as the link text.`; }
    }
    out.push({ query, impressions, clicks, pages, action, reason, harm });
  }
  // Searches that need action first, then by impressions.
  return out.sort((a, b) => Number(a.action === "fine") - Number(b.action === "fine") || b.impressions - a.impressions).slice(0, limit);
}

// ─── Traffic value ──────────────────────────────────────
export type Bid = { lowBid: number | null; highBid: number | null };
/** Ahrefs-style traffic value: what the same clicks would cost as Google Ads, for keywords with a known top-of-page bid. */
export function trafficValue(rows: DimRow[], bids: Map<string, Bid>, norm: (s: string) => string = (s) => s) {
  let value = 0, clicks = 0, keywords = 0;
  for (const r of rows) {
    const b = bids.get(norm(r.key));
    const cpc = b ? (b.lowBid != null && b.highBid != null ? (b.lowBid + b.highBid) / 2 : b.highBid ?? b.lowBid) : null;
    if (cpc == null || !(cpc > 0)) continue;
    value += cpc * r.clicks; clicks += r.clicks; keywords++;
  }
  const total = rows.reduce((a, r) => a + r.clicks, 0);
  return { value: Math.round(value), clicks, keywords, coverage: r2(ratio(clicks, total)) };
}

// ─── Breakdown (device, country) ────────────────────────
export type Breakdown = { key: string; clicks: number; prevClicks: number; impressions: number; ctr: number; position: number; share: number };
export function breakdown(cur: DimRow[], prev: DimRow[], limit = 10): Breakdown[] {
  const before = new Map(prev.map((r) => [r.key, r.clicks]));
  const total = cur.reduce((a, r) => a + r.clicks, 0);
  return [...cur].sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions).slice(0, limit)
    .map((r) => ({ key: r.key, clicks: r.clicks, prevClicks: before.get(r.key) ?? 0, impressions: r.impressions, ctr: r2(ratio(r.clicks, r.impressions) * 100), position: r1(r.position), share: r2(ratio(r.clicks, total)) }));
}
const COUNTRIES: Record<string, string> = { ind: "India", usa: "United States", gbr: "United Kingdom", are: "UAE", aus: "Australia", can: "Canada", sgp: "Singapore", sau: "Saudi Arabia", npl: "Nepal", bgd: "Bangladesh", pak: "Pakistan", lka: "Sri Lanka", deu: "Germany", fra: "France", nld: "Netherlands", qat: "Qatar", kwt: "Kuwait", omn: "Oman", mys: "Malaysia", phl: "Philippines", idn: "Indonesia", zaf: "South Africa", nga: "Nigeria", ken: "Kenya", nzl: "New Zealand", irl: "Ireland", ita: "Italy", esp: "Spain", jpn: "Japan", chn: "China", hkg: "Hong Kong", bhr: "Bahrain" };
export const countryName = (code: string) => COUNTRIES[code.toLowerCase()] ?? code.toUpperCase();
export const deviceName = (d: string) => ({ DESKTOP: "Desktop", MOBILE: "Mobile", TABLET: "Tablet" } as Record<string, string>)[d.toUpperCase()] ?? d;

// ─── Live Google results: competitors and share of voice ─
export type SerpOrganic = { type?: string; rank_group?: number; domain?: string; url?: string };
export const domainOf = (u: string | null | undefined) => {
  const s = String(u ?? "").trim();
  if (!s) return "";
  try { return new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; }
};
/** The best organic position per domain in one results page, top `depth` only. */
export function serpDomains(items: SerpOrganic[] | null | undefined, depth = 20): { domain: string; position: number; url: string | null }[] {
  const best = new Map<string, { domain: string; position: number; url: string | null }>();
  for (const it of items ?? []) {
    if (it.type !== "organic" || !it.rank_group || it.rank_group > depth) continue;
    const domain = domainOf(it.domain || it.url);
    if (!domain) continue;
    const cur = best.get(domain);
    if (!cur || it.rank_group < cur.position) best.set(domain, { domain, position: it.rank_group, url: it.url ?? null });
  }
  return [...best.values()].sort((a, b) => a.position - b.position);
}

export type SerpKeyword = { keyword: string; searches: number | null; results: { domain: string; position: number; url?: string | null }[] };
export type Competitor = { domain: string; share: number; clicks: number; keywords: number; top3: number; top10: number; avgPosition: number; isClient: boolean };
/** A domain belongs to the client when it is the client's host or a subdomain of it. */
export const sameSite = (domain: string, host: string) => !!host && (domain === host || domain.endsWith(`.${host}`));

/**
 * Ahrefs-style share of voice over the tracked keywords: each result gets the clicks its position usually earns
 * (search volume × typical CTR), and a domain's share is its part of all those clicks. Keywords with no volume count as 10 searches.
 */
export function shareOfVoice(rows: SerpKeyword[], clientHost: string, o: { limit?: number; minVolume?: number } = {}): { competitors: Competitor[]; client: Competitor | null; totalClicks: number } {
  const minVolume = o.minVolume ?? 10;
  const acc = new Map<string, { clicks: number; keywords: number; top3: number; top10: number; posSum: number }>();
  let total = 0;
  for (const k of rows) {
    const vol = Math.max(k.searches ?? minVolume, minVolume);
    for (const r of k.results) {
      const domain = sameSite(r.domain, clientHost) ? clientHost : r.domain;
      const clicks = (vol * expectedCtr(r.position)) / 100;
      const x = acc.get(domain) ?? { clicks: 0, keywords: 0, top3: 0, top10: 0, posSum: 0 };
      x.clicks += clicks; x.keywords++; x.posSum += r.position; if (r.position <= 3) x.top3++; if (r.position <= 10) x.top10++;
      acc.set(domain, x); total += clicks;
    }
  }
  const all = [...acc].map(([domain, x]) => ({ domain, share: r2(ratio(x.clicks, total) * 100), clicks: Math.round(x.clicks), keywords: x.keywords, top3: x.top3, top10: x.top10, avgPosition: r1(ratio(x.posSum, x.keywords)), isClient: domain === clientHost }))
    .sort((a, b) => b.clicks - a.clicks || a.avgPosition - b.avgPosition);
  return { competitors: all.slice(0, o.limit ?? 25), client: all.find((c) => c.isClient) ?? null, totalClicks: Math.round(total) };
}

export type GapRow = { keyword: string; searches: number | null; clientPosition: number | null; leader: string; leaderPosition: number; leaderUrl: string | null; competitorsAhead: number };
/** Semrush "keyword gap" over tracked keywords: a competitor is on page one and the client is not, or ranks below them. */
export function keywordGap(rows: SerpKeyword[], clientHost: string, limit = 50): GapRow[] {
  const out: GapRow[] = [];
  for (const k of rows) {
    const mine = k.results.filter((r) => sameSite(r.domain, clientHost)).sort((a, b) => a.position - b.position)[0];
    const others = k.results.filter((r) => !sameSite(r.domain, clientHost) && r.position <= 10).sort((a, b) => a.position - b.position);
    if (!others.length || (mine && mine.position <= others[0].position)) continue;
    const ahead = others.filter((r) => !mine || r.position < mine.position);
    if (mine && mine.position <= 3) continue;
    out.push({ keyword: k.keyword, searches: k.searches, clientPosition: mine?.position ?? null, leader: others[0].domain, leaderPosition: others[0].position, leaderUrl: others[0].url ?? null, competitorsAhead: ahead.length });
  }
  // Keywords where the site is missing completely, then the biggest search volume.
  return out.sort((a, b) => Number(a.clientPosition !== null) - Number(b.clientPosition !== null) || (b.searches ?? 0) - (a.searches ?? 0)).slice(0, limit);
}

// ─── CSV ────────────────────────────────────────────────
/** CSV with formula injection blocked: search terms are typed by strangers, so a leading = + - @ is neutralised. */
export function toCsv(head: string[], rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    if (v === null || v === undefined) return "";
    if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

// ─── Client report summary ──────────────────────────────
export type ReportKeywords = {
  bands: { label: string; keywords: number; prevKeywords: number }[];
  enteredTop10: number; leftTop10: number;
  improved: { query: string; position: number | null; prevPosition: number | null; change: number | null }[];
  declined: { query: string; position: number | null; prevPosition: number | null; change: number | null }[];
};
/** The short keyword section of a client report: positions per band and the five biggest moves each way. */
export function reportKeywordSummary(cur: DimRow[], prev: DimRow[]): ReportKeywords {
  const m = keywordMovers(cur, prev, { minImpressions: 20, limit: 5 });
  const slim = (l: Mover[]) => l.map((x) => ({ query: x.query, position: x.position, prevPosition: x.prevPosition, change: x.change }));
  return { bands: positionDistribution(cur, prev).map((b) => ({ label: b.label, keywords: b.keywords, prevKeywords: b.prevKeywords })), enteredTop10: m.enteredTop10, leftTop10: m.leftTop10, improved: slim(m.improved), declined: slim(m.declined) };
}
