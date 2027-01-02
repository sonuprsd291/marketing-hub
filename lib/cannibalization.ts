import { keywordFits } from "./ctr-helpers";

export type PageQuery = { page: string; query: string; impressions: number; position: number; clicks?: number };
export type Coverage = { page: string; query: string; position: number | null; impressions: number; source?: "search" | "tracked" };
/** A page that ranks this well already has Google's attention: improve it rather than write a rival article (positions 1–20, about the first two pages). */
export const COVERAGE_MAX_POSITION = 20, COVERAGE_MIN_IMPRESSIONS = 10;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9ऀ-ॿ ]+/g, " ").replace(/\s+/g, " ").trim();

/** The same search in other words: equal text, or the same content words in any order ("remedies for stretch marks" = "stretch marks remedies"). */
export function sameSearch(a: string, b: string) {
  const x = norm(a), y = norm(b);
  return !!x && !!y && (x === y || (keywordFits(x, y) && keywordFits(y, x)));
}

/**
 * An existing page already ranks (position 20 or better) for the same search as a topic's keywords → a new article would compete with it;
 * improve that page instead. Tracked keywords with a known ranking page count too. The strongest page (most impressions) wins.
 */
export function findCoverage(targets: string[], rows: PageQuery[], maxPosition = COVERAGE_MAX_POSITION, minImpressions = COVERAGE_MIN_IMPRESSIONS, tracked: { keyword: string; page?: string | null; position?: number | null }[] = []): Coverage | null {
  const kws = targets.filter((t) => norm(t));
  let best: Coverage | null = null;
  for (const r of rows) {
    if (r.position > maxPosition || r.impressions < minImpressions) continue;
    if (!kws.some((t) => sameSearch(t, r.query))) continue;
    if (!best || r.impressions > best.impressions) best = { page: r.page, query: r.query, position: r.position, impressions: r.impressions, source: "search" };
  }
  if (best) return best;
  for (const t of tracked) if (t.page && kws.some((k) => sameSearch(k, t.keyword))) return { page: t.page, query: t.keyword, position: t.position ?? null, impressions: 0, source: "tracked" };
  return null;
}

/** Queries a prompt should steer away from: already on the first two pages for some page. */
export function coveredQueries(rows: PageQuery[], maxPosition = COVERAGE_MAX_POSITION, minImpressions = COVERAGE_MIN_IMPRESSIONS, limit = 40) {
  return rows.filter((r) => r.position <= maxPosition && r.impressions >= minImpressions).sort((a, b) => b.impressions - a.impressions).slice(0, limit).map((r) => ({ query: r.query, page: r.page, position: Math.round(r.position * 10) / 10 }));
}

const samePage = (a: string, b: string) => a.replace(/\/$/, "") === b.replace(/\/$/, "");

/** Top search queries of one page, plus other pages of the same site that also rank for those queries. `rival`: whether two pages can stand in each other's way for a search. */
export function pageQueryOverview(rows: PageQuery[], page: string, minImpressions = 50, rival: (query: string, a: string, b: string) => boolean = () => true) {
  const mine = rows.filter((r) => samePage(r.page, page)).sort((a, b) => b.impressions - a.impressions);
  const topQueries = mine.slice(0, 3).map((r) => r.query);
  const competing: { query: string; page: string; position: number; myPosition: number }[] = [];
  for (const m of mine.filter((r) => r.impressions >= minImpressions).slice(0, 10)) {
    const other = rows.filter((r) => !samePage(r.page, page) && r.query === m.query && r.impressions >= 30 && r.position <= m.position + 3 && rival(m.query, page, r.page)).sort((a, b) => a.position - b.position)[0];
    if (other) competing.push({ query: m.query, page: other.page, position: other.position, myPosition: m.position });
  }
  return { topQueries, competing: competing.slice(0, 3) };
}
