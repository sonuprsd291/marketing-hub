/**
 * Target keywords: the keywords tracked in Rankings are the client's targets, and "main" ones matter most.
 * Pure helpers so every SEO list (queue, opportunities, rewrites, articles, refreshes, links) ranks them first the same way.
 */
import { keywordFits } from "./ctr-helpers";

export type TargetKeyword = { keyword: string; main: boolean; group?: string | null; page?: string | null };
export type TargetLevel = "main" | "tracked" | null;

/** How much more a target counts in scored lists (opportunity scores, click estimates used for ordering). */
export const TARGET_WEIGHT = { main: 3, tracked: 1.5 } as const;

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** The target a search term belongs to: the exact keyword, or a longer search that holds all of its words ("water bottle manufacturer in mumbai"). Main wins over tracked. */
export function targetFor(query: string | null | undefined, targets: TargetKeyword[]): TargetKeyword | null {
  const q = norm(String(query ?? ""));
  if (!q || !targets.length) return null;
  const exact = targets.filter((t) => norm(t.keyword) === q);
  const hits = exact.length ? exact : targets.filter((t) => keywordFits(q, t.keyword));
  return hits.sort((a, b) => Number(b.main) - Number(a.main) || b.keyword.length - a.keyword.length)[0] ?? null;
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

/** Short label for lists: "Main keyword" / "Target keyword". */
export const TARGET_LABEL: Record<"main" | "tracked", string> = { main: "Main keyword", tracked: "Target keyword" };

/** One line for AI briefs, so drafts aim at the client's targets (main ones first). Empty when there are none. */
export function targetsBrief(targets: TargetKeyword[], max = 15) {
  if (!targets.length) return "";
  const main = targets.filter((t) => t.main).map((t) => t.keyword), rest = targets.filter((t) => !t.main).map((t) => t.keyword);
  return [main.length ? `Main target keywords (highest priority): ${main.slice(0, max).join(", ")}.` : "", rest.length ? `Other target keywords: ${rest.slice(0, max).join(", ")}.` : ""].filter(Boolean).join(" ");
}

export type TargetReportRow = { keyword: string; main: boolean; position: number | null; prevPosition: number | null; change: number | null };
type PeriodPoint = { date: string; position: number; impressions: number };
/** Impression-weighted average position over a date range (plain average when no day had impressions); null when no data. */
export function periodPosition(points: PeriodPoint[], start: string, end: string): number | null {
  const pts = points.filter((p) => p.date >= start && p.date <= end);
  if (!pts.length) return null;
  const w = pts.reduce((s, p) => s + p.impressions, 0);
  const v = w > 0 ? pts.reduce((s, p) => s + p.position * p.impressions, 0) / w : pts.reduce((s, p) => s + p.position, 0) / pts.length;
  return Math.round(v * 10) / 10;
}
/** Report rows for the client's target keywords: main first, then by current position (unranked last). Positive change = moved up. */
export function targetReportRows(kws: { keyword: string; main: boolean; points: PeriodPoint[] }[], cur: { start: string; end: string }, prev: { start: string; end: string }, max = 20): TargetReportRow[] {
  return kws.map((k) => {
    const position = periodPosition(k.points, cur.start, cur.end), prevPosition = periodPosition(k.points, prev.start, prev.end);
    return { keyword: k.keyword, main: k.main, position, prevPosition, change: position != null && prevPosition != null ? Math.round((prevPosition - position) * 10) / 10 : null };
  }).sort((a, b) => Number(b.main) - Number(a.main) || (a.position ?? 999) - (b.position ?? 999)).slice(0, max);
}
