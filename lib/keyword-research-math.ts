/**
 * Keyword research: ideas from seed keywords or a web page, with search volume, intent and an opportunity score.
 * Pure (no server imports) so scripts/test-keyword-research.mjs can import it.
 */
import { isLowCtr } from "./ctr-benchmark";
import { parseVolumes, parseDfsVolumes, type PlannerMetrics, type DfsVolumeResult, type Volume } from "./keyword-data-math";
import { enoughData, sumVolumes, TOO_LITTLE } from "./seo-number-rules";
import { normKeyword, parseKeywords } from "./rank-math";

export const MAX_SEEDS = 10;
/** Ideas kept per search: enough for a real plan, small enough to save and render. */
export const MAX_IDEAS = 1000;
/** Searches kept per client; older ones are removed. */
export const KEEP_SEARCHES = 20;
/** DataForSEO "keywords for keywords / site" live price per request (US dollars). The charged cost is what gets recorded. */
export const IDEAS_PRICE_PER_REQUEST_USD = 0.075;

export type Intent = "buy" | "local" | "compare" | "learn" | "general";
export const INTENT_LABEL: Record<Intent, string> = { buy: "Ready to buy", local: "Nearby", compare: "Comparing", learn: "Learning", general: "Mixed" };
export const INTENT_HELP: Record<Intent, string> = {
  buy: "Wants a price, a supplier or the service now. Best for service and product pages.",
  local: "Looking for someone close by. Best for Google Business Profile and location pages.",
  compare: "Weighing options. Best for comparison and “best of” pages.",
  learn: "Wants an answer. Best for articles and FAQs.",
  general: "Intent isn't clear from the words alone.",
};
export type Idea = Volume;
export type ResearchInput = { seeds: string[]; url: string | null };

/** Seed keywords from a pasted list (one per line or comma separated): cleaned, unique, at most 10. */
export const parseSeeds = (raw: string) => parseKeywords(raw, MAX_SEEDS).filter((k) => k.length <= 80);

/** A page to read keyword ideas from: http(s) only, no credentials. Empty or invalid → null. */
export function cleanSeedUrl(raw: unknown): string | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || !u.hostname.includes(".")) return null;
    u.hash = "";
    return u.toString().slice(0, 500);
  } catch { return null; }
}

export function researchInput(seedsRaw: string, urlRaw: unknown): ResearchInput {
  const seeds = parseSeeds(seedsRaw), url = cleanSeedUrl(urlRaw);
  if (String(urlRaw ?? "").trim() && !url) throw new Error("That website address doesn't look right. Use a full address like https://example.com/page.");
  if (!seeds.length && !url) throw new Error("Type at least one keyword or a website address.");
  return { seeds, url };
}

/** Keyword Planner GenerateKeywordIdeas body: keywords, a page, or both. */
export function plannerSeed(input: ResearchInput): Record<string, unknown> {
  if (input.seeds.length && input.url) return { keywordAndUrlSeed: { url: input.url, keywords: input.seeds } };
  if (input.url) return { urlSeed: { url: input.url } };
  return { keywordSeed: { keywords: input.seeds } };
}

export type PlannerIdea = { text?: string; closeVariants?: string[]; keywordIdeaMetrics?: PlannerMetrics };
const uniq = (list: (string | undefined)[]) => [...new Set(list.filter((k): k is string => Boolean(k)).map(normKeyword).filter((k) => k.length >= 2))];

/** Keyword Planner ideas → one row per idea (close variants fold into their idea), seeds first, at most MAX_IDEAS. */
export function ideasFromPlanner(results: PlannerIdea[], seeds: string[] = [], max = MAX_IDEAS): Idea[] {
  const asHistorical = results.map((r) => ({ text: r.text, closeVariants: r.closeVariants, keywordMetrics: r.keywordIdeaMetrics }));
  return seedsFirst(parseVolumes(asHistorical, uniq(results.map((r) => r.text)), normKeyword), seeds, max);
}

/** DataForSEO keyword ideas → the same rows. */
export function ideasFromDfs(results: DfsVolumeResult[], seeds: string[] = []): Idea[] {
  return seedsFirst(parseDfsVolumes(results, uniq(results.map((r) => r.keyword)), normKeyword), seeds);
}

function seedsFirst(rows: Idea[], seeds: string[], max = MAX_IDEAS): Idea[] {
  const s = new Set(seeds.map(normKeyword));
  return [...rows.filter((r) => s.has(r.keyword)), ...rows.filter((r) => !s.has(r.keyword)).sort((a, b) => (b.searches ?? -1) - (a.searches ?? -1))].slice(0, max);
}

// ─── Intent ─────────────────────────────────────────────
const QUESTION = /^(how|what|why|when|where|which|who|whom|whose|can|could|is|are|does|do|did|should|will|would)\b/;
const LOCAL = /\b(near me|nearby|near by|closest|nearest)\b/;
const BUY = /\b(price|prices|pricing|bulk|moq|quote|catalogue|catalog|cost|costs|rate|rates|buy|purchase|order|online|shop|store|cheap|cheapest|affordable|discount|offer|offers|deal|deals|sale|for sale|wholesale|wholesaler|supplier|suppliers|manufacturer|manufacturers|dealer|dealers|distributor|distributors|exporter|exporters|hire|rent|rental|book|booking|quote|quotation|service|services|repair|repairs|installation|company|companies|agency|agencies|contractor|contractors|consultant|consultants|near)\b/;
const COMPARE = /\b(best|top|vs|versus|review|reviews|rating|ratings|compare|comparison|alternative|alternatives|brands|list of)\b/;
const LEARN = /\b(guide|tips|ideas|meaning|benefits|examples|tutorial|uses|types|difference|definition|explained|steps|checklist|template|course|learn|pdf)\b/;

/** What the searcher most likely wants, from the words alone. */
export function keywordIntent(keyword: string): Intent {
  const k = normKeyword(keyword);
  if (LOCAL.test(k)) return "local";
  if (QUESTION.test(k) || k.endsWith("?")) return "learn";
  if (BUY.test(k)) return "buy";
  if (COMPARE.test(k)) return "compare";
  if (LEARN.test(k)) return "learn";
  return "general";
}
export const isQuestion = (keyword: string) => QUESTION.test(normKeyword(keyword)) || keyword.trim().endsWith("?");

// ─── Opportunity ────────────────────────────────────────
/** Commercial first: buying, local and comparing searches lead; questions rank well below them. */
const INTENT_WEIGHT: Record<Intent, number> = { buy: 1, local: 1, compare: 0.85, learn: 0.35, general: 0.55 };
export const COMMERCIAL_INTENTS: Intent[] = ["buy", "local", "compare"];

/**
 * Commercial = someone close to paying: buying, local or comparing words, or advertisers paying for the click
 * (high ad competition or a top-of-page bid). Questions ("how to…") never count, even with bids.
 */
export function isCommercial(i: { keyword: string; intent: Intent; competition: Idea["competition"]; competitionIndex: number | null; highBid: number | null }): boolean {
  if (COMMERCIAL_INTENTS.includes(i.intent)) return true;
  if (i.intent === "learn" || isQuestion(i.keyword)) return false;
  return i.competition === "high" || (i.competitionIndex ?? 0) >= 50 || (i.highBid ?? 0) > 0;
}

/** Where the client stands on Google for a keyword, and what that means for the plan. */
export function standing(position: number | null | undefined): { factor: number; label: string } {
  if (position === null || position === undefined || !(position > 0)) return { factor: 0.7, label: "Not ranking: needs a page" };
  if (position <= 3) return { factor: 0.15, label: "Already top 3" };
  if (position <= 10) return { factor: 0.8, label: "Page 1: push into top 3" };
  if (position <= 20) return { factor: 1, label: "Page 2: quick win" };
  return { factor: 0.85, label: "Ranks low: improve the page" };
}

/**
 * 0–100: how worth planning a keyword is. More searches, a buying intent and a position just off page one score highest;
 * keywords already in the top 3 score lowest (the work is done). Unknown volume scores 0.
 */
export function opportunityScore(i: { searches: number | null; intent: Intent; position?: number | null; commercial?: boolean }): number {
  if (!i.searches) return 0;
  const volume = Math.min(1, Math.log10(i.searches + 1) / 5);
  // A "mixed" keyword that advertisers pay for is treated as commercial.
  const weight = i.commercial && i.intent === "general" ? 0.9 : INTENT_WEIGHT[i.intent];
  return Math.round(100 * volume * weight * standing(i.position).factor);
}

/** Change over the last 12 months: last 3 months vs the same 3 a year back, when both exist. Null = not enough data. */
export function trendChange(trend: number[]): number | null {
  if (trend.length < 12) return null;
  const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);
  const before = sum(trend.slice(0, 3)), after = sum(trend.slice(-3));
  if (before <= 0) return after > 0 ? 1 : null;
  return Math.round(((after - before) / before) * 100) / 100;
}

// ─── Table rows ─────────────────────────────────────────
export type IdeaRow = Idea & { brand: Brand; brandName: string | null; length: KeywordLength; goalFit: boolean; gsc: GscInfo | null; gscStatus: GscStatus; page: string | null; impressions: number; estimated: boolean; intent: Intent; commercial: boolean; question: boolean; words: number; /** Null without `gsc`: not ranking. Null with it: seen, but too rarely for a position. */ position: number | null; clicks: number; tracked: boolean; score: number; standing: string; change: number | null };

/** Search Console data for one keyword: full (query × page, from the search) or totals only (older searches). */
export type GscLike = { position: number; clicks: number; impressions: number; ctr?: number; page?: string | null; pages?: GscPage[] };
const asGsc = (g: GscLike | undefined): GscInfo | null => g && g.position > 0 ? { clicks: g.clicks, impressions: g.impressions, position: g.position, ctr: g.ctr ?? 0, page: g.page ?? null, pages: g.pages ?? [] } : null;

/**
 * Adds intent, commercial flag, the client's Search Console position, page and status, whether it's tracked and the opportunity score.
 * Keywords with no monthly searches use a floor estimated from Search Console impressions.
 */
export function ideaRows(ideas: Idea[], gscMap: Map<string, GscLike>, tracked: Set<string>, goal: string[] = [], brands: BrandTerms = NO_BRANDS): IdeaRow[] {
  return ideas.map((i) => {
    const b = brandOf(i.keyword, brands);
    const intent = keywordIntent(i.keyword), gsc = asGsc(gscMap.get(i.keyword));
    const position = gsc && enoughData(gsc.impressions) ? Math.round(gsc.position * 10) / 10 : null;
    const commercial = isCommercial({ ...i, intent });
    // Totals without pages cover 28 days, not the 90 an estimate is worked out from.
    const est = searchesOrEstimate(i.searches, gsc?.pages.length ? gsc : null), goalFit = fitsGoal(i.keyword, goal);
    // Goal-matching keywords get a quarter more: the research is for that goal.
    // Another company's brand: people want that brand, not the client, so half the opportunity.
    const score = Math.min(100, Math.round(opportunityScore({ searches: est, intent, position, commercial }) * (goalFit ? 1.25 : 1) * (b.brand === "competitor" ? 0.5 : 1)));
    return { ...i, brand: b.brand, brandName: b.name, length: keywordLength(i.keyword), goalFit, gsc, gscStatus: gscStatus(gsc), page: gsc?.page ?? null, impressions: gsc?.impressions ?? 0, estimated: i.searches === null && est !== null,
      intent, commercial, question: isQuestion(i.keyword), words: i.keyword.split(" ").length, position, clicks: gsc?.clicks ?? 0, tracked: tracked.has(i.keyword),
      score, standing: gsc && position === null ? "Too little data for a position" : standing(position).label, change: trendChange(i.trend) };
  });
}

export type IdeaFilter = { include?: string; exclude?: string; minSearches?: number; maxSearches?: number; intents?: Intent[]; questions?: boolean; commercialOnly?: boolean; goalOnly?: boolean; gscStatuses?: GscStatus[]; mapped?: "yes" | "no"; hideTracked?: boolean; hideTop3?: boolean; minWords?: number; brands?: Brand[]; lengths?: KeywordLength[] };
const words = (s: string | undefined) => normKeyword(s ?? "").split(/[\s,]+/).filter(Boolean);

/** Include = every word must appear; exclude = none may. */
export function filterIdeas(rows: IdeaRow[], f: IdeaFilter): IdeaRow[] {
  const inc = words(f.include), exc = words(f.exclude);
  return rows.filter((r) =>
    inc.every((w) => r.keyword.includes(w)) && !exc.some((w) => r.keyword.includes(w))
    && (!f.minSearches || (r.searches ?? 0) >= f.minSearches) && (!f.maxSearches || (r.searches ?? 0) <= f.maxSearches)
    && (!f.intents?.length || f.intents.includes(r.intent)) && (!f.questions || r.question)
    && (!f.commercialOnly || r.commercial) && (!f.goalOnly || r.goalFit) && (!f.gscStatuses?.length || f.gscStatuses.includes(r.gscStatus)) && (!f.mapped || (f.mapped === "yes") === Boolean(r.page)) && (!f.hideTracked || !r.tracked) && (!f.hideTop3 || r.position === null || r.position > 3)
    && (!f.minWords || r.words >= f.minWords) && (!f.brands?.length || f.brands.includes(r.brand)) && (!f.lengths?.length || f.lengths.includes(r.length)));
}

export type IdeaSort = "score" | "searches" | "keyword" | "position" | "cpc" | "competition" | "impressions";
export const cpcOf = (r: Pick<Idea, "lowBid" | "highBid">) => r.lowBid !== null && r.highBid !== null ? (r.lowBid + r.highBid) / 2 : r.highBid ?? r.lowBid;

/** `commercialFirst`: commercial keywords above the rest, whatever the column; ties keep the column's order. */
export function sortIdeas(rows: IdeaRow[], by: IdeaSort, desc = true, commercialFirst = false): IdeaRow[] {
  const val = (r: IdeaRow): number | string | null => by === "keyword" ? r.keyword : by === "searches" ? r.searches : by === "position" ? r.position : by === "cpc" ? cpcOf(r) : by === "competition" ? r.competitionIndex : by === "impressions" ? r.impressions : r.score;
  return [...rows].sort((a, b) => {
    if (commercialFirst && a.commercial !== b.commercial) return a.commercial ? -1 : 1;
    const x = val(a), y = val(b);
    if (x === null && y === null) return 0;
    if (x === null) return 1; // unknowns last either way
    if (y === null) return -1;
    const c = typeof x === "string" ? x.localeCompare(String(y)) : x - (y as number);
    return desc ? -c : c;
  });
}

/** Top words shared by many ideas (seed words left out): quick filters that work like topic groups. */
export function topicWords(rows: Pick<Idea, "keyword">[], seeds: string[], max = 12): { word: string; count: number }[] {
  const skip = new Set([...seeds.flatMap((s) => s.split(" ")), ...STOP]);
  const n = new Map<string, number>();
  for (const r of rows) for (const w of new Set(r.keyword.split(" "))) if (w.length > 2 && !skip.has(w) && !/^\d+$/.test(w)) n.set(w, (n.get(w) ?? 0) + 1);
  return [...n].filter(([, c]) => c >= 3).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, max).map(([word, count]) => ({ word, count }));
}
const STOP = ["the", "and", "for", "with", "from", "you", "your", "are", "how", "what", "why", "when", "where", "which", "who", "can", "does", "near", "best", "top", "in", "of", "to", "is", "a", "an", "on", "me", "my", "vs", "or"];

/** A keyword's position for a list: the figure, “Too little data”, or null when the site doesn't show for it. */
export const positionOf = (r: Pick<IdeaRow, "position" | "gsc">) => r.position ?? (r.gsc ? TOO_LITTLE : null);

/** CSV of the rows shown, ready for a spreadsheet. */
export function ideasCsv(rows: IdeaRow[], currency: string): string {
  const esc = (v: unknown) => { const s = v === null || v === undefined ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const head = ["Keyword", "Monthly searches", "Intent", "Commercial", "Brand", "Opportunity", "Your position", "Tracked", "Ad competition", `Low bid (${currency})`, `High bid (${currency})`, "12-month change %"];
  return [head, ...rows.map((r) => [r.keyword, r.searches, INTENT_LABEL[r.intent], r.commercial ? "yes" : "no", r.brandName ?? BRAND_LABEL[r.brand], r.score, positionOf(r), r.tracked ? "yes" : "no", r.competition, r.lowBid, r.highBid, r.change === null ? "" : Math.round(r.change * 100)])]
    .map((line) => line.map(esc).join(",")).join("\n");
}

/** A working title for an article built around the chosen keywords: the biggest one, in sentence case. */
export function articleTitle(keywords: { keyword: string; searches: number | null }[]): string {
  const top = [...keywords].sort((a, b) => (b.searches ?? -1) - (a.searches ?? -1))[0]?.keyword ?? "";
  if (!top) return "";
  const t = top.charAt(0).toUpperCase() + top.slice(1);
  return (isQuestion(top) ? t.replace(/\?*$/, "?") : t).slice(0, 180);
}

// ─── AI strategy ────────────────────────────────────────
export const PAGE_TYPES = ["service", "product", "category", "location", "article", "comparison", "faq", "home"] as const;
export type PageType = (typeof PAGE_TYPES)[number];
export const PAGE_TYPE_LABEL: Record<PageType, string> = { service: "Service page", product: "Product page", category: "Category page", location: "Location page", article: "Article", comparison: "Comparison page", faq: "FAQ section", home: "Home page" };
export type StrategyCluster = {
  name: string; intent: Intent; commercial?: boolean;
  /** How the page was chosen: by the AI, or from Search Console (where Google already shows the site). */
  mappedBy?: "ai" | "search_console" | null;
  /** The client's pages that split this cluster's impressions (2+ = consolidate). */
  split?: string[]; pageType: PageType; action: "new" | "improve"; page: string | null;
  priority: 1 | 2 | 3; why: string; keywords: string[]; searches: number;
};
export type KeywordStrategy = {
  summary: string; clusters: StrategyCluster[]; quickWins: string[];
  skipped: { keyword: string; why: string }[]; gaps: string[]; profileMissing: string[]; createdAt: string;
  /** Other companies' brand names the AI spotted in the keywords (older plans have none). */
  brands?: string[];
};
export type AiSeeds = { seeds: { keyword: string; intent: Intent; why: string }[]; note: string };

const str = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const intentOf = (v: unknown, keyword = ""): Intent => (["buy", "local", "compare", "learn", "general"] as const).find((i) => i === v) ?? keywordIntent(keyword);

/** AI seed suggestions → at most MAX_SEEDS clean, unique keywords; anything else dropped. */
export function cleanAiSeeds(raw: unknown): AiSeeds {
  const r = (raw ?? {}) as { seeds?: unknown; note?: unknown };
  const seen = new Set<string>();
  const seeds = (Array.isArray(r.seeds) ? r.seeds : []).flatMap((s) => {
    const o = (typeof s === "string" ? { keyword: s } : s ?? {}) as { keyword?: unknown; intent?: unknown; why?: unknown };
    const keyword = normKeyword(str(o.keyword, 80));
    if (keyword.length < 2 || seen.has(keyword)) return [];
    seen.add(keyword);
    return [{ keyword, intent: intentOf(o.intent, keyword), why: str(o.why, 200) }];
  });
  // Commercial first, at most 2 informational seeds (whatever the AI returned).
  const rank = (i: Intent) => COMMERCIAL_INTENTS.includes(i) ? 0 : i === "general" ? 1 : 2;
  const ordered = [...seeds].sort((a, b) => rank(a.intent) - rank(b.intent));
  const learn = ordered.filter((x) => x.intent === "learn").slice(0, 2);
  return { seeds: ordered.filter((x) => x.intent !== "learn" || learn.includes(x)).slice(0, MAX_SEEDS), note: str(r.note, 400) };
}

/**
 * AI strategy → only keywords that are really in the research (no invented volumes), each keyword in one cluster,
 * clusters sorted by priority then searches. Pages must be on the client's own site.
 */
export function cleanStrategy(raw: unknown, ideas: Idea[], site: string | null, profileMissing: string[] = [], now = new Date(), gsc: Map<string, GscInfo> = new Map()): KeywordStrategy {
  const r = (raw ?? {}) as Record<string, unknown>;
  const vol = new Map(ideas.map((i) => [i.keyword, i]));
  const money = new Map(ideas.map((i) => [i.keyword, isCommercial({ ...i, intent: keywordIntent(i.keyword) })]));
  const used = new Set<string>();
  const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
  const siteHost = site ? host(/^https?:\/\//.test(site) ? site : `https://${site}`) : "";
  const known = (list: unknown, max: number) => (Array.isArray(list) ? list : []).map((k) => normKeyword(str(k, 120))).filter((k) => vol.has(k)).slice(0, max);
  const clusters = (Array.isArray(r.clusters) ? r.clusters : []).flatMap((c): StrategyCluster[] => {
    const o = (c ?? {}) as Record<string, unknown>;
    const keywords = known(o.keywords, 40).filter((k) => !used.has(k) && (used.add(k), true));
    const name = str(o.name, 80);
    if (!name || !keywords.length) return [];
    const pageRaw = str(o.page, 500);
    const aiPage = pageRaw && siteHost && host(pageRaw).endsWith(siteHost) ? pageRaw : null;
    // Search Console decides when it can: the page Google already shows for most of these keywords.
    const mapped = clusterPage(keywords, gsc);
    const page = mapped.page ?? aiPage;
    const mappedBy = mapped.page ? "search_console" as const : aiPage ? "ai" as const : null;
    const pageType = (PAGE_TYPES as readonly string[]).includes(String(o.pageType)) ? o.pageType as PageType : "article";
    const intent = intentOf(o.intent, keywords[0]);
    // Commercial = buying/local/comparing intent, or most of its keywords are ones advertisers pay for.
    const commercial = intent !== "learn" && (COMMERCIAL_INTENTS.includes(intent) || keywords.filter((k) => money.get(k)).length * 2 > keywords.length);
    // "Do this month" is for commercial pages only; anything else waits at least one round.
    const asked = ([1, 2, 3] as const).find((p) => p === Number(o.priority)) ?? 2;
    const priority = !commercial && asked === 1 ? 2 : asked;
    return [{ name, intent, commercial, mappedBy, split: mapped.split, pageType, action: page ? "improve" : "new", page, priority, why: str(o.why, 400), keywords, searches: sumVolumes(keywords.map((k) => vol.get(k)!)) }];
  }).sort((a, b) => a.priority - b.priority || Number(b.commercial) - Number(a.commercial) || b.searches - a.searches).slice(0, 20);
  const skipped = (Array.isArray(r.skipped) ? r.skipped : []).flatMap((s) => {
    const o = (s ?? {}) as Record<string, unknown>, keyword = normKeyword(str(o.keyword, 120));
    return vol.has(keyword) ? [{ keyword, why: str(o.why, 200) }] : [];
  }).slice(0, 30);
  return {
    summary: str(r.summary, 1200), clusters, quickWins: known(r.quickWins, 15).sort((a, b) => Number(money.get(b)) - Number(money.get(a))), skipped,
    gaps: (Array.isArray(r.gaps) ? r.gaps : []).map((g) => str(g, 200)).filter(Boolean).slice(0, 8),
    brands: [...new Set((Array.isArray(r.brands) ? r.brands : []).map((b) => normKeyword(str(b, 40))).filter((b) => b.length >= 3 && compact(b).length >= 3))].slice(0, 30),
    profileMissing, createdAt: now.toISOString(),
  };
}

/**
 * The ideas worth showing the AI, commercial first: keywords the client already ranks for, then by opportunity.
 * Non-commercial keywords get a quarter of the room (enough for supporting articles), more only if commercial ones run out. Keeps the prompt small.
 */
export function ideasForAi(rows: IdeaRow[], max = 250): IdeaRow[] {
  const top = sortIdeas(rows.filter((r) => r.searches), "score", true, true);
  const ranked = sortIdeas(rows.filter((r) => r.gsc), "score", true, true);
  const all = [...new Map([...ranked, ...top].map((r) => [r.keyword, r])).values()];
  const com = all.filter((r) => r.commercial), rest = all.filter((r) => !r.commercial);
  // Non-commercial: a quarter of the room, or more only when there aren't enough commercial keywords to fill it.
  const restRoom = Math.min(rest.length, Math.max(Math.floor(max * 0.25), max - com.length));
  return [...com.slice(0, max - restRoom), ...rest.slice(0, restRoom)].slice(0, max);
}

// ─── Search Console: real queries, categorisation and page mapping ───
export const GSC_DAYS = 90;
/** Queries from Search Console that Keyword Planner didn't suggest, kept per search. */
export const MAX_GSC_EXTRA = 300;
export type GscPage = { page: string; clicks: number; impressions: number; position: number };
export type GscInfo = { clicks: number; impressions: number; position: number; ctr: number; page: string | null; pages: GscPage[] };
export type GscQueryPageRow = { keys: string[]; clicks: number; impressions: number; position: number };
export type GscStatus = "winning" | "split" | "low_ctr" | "quick_win" | "low" | "showing" | "none";
export const GSC_LABEL: Record<GscStatus, string> = { winning: "Winning", split: "Split across pages", low_ctr: "Low CTR", quick_win: "Quick win", low: "Ranks low", showing: "Showing", none: "Not showing" };
export const GSC_HELP: Record<GscStatus, string> = {
  winning: "Top 3 on Google. Protect it.",
  split: "Two or more of your pages share the impressions and none clearly wins. If they answer the same search, combine them; if not, make each clearly about its own search.",
  low_ctr: "On page one but fewer clicks than that position should get. Rewrite the title and description.",
  quick_win: "Positions 4–20 with real impressions. A better page can reach the top 3 fastest.",
  low: "Showing beyond page two. Needs a stronger, dedicated page.",
  showing: "Showing on Google with few impressions so far.",
  none: "Your site doesn't show for this yet. Needs a page.",
};

/** Search Console query × page rows → one entry per query: totals, impression-weighted position and its pages, best first. */
export function gscByQuery(rows: GscQueryPageRow[]): Map<string, GscInfo> {
  const by = new Map<string, { clicks: number; impressions: number; posSum: number; pages: Map<string, GscPage> }>();
  for (const r of rows) {
    const q = normKeyword(String(r.keys?.[0] ?? "")), page = String(r.keys?.[1] ?? "");
    if (q.length < 2 || !page) continue;
    const e = by.get(q) ?? { clicks: 0, impressions: 0, posSum: 0, pages: new Map() };
    e.clicks += r.clicks; e.impressions += r.impressions; e.posSum += r.position * r.impressions;
    const p = e.pages.get(page) ?? { page, clicks: 0, impressions: 0, position: 0 };
    p.position = p.impressions + r.impressions ? (p.position * p.impressions + r.position * r.impressions) / (p.impressions + r.impressions) : r.position;
    p.clicks += r.clicks; p.impressions += r.impressions;
    e.pages.set(page, p); by.set(q, e);
  }
  const round = (n: number) => Math.round(n * 10) / 10;
  return new Map([...by].map(([q, e]) => {
    const pages = [...e.pages.values()].sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions).slice(0, 5).map((p) => ({ ...p, position: round(p.position) }));
    return [q, { clicks: e.clicks, impressions: e.impressions, position: e.impressions ? round(e.posSum / e.impressions) : 0, ctr: e.impressions ? round((e.clicks / e.impressions) * 100) : 0, page: pages[0]?.page ?? null, pages }];
  }));
}

/** RE2 pattern Search Console can filter queries with: any seed word (3+ letters). Null = no filter (whole site). */
export function gscQueryPattern(seeds: string[]): string | null {
  const words = [...new Set(seeds.flatMap((s) => s.split(" ")).filter((w) => w.length >= 3 && !STOP.includes(w)))].slice(0, 30);
  return words.length ? `(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})` : null;
}

/** Search Console queries the keyword tool didn't return: most impressions first, capped. */
export function gscExtraQueries(gsc: Map<string, GscInfo>, have: Set<string>, max = MAX_GSC_EXTRA): string[] {
  return [...gsc].filter(([q, g]) => !have.has(q) && g.impressions >= 5 && q.length <= 80 && q.split(" ").length <= 10).sort((a, b) => b[1].impressions - a[1].impressions).slice(0, max).map(([q]) => q);
}

/** What Search Console says about a keyword for this site. */
export function gscStatus(g: GscInfo | null | undefined): GscStatus {
  if (!g || !g.impressions) return "none";
  if (!enoughData(g.impressions)) return "showing";
  // More than one page is normal; it is a "split" only when no page clearly wins (top page under 60% of impressions, or off page one).
  if (g.position <= 3) return "winning";
  const real = g.pages.filter((p) => p.impressions >= 10 && p.impressions >= g.impressions * 0.15);
  const topShare = Math.max(0, ...g.pages.map((p) => p.impressions)) / g.impressions;
  if (real.length >= 2 && g.impressions >= 30 && (topShare < 0.6 || g.position > 10)) return "split";
  if (isLowCtr(g)) return "low_ctr";
  if (g.position <= 20 && g.impressions >= 20) return "quick_win";
  if (g.position > 20) return "low";
  return "showing";
}

/** Monthly searches, or (when the keyword tool has none) a floor from Search Console impressions over the period. */
export const searchesOrEstimate = (searches: number | null, g: GscInfo | null | undefined, days = GSC_DAYS) =>
  searches ?? (g && g.impressions ? Math.max(1, Math.round((g.impressions / days) * 30)) : null);

export type PageGroup = { page: string; keywords: string[]; clicks: number; impressions: number; commercial: number; split: number; searches: number };
/** Page map: which page Google shows for which keywords (from Search Console), busiest pages first. */
export function pageMap(rows: Pick<IdeaRow, "keyword" | "page" | "gsc" | "commercial" | "gscStatus" | "searches" | "trend">[]): PageGroup[] {
  const by = new Map<string, PageGroup>(), figures = new Map<string, { searches: number | null; trend: number[] }[]>();
  for (const r of rows) {
    if (!r.page || !r.gsc) continue;
    const g = by.get(r.page) ?? { page: r.page, keywords: [], clicks: 0, impressions: 0, commercial: 0, split: 0, searches: 0 };
    const mine = r.gsc.pages.find((p) => p.page === r.page);
    g.keywords.push(r.keyword); g.clicks += mine?.clicks ?? 0; g.impressions += mine?.impressions ?? 0;
    figures.set(r.page, [...(figures.get(r.page) ?? []), r]); g.searches = sumVolumes(figures.get(r.page)!);
    if (r.commercial) g.commercial++;
    if (r.gscStatus === "split") g.split++;
    by.set(r.page, g);
  }
  return [...by.values()].sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions);
}

/** A cluster's existing page by Search Console: the page holding most of its impressions (at least half). */
export function clusterPage(keywords: string[], gsc: Map<string, GscInfo>): { page: string | null; split: string[] } {
  const imp = new Map<string, number>();
  let total = 0;
  for (const k of keywords) for (const p of gsc.get(k)?.pages ?? []) { imp.set(p.page, (imp.get(p.page) ?? 0) + p.impressions); total += p.impressions; }
  const ranked = [...imp].sort((a, b) => b[1] - a[1]);
  const split = ranked.filter(([, n]) => total && n >= total * 0.15).map(([p]) => p);
  // A clear main page (60%+ of impressions) is not a split, even if other pages also show.
  const clear = !!ranked[0] && ranked[0][1] >= total * 0.6;
  return { page: ranked[0] && ranked[0][1] >= total * 0.5 && ranked[0][1] >= 10 ? ranked[0][0] : null, split: split.length >= 2 && !clear ? split.slice(0, 4) : [] };
}

// ─── Goal-oriented research ─────────────────────────────
/** Words that describe the goal itself ("more leads"), not what to rank for. */
const GOAL_NOISE = ["more", "increase", "grow", "growth", "get", "lead", "leads", "enquiry", "enquiries", "inquiries", "sales", "sell", "orders", "order", "traffic", "rank", "ranking", "rankings", "month", "monthly", "per", "under", "over", "cpl", "roas", "cpa", "conversions", "conversion", "calls", "customers", "clients", "new", "our", "their", "this", "that", "than", "into", "also", "terms", "keywords", "organic", "google", "seo", "website", "site", "page", "pages"];

/** The words in a goal worth matching keywords against, e.g. "More bulk-order enquiries from Delhi NCR" → bulk, delhi, ncr. */
export function goalTerms(goal: string | null | undefined): string[] {
  return [...new Set(normKeyword(String(goal ?? "")).split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 3 && !/^\d+$/.test(w) && !STOP.includes(w) && !GOAL_NOISE.includes(w)))].slice(0, 20);
}
/** A keyword fits the goal when it contains a goal word (or its singular/plural). */
export function fitsGoal(keyword: string, terms: string[]): boolean {
  if (!terms.length) return false;
  const words = keyword.split(" ").map((w) => w.replace(/(es|s)$/, ""));
  return terms.some((t) => { const b = t.replace(/(es|s)$/, ""); return words.some((w) => w === b || (b.length >= 5 && w.startsWith(b))); });
}

export type GscQueryStat = { query: string; clicks: number; impressions: number; position: number };
/**
 * Seed keywords from the client's own Search Console queries: real searches Google already connects with the site.
 * Commercial and goal-matching queries first, short head terms preferred, questions left out, no near-duplicates.
 */
export function gscSeeds(rows: GscQueryStat[], goal: string | null, max = MAX_SEEDS): { keyword: string; intent: Intent; goal: boolean; impressions: number }[] {
  const terms = goalTerms(goal);
  const scored = rows.flatMap((r) => {
    const keyword = normKeyword(r.query), intent = keywordIntent(keyword), n = keyword.split(" ").length;
    if (keyword.length < 3 || keyword.length > 60 || n > 5 || intent === "learn" || isQuestion(keyword) || r.impressions < 10) return [];
    const goalFit = fitsGoal(keyword, terms);
    const score = Math.log10(r.impressions + 1) * (COMMERCIAL_INTENTS.includes(intent) ? 1.5 : 1) * (goalFit ? 2 : 1) * (n <= 3 ? 1.2 : 1);
    return [{ keyword, intent, goal: goalFit, impressions: r.impressions, score }];
  }).sort((a, b) => b.score - a.score || b.impressions - a.impressions);
  const out: typeof scored = [];
  for (const c of scored) {
    const w = new Set(c.keyword.split(" "));
    // Skip a query that only adds words to a seed already chosen: the keyword tool expands seeds into those anyway.
    if (out.some((o) => o.keyword.split(" ").every((x) => w.has(x)) || c.keyword.split(" ").every((x) => o.keyword.split(" ").includes(x)))) continue;
    out.push(c);
    if (out.length >= max) break;
  }
  return out.map(({ keyword, intent, goal, impressions }) => ({ keyword, intent, goal, impressions }));
}

export type SeedOrigin = "search_console" | "ai" | "you";
export const SEED_ORIGIN_LABEL: Record<SeedOrigin, string> = { search_console: "Search Console", ai: "Business profile (AI)", you: "You" };
/**
 * Automatic seeds: the site's real Search Console queries first (up to `gscShare` when the AI also has ideas),
 * then the AI's seeds from the business profile for what Search Console doesn't cover. No near-duplicates.
 */
export function combineSeeds(gsc: string[], ai: string[], max = MAX_SEEDS, gscShare = 6): { keyword: string; from: SeedOrigin }[] {
  const out: { keyword: string; from: SeedOrigin }[] = [];
  const near = (k: string) => { const w = k.split(" "); return out.some((o) => { const v = o.keyword.split(" "); return v.every((x) => w.includes(x)) || w.every((x) => v.includes(x)); }); };
  const add = (k: string, from: SeedOrigin) => { const n = normKeyword(k); if (n.length >= 2 && !near(n) && out.length < max) out.push({ keyword: n, from }); };
  const gscRoom = ai.length ? Math.min(gscShare, max) : max;
  for (const k of gsc) { if (out.filter((o) => o.from === "search_console").length >= gscRoom) break; add(k, "search_console"); }
  for (const k of ai) add(k, "ai");
  for (const k of gsc) add(k, "search_console"); // AI had fewer than its share: Search Console fills the rest
  return out;
}

/** One filter box: words to include, "-word" to leave out, "100+" for a minimum of monthly searches. */
export function parseFilterText(text: string): Pick<IdeaFilter, "include" | "exclude" | "minSearches"> {
  const parts = normKeyword(text).split(" ").filter(Boolean);
  const min = parts.find((p) => /^\d+\+$/.test(p));
  return {
    include: parts.filter((p) => !p.startsWith("-") && p !== min).join(" "),
    exclude: parts.filter((p) => p.startsWith("-") && p.length > 1).map((p) => p.slice(1)).join(" "),
    minSearches: min ? Number(min.slice(0, -1)) : 0,
  };
}

/** Longest goal the research brief shows in one line. Longer profile goals are shortened (by AI, else by `goalSummary`). */
export const GOAL_MAX = 90;
/** A goal needs shortening when it's longer than one line or more than one sentence. */
export function goalNeedsShort(text: string | null | undefined): boolean {
  const t = String(text ?? "").trim();
  return t.length > GOAL_MAX || /[.;!?]\s+\S/.test(t);
}
/** Cuts at the last word that fits, without trailing punctuation. */
function fitLine(t: string, max = GOAL_MAX): string {
  let s = t.replace(/\s+/g, " ").trim();
  if (s.length > max) s = s.slice(0, max + 1).replace(/\s+\S*$/, "");
  s = s.replace(/[\s,;:.!?\-–—]+$/, "");
  return s ? s[0].toUpperCase() + s.slice(1) : "";
}
/** Rule-based short goal when AI is off: drops a leading label ("Primary SEO objective confirmed …:"), keeps the first sentence. */
export function goalSummary(text: string | null | undefined): string {
  let t = String(text ?? "").replace(/\s+/g, " ").trim();
  const colon = t.indexOf(":");
  if (colon > 0 && colon <= 100 && t.length - colon > 15) t = t.slice(colon + 1).trim();
  t = t.split(/(?<=[.;!?])\s+/)[0] ?? t;
  return fitLine(t);
}
/** Checks the AI's short goal: a non-empty string, one line, within GOAL_MAX; else the rule-based summary. */
export function cleanShortGoal(raw: unknown, original: string): string {
  const g = raw && typeof raw === "object" ? (raw as { goal?: unknown }).goal : raw;
  const s = typeof g === "string" ? fitLine(g.replace(/^["'“]+|["'”]+$/g, "")) : "";
  return s.length >= 8 ? s : goalSummary(original);
}

// ─── Branded / non-branded and keyword length ───
export type Brand = "own" | "competitor" | "none";
export const BRAND_LABEL: Record<Brand, string> = { own: "Your brand", competitor: "Other brands", none: "Non-branded" };
export const BRAND_HELP: Record<Brand, string> = {
  own: "Contains the client's own brand or domain name: people already looking for them",
  competitor: "Contains another company's brand (from the profile's competitors, or spotted by the AI): hard to win, so half the opportunity",
  none: "No brand name: people looking for the product or service, the main way to win new customers",
};
export type KeywordLength = "short" | "mid" | "long";
export const LENGTH_LABEL: Record<KeywordLength, string> = { short: "1–2 words", mid: "3 words", long: "4+ words (long tail)" };
export const LENGTH_HELP: Record<KeywordLength, string> = { short: "Broad head terms: most searches, hardest to rank", mid: "Middle of the range", long: "Specific searches: fewer, but easier to rank and closer to a decision" };
export const keywordLength = (k: string): KeywordLength => { const n = k.split(" ").filter(Boolean).length; return n <= 2 ? "short" : n === 3 ? "mid" : "long"; };

export type BrandTerms = { own: string[]; competitors: string[] };
export const NO_BRANDS: BrandTerms = { own: [], competitors: [] };
const compact = (s: string) => normKeyword(s).replace(/[^\p{L}\p{N}]+/gu, "");
const LEGAL = new Set(["pvt", "private", "ltd", "limited", "llp", "llc", "inc", "co", "company", "corp", "corporation", "the", "and", "group", "india", "www", "com", "in", "net", "org"]);
/** "Blue Widget Co Pvt Ltd" or "https://www.bluewidgetco.com/x" → "blue widget co" / "bluewidgetco". */
function brandName(raw: string): string {
  const t = raw.trim().toLowerCase();
  const url = /^(https?:\/\/)?(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/.test(t) ? t.replace(/^(https?:\/\/)?(www\.)?/, "").split(/[./]/)[0] : null;
  return (url ?? normKeyword(t)).split(/[^\p{L}\p{N}]+/u).filter((w) => w && !LEGAL.has(w)).join(" ");
}
/** Brand names from free text: "brandA.com, Brand B Pvt Ltd\nbrandc.in" → ["branda", "brand b", "brandc"]. */
export function brandList(text: string | null | undefined, max = 30): string[] {
  return [...new Set(String(text ?? "").split(/[,;|\n]+/).map(brandName).filter((b) => compact(b).length >= 3))].slice(0, max);
}
/** The client's own brand terms (name and domain) and other brands (profile competitors + the AI's list), own ones never counted as others. */
export function brandTerms(c: { name: string; website?: string | null; competitors?: string | null }, aiBrands: string[] = []): BrandTerms {
  // "Demo — Sunrise Botanicals": the whole name, plus each dash/pipe part long enough to be a name on its own (bracketed notes dropped).
  const name = c.name.replace(/\([^)]*\)/g, " ");
  const parts = name.split(/\s[—–|:-]\s/).map(brandName).filter((p) => compact(p).length >= 5);
  const own = [...new Set([brandName(name), ...parts, c.website ? brandName(c.website) : ""].filter((b) => compact(b).length >= 3))];
  const mine = new Set(own.map(compact));
  const competitors = [...brandList(c.competitors), ...aiBrands.map(brandName)].filter((b) => compact(b).length >= 3 && !mine.has(compact(b)) && ![...mine].some((m) => m.includes(compact(b))));
  return { own, competitors: [...new Set(competitors)] };
}
/** Whole words match ("dbs" in "dbs agency"); long names match without spaces too ("bluewidgetco" in "blue widget co"). */
function hasBrand(keyword: string, brand: string): boolean {
  const c = compact(brand);
  if (c.length >= 5 && compact(keyword).includes(c)) return true;
  return ` ${keyword} `.includes(` ${normKeyword(brand)} `);
}
export function brandOf(keyword: string, b: BrandTerms): { brand: Brand; name: string | null } {
  const own = b.own.find((x) => hasBrand(keyword, x));
  if (own) return { brand: "own", name: null };
  const other = b.competitors.find((x) => hasBrand(keyword, x));
  return other ? { brand: "competitor", name: other } : { brand: "none", name: null };
}
