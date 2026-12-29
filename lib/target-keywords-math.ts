/**
 * Target keywords: the keywords tracked in Rankings are the client's targets, and "main" ones matter most.
 * Pure helpers so every SEO list (queue, opportunities, rewrites, articles, refreshes, links) ranks them first the same way.
 */
import { keywordFits } from "./ctr-helpers";
import { enoughData } from "./seo-number-rules";

export type TargetKeyword = {
  keyword: string; main: boolean; group?: string | null; page?: string | null;
  /** Latest known Google position (live check first, else Search Console 7-day average); null = not found or no data. */
  position?: number | null;
  /** Search Console impressions over the last 7 days with data. */
  impressions?: number;
  /** true when we have any ranking data, so a null position really means "not ranking". */
  checked?: boolean;
};
export type TargetLevel = "main" | "tracked" | null;

/** How much more a target counts in scored lists (opportunity scores, click estimates used for ordering). */
export const TARGET_WEIGHT = { main: 3, tracked: 1.5 } as const;

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** The target a search term belongs to: the exact keyword, or a longer search that holds all of its words ("[service] provider in [city]"). Main wins over tracked. */
export function targetFor(query: string | null | undefined, targets: TargetKeyword[]): TargetKeyword | null {
  const q = norm(String(query ?? ""));
  if (!q || !targets.length) return null;
  const exact = targets.filter((t) => norm(t.keyword) === q);
  const hits = exact.length ? exact : targets.filter((t) => keywordFits(q, t.keyword));
  return hits.sort((a, b) => Number(b.main) - Number(a.main) || b.keyword.length - a.keyword.length)[0] ?? null;
}

/** For labels: the matching target, and whether the query is that keyword itself (any word order) or a longer variant of it. */
export function targetTag(query: string | null | undefined, targets: TargetKeyword[]): { level: "main" | "tracked"; keyword: string; variant: boolean } | null {
  const t = targetFor(query, targets);
  if (!t) return null;
  const q = String(query ?? "");
  return { level: t.main ? "main" : "tracked", keyword: t.keyword, variant: !(norm(q) === norm(t.keyword) || (keywordFits(q, t.keyword) && keywordFits(t.keyword, q))) };
}

export const targetLevel = (query: string | null | undefined, targets: TargetKeyword[]): TargetLevel => { const t = targetFor(query, targets); return t ? (t.main ? "main" : "tracked") : null; };
export const targetWeight = (level: TargetLevel) => (level ? TARGET_WEIGHT[level] : 1);

const pageKey = (u?: string | null) => String(u ?? "").replace(/^https?:\/\/(www\.)?/i, "").replace(/[?#].*$/, "").replace(/\/+$/, "").toLowerCase();
/** Targets whose ranking page is this page (main first). */
export const targetsForPage = (page: string | null | undefined, targets: TargetKeyword[]) =>
  page ? targets.filter((t) => t.page && pageKey(t.page) === pageKey(page)).sort((a, b) => Number(b.main) - Number(a.main)) : [];

/** A page's level: the best of the targets it ranks for, or of the given search terms. */
export function pageLevel(page: string | null | undefined, targets: TargetKeyword[], queries: string[] = []): TargetLevel {
  const levels = [...targetsForPage(page, targets).map((t) => (t.main ? "main" : "tracked") as TargetLevel), ...queries.map((q) => targetLevel(q, targets))];
  return levels.includes("main") ? "main" : levels.includes("tracked") ? "tracked" : null;
}

const RANK: Record<string, number> = { main: 0, tracked: 1, none: 2 };
/** Stable sort: main targets first, then tracked, then everything else, each in its original order. */
export function targetsFirst<T>(items: T[], level: (item: T) => TargetLevel): T[] {
  return items.map((item, i) => ({ item, i, r: RANK[level(item) ?? "none"] })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.item);
}

/** Labels for the marks in Rankings. "Main keyword" is only ever a page's own keyword from the Keyword Review (page-keyword-rules). */
export const TARGET_LABEL: Record<"main" | "tracked", string> = { main: "Priority keyword", tracked: "Tracked keyword" };

/** One line for AI briefs, so drafts aim at the client's targets (main ones first). Empty when there are none. */
export function targetsBrief(targets: TargetKeyword[], max = 15) {
  if (!targets.length) return "";
  const main = targets.filter((t) => t.main).map((t) => t.keyword), rest = targets.filter((t) => !t.main).map((t) => t.keyword);
  return [main.length ? `Main target keywords (highest priority): ${main.slice(0, max).join(", ")}.` : "", rest.length ? `Other target keywords: ${rest.slice(0, max).join(", ")}.` : ""].filter(Boolean).join(" ");
}

export type TargetReportRow = { keyword: string; main: boolean; position: number | null; prevPosition: number | null; change: number | null; /** Impressions in each period: 0 = not showing, under 10 = too little data. Missing on reports saved earlier. */ impressions?: number; prevImpressions?: number };
type PeriodPoint = { date: string; position: number; impressions: number };
/** Impression-weighted average position over a date range; null when it showed under 10 times (too little data to say). */
export function periodPosition(points: PeriodPoint[], start: string, end: string): number | null {
  const pts = points.filter((p) => p.date >= start && p.date <= end);
  const w = pts.reduce((s, p) => s + p.impressions, 0);
  return enoughData(w) ? Math.round((pts.reduce((s, p) => s + p.position * p.impressions, 0) / w) * 10) / 10 : null;
}
/** Report rows for the client's target keywords: main first, then by current position (unranked last). Positive change = moved up. */
export function targetReportRows(kws: { keyword: string; main: boolean; points: PeriodPoint[] }[], cur: { start: string; end: string }, prev: { start: string; end: string }, max = 20): TargetReportRow[] {
  return kws.map((k) => {
    const position = periodPosition(k.points, cur.start, cur.end), prevPosition = periodPosition(k.points, prev.start, prev.end);
    const shown = (w: { start: string; end: string }) => k.points.reduce((n, p) => n + (p.date >= w.start && p.date <= w.end ? p.impressions : 0), 0);
    return { keyword: k.keyword, main: k.main, position, prevPosition, impressions: shown(cur), prevImpressions: shown(prev), change: position != null && prevPosition != null ? Math.round((prevPosition - position) * 10) / 10 : null };
  }).sort((a, b) => Number(b.main) - Number(a.main) || (a.position ?? 999) - (b.position ?? 999)).slice(0, max);
}

type LivePoint = { date: string; position: number | null };
type GscPoint = { date: string; position: number; impressions: number };
/**
 * Where a tracked keyword stands now. A live check from the last 7 days wins (null there = not in the results read);
 * otherwise the impression-weighted Search Console position over the 7 days up to `end`, the newest day stored. A few
 * impressions say nothing (unchecked); a full week without any, after it did show, means it is not showing now.
 */
export function targetStatus(live: LivePoint[], gsc: GscPoint[], today: string, end?: string): { position: number | null; impressions: number; checked: boolean } {
  const back = (d: string, n: number) => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() - n); return t.toISOString().slice(0, 10); };
  const g = [...gsc].sort((a, b) => a.date.localeCompare(b.date)), last = end ?? g.at(-1)?.date;
  const week = last ? g.filter((p) => p.date > back(last, 7)) : [];
  const impressions = week.reduce((s, p) => s + p.impressions, 0);
  const l = [...live].sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  if (l && l.date > back(today, 7)) return { position: l.position, impressions, checked: true };
  if (enoughData(impressions)) return { position: Math.round((week.reduce((s, p) => s + p.position * p.impressions, 0) / impressions) * 10) / 10, impressions, checked: true };
  return { position: null, impressions, checked: !!l || (!impressions && g.length > 0) };
}
