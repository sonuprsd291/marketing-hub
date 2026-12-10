/**
 * Keyword research: ideas from seed keywords or a web page, with search volume, intent and an opportunity score.
 * Pure (no server imports) so scripts/test-keyword-research.mjs can import it.
 */
import { parseVolumes, parseDfsVolumes, type PlannerMetrics, type DfsVolumeResult, type Volume } from "./keyword-data-math";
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
export function ideasFromPlanner(results: PlannerIdea[], seeds: string[] = []): Idea[] {
  const asHistorical = results.map((r) => ({ text: r.text, closeVariants: r.closeVariants, keywordMetrics: r.keywordIdeaMetrics }));
  return seedsFirst(parseVolumes(asHistorical, uniq(results.map((r) => r.text)), normKeyword), seeds);
}

/** DataForSEO keyword ideas → the same rows. */
export function ideasFromDfs(results: DfsVolumeResult[], seeds: string[] = []): Idea[] {
  return seedsFirst(parseDfsVolumes(results, uniq(results.map((r) => r.keyword)), normKeyword), seeds);
}

function seedsFirst(rows: Idea[], seeds: string[]): Idea[] {
  const s = new Set(seeds.map(normKeyword));
  return [...rows.filter((r) => s.has(r.keyword)), ...rows.filter((r) => !s.has(r.keyword)).sort((a, b) => (b.searches ?? -1) - (a.searches ?? -1))].slice(0, MAX_IDEAS);
}

// ─── Intent ─────────────────────────────────────────────
const QUESTION = /^(how|what|why|when|where|which|who|whom|whose|can|could|is|are|does|do|did|should|will|would)\b/;
const LOCAL = /\b(near me|nearby|near by|closest|nearest)\b/;
const BUY = /\b(price|prices|pricing|cost|costs|rate|rates|buy|purchase|order|online|shop|store|cheap|cheapest|affordable|discount|offer|offers|deal|deals|sale|for sale|wholesale|wholesaler|supplier|suppliers|manufacturer|manufacturers|dealer|dealers|distributor|distributors|exporter|exporters|hire|rent|rental|book|booking|quote|quotation|service|services|repair|repairs|installation|company|companies|agency|agencies|contractor|contractors|consultant|consultants|near)\b/;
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
const INTENT_WEIGHT: Record<Intent, number> = { buy: 1, local: 1, compare: 0.85, learn: 0.6, general: 0.7 };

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
export function opportunityScore(i: { searches: number | null; intent: Intent; position?: number | null }): number {
  if (!i.searches) return 0;
  const volume = Math.min(1, Math.log10(i.searches + 1) / 5);
  return Math.round(100 * volume * INTENT_WEIGHT[i.intent] * standing(i.position).factor);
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
export type IdeaRow = Idea & { intent: Intent; question: boolean; words: number; position: number | null; clicks: number; tracked: boolean; score: number; standing: string; change: number | null };

/** Adds intent, the client's Search Console position, whether it's tracked and the opportunity score. */
export function ideaRows(ideas: Idea[], gsc: Map<string, { position: number; clicks: number }>, tracked: Set<string>): IdeaRow[] {
  return ideas.map((i) => {
    const intent = keywordIntent(i.keyword), g = gsc.get(i.keyword), position = g && g.position > 0 ? Math.round(g.position * 10) / 10 : null;
    return { ...i, intent, question: isQuestion(i.keyword), words: i.keyword.split(" ").length, position, clicks: g?.clicks ?? 0, tracked: tracked.has(i.keyword), score: opportunityScore({ searches: i.searches, intent, position }), standing: standing(position).label, change: trendChange(i.trend) };
  });
}

export type IdeaFilter = { include?: string; exclude?: string; minSearches?: number; maxSearches?: number; intents?: Intent[]; questions?: boolean; hideTracked?: boolean; hideTop3?: boolean; minWords?: number };
const words = (s: string | undefined) => normKeyword(s ?? "").split(/[\s,]+/).filter(Boolean);

/** Include = every word must appear; exclude = none may. */
export function filterIdeas(rows: IdeaRow[], f: IdeaFilter): IdeaRow[] {
  const inc = words(f.include), exc = words(f.exclude);
  return rows.filter((r) =>
    inc.every((w) => r.keyword.includes(w)) && !exc.some((w) => r.keyword.includes(w))
    && (!f.minSearches || (r.searches ?? 0) >= f.minSearches) && (!f.maxSearches || (r.searches ?? 0) <= f.maxSearches)
    && (!f.intents?.length || f.intents.includes(r.intent)) && (!f.questions || r.question)
    && (!f.hideTracked || !r.tracked) && (!f.hideTop3 || r.position === null || r.position > 3)
    && (!f.minWords || r.words >= f.minWords));
}

export type IdeaSort = "score" | "searches" | "keyword" | "position" | "cpc" | "competition";
export const cpcOf = (r: Pick<Idea, "lowBid" | "highBid">) => r.lowBid !== null && r.highBid !== null ? (r.lowBid + r.highBid) / 2 : r.highBid ?? r.lowBid;

export function sortIdeas(rows: IdeaRow[], by: IdeaSort, desc = true): IdeaRow[] {
  const val = (r: IdeaRow): number | string | null => by === "keyword" ? r.keyword : by === "searches" ? r.searches : by === "position" ? r.position : by === "cpc" ? cpcOf(r) : by === "competition" ? r.competitionIndex : r.score;
  return [...rows].sort((a, b) => {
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

/** CSV of the rows shown, ready for a spreadsheet. */
export function ideasCsv(rows: IdeaRow[], currency: string): string {
  const esc = (v: unknown) => { const s = v === null || v === undefined ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const head = ["Keyword", "Monthly searches", "Intent", "Opportunity", "Your position", "Tracked", "Ad competition", `Low bid (${currency})`, `High bid (${currency})`, "12-month change %"];
  return [head, ...rows.map((r) => [r.keyword, r.searches, INTENT_LABEL[r.intent], r.score, r.position, r.tracked ? "yes" : "no", r.competition, r.lowBid, r.highBid, r.change === null ? "" : Math.round(r.change * 100)])]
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
  name: string; intent: Intent; pageType: PageType; action: "new" | "improve"; page: string | null;
  priority: 1 | 2 | 3; why: string; keywords: string[]; searches: number;
};
export type KeywordStrategy = {
  summary: string; clusters: StrategyCluster[]; quickWins: string[];
  skipped: { keyword: string; why: string }[]; gaps: string[]; profileMissing: string[]; createdAt: string;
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
  }).slice(0, MAX_SEEDS);
  return { seeds, note: str(r.note, 400) };
}

/**
 * AI strategy → only keywords that are really in the research (no invented volumes), each keyword in one cluster,
 * clusters sorted by priority then searches. Pages must be on the client's own site.
 */
export function cleanStrategy(raw: unknown, ideas: Pick<Idea, "keyword" | "searches">[], site: string | null, profileMissing: string[] = [], now = new Date()): KeywordStrategy {
  const r = (raw ?? {}) as Record<string, unknown>;
  const vol = new Map(ideas.map((i) => [i.keyword, i.searches ?? 0]));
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
    const page = pageRaw && siteHost && host(pageRaw).endsWith(siteHost) ? pageRaw : null;
    const pageType = (PAGE_TYPES as readonly string[]).includes(String(o.pageType)) ? o.pageType as PageType : "article";
    const priority = ([1, 2, 3] as const).find((p) => p === Number(o.priority)) ?? 2;
    return [{ name, intent: intentOf(o.intent, keywords[0]), pageType, action: page ? "improve" : "new", page, priority, why: str(o.why, 400), keywords, searches: keywords.reduce((s, k) => s + (vol.get(k) ?? 0), 0) }];
  }).sort((a, b) => a.priority - b.priority || b.searches - a.searches).slice(0, 20);
  const skipped = (Array.isArray(r.skipped) ? r.skipped : []).flatMap((s) => {
    const o = (s ?? {}) as Record<string, unknown>, keyword = normKeyword(str(o.keyword, 120));
    return vol.has(keyword) ? [{ keyword, why: str(o.why, 200) }] : [];
  }).slice(0, 30);
  return {
    summary: str(r.summary, 1200), clusters, quickWins: known(r.quickWins, 15), skipped,
    gaps: (Array.isArray(r.gaps) ? r.gaps : []).map((g) => str(g, 200)).filter(Boolean).slice(0, 8),
    profileMissing, createdAt: now.toISOString(),
  };
}

/** The ideas worth showing the AI: seeds, everything the client already ranks for, then by opportunity. Keeps the prompt small. */
export function ideasForAi(rows: IdeaRow[], max = 250): IdeaRow[] {
  const top = sortIdeas(rows.filter((r) => r.searches), "score");
  const ranked = rows.filter((r) => r.position !== null);
  return [...new Map([...ranked, ...top].map((r) => [r.keyword, r])).values()].slice(0, max);
}
