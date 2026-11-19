export type PageQuery = { page: string; query: string; impressions: number; position: number; clicks?: number };
export type Coverage = { page: string; query: string; position: number; impressions: number };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9ऀ-ॿ ]+/g, " ").replace(/\s+/g, " ").trim();
/** Tokens match when one phrase contains the other (e.g. "stretch marks" vs "remedies for stretch marks"). */
const related = (a: string, b: string) => { const x = norm(a), y = norm(b); return !!x && !!y && (x === y || (x.length >= 6 && y.includes(x)) || (y.length >= 6 && x.includes(y))); };

/** An existing page already ranks in the top 10 for a topic's target query → writing a new article would compete with it. */
export function findCoverage(targets: string[], rows: PageQuery[], maxPosition = 10, minImpressions = 50): Coverage | null {
  let best: Coverage | null = null;
  for (const r of rows) {
    if (r.position > maxPosition || r.impressions < minImpressions) continue;
    if (!targets.some((t) => related(t, r.query))) continue;
    if (!best || r.impressions > best.impressions) best = { page: r.page, query: r.query, position: r.position, impressions: r.impressions };
  }
  return best;
}

/** Queries a prompt should steer away from: already top-10 on some page. */
export function coveredQueries(rows: PageQuery[], maxPosition = 10, minImpressions = 50, limit = 30) {
  return rows.filter((r) => r.position <= maxPosition && r.impressions >= minImpressions).sort((a, b) => b.impressions - a.impressions).slice(0, limit).map((r) => ({ query: r.query, page: r.page, position: Math.round(r.position * 10) / 10 }));
}

const samePage = (a: string, b: string) => a.replace(/\/$/, "") === b.replace(/\/$/, "");

/** Top search queries of one page, plus other pages of the same site that also rank for those queries. */
export function pageQueryOverview(rows: PageQuery[], page: string, minImpressions = 50) {
  const mine = rows.filter((r) => samePage(r.page, page)).sort((a, b) => b.impressions - a.impressions);
  const topQueries = mine.slice(0, 3).map((r) => r.query);
  const competing: { query: string; page: string; position: number; myPosition: number }[] = [];
  for (const m of mine.filter((r) => r.impressions >= minImpressions).slice(0, 10)) {
    const other = rows.filter((r) => !samePage(r.page, page) && r.query === m.query && r.impressions >= 30 && r.position <= m.position + 3).sort((a, b) => a.position - b.position)[0];
    if (other) competing.push({ query: m.query, page: other.page, position: other.position, myPosition: m.position });
  }
  return { topQueries, competing: competing.slice(0, 3) };
}
