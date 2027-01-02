/**
 * Keyword Planner answers as keywords, what a searcher wants, and the shape of saved searches.
 * Pure (no server imports) so scripts/test-keyword-research.mjs can import it.
 */
import { parseVolumes, type PlannerMetrics, type Volume } from "./keyword-data-math";
import { normKeyword } from "./rank-math";

/** Ideas kept per search: enough for a real plan, small enough to save and render. */
export const MAX_IDEAS = 1000;
/** Searches kept per client; older ones are removed. */
export const KEEP_SEARCHES = 20;

export type Intent = "buy" | "local" | "compare" | "learn" | "general";
export type Idea = Volume;
export type ResearchInput = { seeds: string[]; url: string | null };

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

// ─── AI strategy ────────────────────────────────────────
export const PAGE_TYPES = ["service", "product", "category", "location", "article", "comparison", "faq", "home"] as const;
export type PageType = (typeof PAGE_TYPES)[number];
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
export type GscPage = { page: string; clicks: number; impressions: number; position: number };
export type GscInfo = { clicks: number; impressions: number; position: number; ctr: number; page: string | null; pages: GscPage[] };

export type SeedOrigin = "search_console" | "ai" | "you";
