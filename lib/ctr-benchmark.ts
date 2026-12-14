/** Click-through benchmarks for the low-CTR check. Pure: no imports, so tests can load it directly. */

/** Broad industry CTR (%) by position 1–10. A fallback only: AI Overviews, ads, maps and brand searches move real CTR a lot. */
export const GENERIC_CTR = [0, 28, 15, 11, 8, 6, 5, 4, 3.2, 2.6, 2.2];
export const genericCtr = (position: number) => (position <= 1 ? GENERIC_CTR[1] : position <= 10 ? GENERIC_CTR[Math.round(position)] : position <= 20 ? 1 : 0.5);

/** Expected CTR (%) for positions 1–10 (index 0 unused). */
export type CtrCurve = number[];
export type QueryRow = { query: string; clicks: number; impressions: number; position: number };

/** How many impressions of the generic curve are mixed into each position, so thin site data cannot swing the benchmark. */
export const CURVE_PRIOR = 500;
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * This site's own CTR at each page-one position, from non-brand searches only.
 * Positions with little data lean on the generic curve; positions with plenty of data follow the site.
 */
export function siteCtrCurve(rows: QueryRow[], branded: (query: string) => boolean = () => false): CtrCurve {
  const by = Array.from({ length: 11 }, () => ({ clicks: 0, impressions: 0 }));
  for (const r of rows) {
    if (!(r.position > 0) || r.position >= 10.5 || !(r.impressions > 0) || branded(r.query)) continue;
    const b = by[Math.max(1, Math.round(r.position))];
    b.clicks += r.clicks; b.impressions += r.impressions;
  }
  return by.map((b, p) => (p === 0 ? 0 : r2(((b.clicks + (CURVE_PRIOR * GENERIC_CTR[p]) / 100) / (b.impressions + CURVE_PRIOR)) * 100)));
}

/** The CTR (%) a page at this average position should get: the site's curve when known, else the generic one. */
export const benchmarkCtr = (position: number, curve?: CtrCurve | null) =>
  curve && curve.length === 11 && position <= 10.5 ? curve[Math.max(1, Math.min(10, Math.round(position)))] : genericCtr(position);

/** Upper end (%) of the one-sided 95% Wilson interval for a click rate: the best CTR the data still allows. */
export function ctrUpper(clicks: number, impressions: number, z = 1.645) {
  if (!(impressions > 0)) return 100;
  const p = Math.min(1, Math.max(0, clicks / impressions)), z2 = z * z;
  const upper = (p + z2 / (2 * impressions) + z * Math.sqrt((p * (1 - p)) / impressions + z2 / (4 * impressions * impressions))) / (1 + z2 / impressions);
  return Math.min(100, upper * 100);
}

/** Page one only: on page two the ranking, not the title, is the problem. */
export const LOW_CTR = { minPosition: 1.5, maxPosition: 10, minImpressions: 200, ratio: 0.6 } as const;

/**
 * Low CTR only when the data is clear: even the optimistic end of the page's CTR range
 * stays below 60% of the benchmark. Small samples therefore never qualify.
 */
export function isLowCtr(p: { position: number; impressions: number; ctr: number; clicks?: number }, curve?: CtrCurve | null) {
  if (p.position < LOW_CTR.minPosition || p.position > LOW_CTR.maxPosition || p.impressions < LOW_CTR.minImpressions) return false;
  const clicks = typeof p.clicks === "number" ? p.clicks : Math.round((p.ctr * p.impressions) / 100);
  return ctrUpper(clicks, p.impressions) < benchmarkCtr(p.position, curve) * LOW_CTR.ratio;
}
