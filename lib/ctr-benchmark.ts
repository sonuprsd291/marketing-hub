/** Click-through benchmarks for the low-CTR check. Pure: no imports, so tests can load it directly. */

/** Broad industry CTR (%) by position 1–10. A starting point only: AI Overviews, ads, maps and brand searches move real CTR a lot. */
export const GENERIC_CTR = [0, 28, 15, 11, 8, 6, 5, 4, 3.2, 2.6, 2.2];
export const genericCtr = (position: number) => (position <= 1 ? GENERIC_CTR[1] : position <= 10 ? GENERIC_CTR[Math.round(position)] : position <= 20 ? 1 : 0.5);

/** How a site's pages do against the general click rate at their position: 1 = the same, 0.5 = half. */
export type SiteRates = { page: string; ratio: number }[];
type PageRow = { page: string; clicks: number; impressions: number; position: number };
const sameKey = (u: string) => u.replace(/\/+$/, "").toLowerCase();
const isHome = (u: string) => /^https?:\/\/[^/]+\/?$/i.test(u);

/** Page one only: on page two the ranking, not the title, is the problem. */
export const LOW_CTR = { minPosition: 1.5, maxPosition: 10, minImpressions: 200, ratio: 0.6 } as const;
/** Shown often enough, high enough, for its click rate to mean something. */
export const canJudgeCtr = (p: { position: number; impressions: number }) => p.position >= LOW_CTR.minPosition && p.position <= LOW_CTR.maxPosition && p.impressions >= LOW_CTR.minImpressions;
/** The pages a site's own normal is taken from. The home page is left out: most of its clicks come from people who typed the name. */
export const siteRates = (pages: PageRow[]): SiteRates => pages.filter((p) => canJudgeCtr(p) && !isHome(p.page)).map((p) => ({ page: sameKey(p.page), ratio: p.clicks / p.impressions / (genericCtr(p.position) / 100) }));

/** With fewer pages to go by, the general figure fills the gap: one or two pages never set what is normal. */
export const MIN_PAGES = 5;
/** Where all pages of a site are hardly clicked, that is no reason to keep quiet about the ones seen most. */
export const LOWEST_LEVEL = 1 / 3;
/** What most OTHER pages of the site get, as a part of the general click rate. The page being judged is left out, so it can't set its own normal. */
export function siteLevel(rates: SiteRates | null | undefined, page?: string | null): number {
  const own = page && sameKey(page), list = (rates ?? []).filter((r) => r.page !== own).map((r) => r.ratio);
  while (list.length < MIN_PAGES) list.push(1);
  list.sort((a, b) => a - b);
  const mid = list.length / 2, middle = Number.isInteger(mid) ? (list[mid - 1] + list[mid]) / 2 : list[Math.floor(mid)];
  return Math.min(1, Math.max(LOWEST_LEVEL, middle));
}

/** The CTR (%) to expect at this position: the general figure, lowered when the site's other pages get less too. */
export const benchmarkCtr = (position: number, rates?: SiteRates | null, page?: string | null) => Math.round(genericCtr(position) * siteLevel(rates, page) * 100) / 100;

/** Upper end (%) of the one-sided 95% Wilson interval for a click rate: the best CTR the data still allows. */
export function ctrUpper(clicks: number, impressions: number, z = 1.645) {
  if (!(impressions > 0)) return 100;
  const p = Math.min(1, Math.max(0, clicks / impressions)), z2 = z * z;
  const upper = (p + z2 / (2 * impressions) + z * Math.sqrt((p * (1 - p)) / impressions + z2 / (4 * impressions * impressions))) / (1 + z2 / impressions);
  return Math.min(100, upper * 100);
}

/**
 * Low CTR only when the data is clear: even the optimistic end of the page's CTR range
 * stays below 60% of what to expect. Small samples therefore never qualify.
 */
export function isLowCtr(p: { position: number; impressions: number; ctr: number; clicks?: number; page?: string | null }, rates?: SiteRates | null) {
  if (!canJudgeCtr(p)) return false;
  const clicks = typeof p.clicks === "number" ? p.clicks : Math.round((p.ctr * p.impressions) / 100);
  return ctrUpper(clicks, p.impressions) < benchmarkCtr(p.position, rates, p.page) * LOW_CTR.ratio;
}
/** One sentence for every screen, so two pages never give two figures. `expected`: benchmarkCtr() for this page. */
export const lowRateText = (p: { ctr: number; position: number }, expected: number) => `Clicked ${rate(p.ctr)} of the times it was shown, at average position ${p.position.toFixed(1)}. About ${rate(expected)} can be expected there.`;
const rate = (n: number) => `${n > 0 && n < 0.1 ? "under 0.1" : Math.round(n * 10) / 10}%`;
