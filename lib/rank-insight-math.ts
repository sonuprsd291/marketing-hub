import { benchmarkCtr, isLowCtr, type CtrCurve } from "./ctr-benchmark";
import { sameSite } from "./seo-insights-math";

/** Days of Search Console data behind the CTR, own-pages and country figures on Rankings. */
export const RANK_WINDOW_DAYS = 28;

export type CtrCheck = { clicks: number; impressions: number; ctr: number; position: number | null; typical: number | null; status: "low" | "typical" | "high" | "few" | "moved" | "none" };
/** Places a keyword may move inside the window before its clicks belong to another position than the one shown. */
const MOVED = 3;
/**
 * CTR over the window against what the position on screen usually gets (the site's own curve when known).
 * `shown` is that position. "low" only when the data is clear (see isLowCtr); "few" = too few impressions to judge;
 * "moved" = the position changed too much in the window for a fair comparison.
 */
export function ctrCheck(points: { date: string; clicks: number; impressions: number; position: number }[], from: string, shown: number | null, curve?: CtrCurve | null): CtrCheck {
  let clicks = 0, impressions = 0, weighted = 0;
  for (const p of points) if (p.date >= from) { clicks += p.clicks; impressions += p.impressions; weighted += p.position * p.impressions; }
  if (!impressions) return { clicks, impressions, ctr: 0, position: shown, typical: null, status: "none" };
  const ctr = Math.round((clicks / impressions) * 1000) / 10, few = impressions < 50 || shown === null || shown > 20;
  const typical = shown !== null && shown <= 20 ? Math.round(benchmarkCtr(shown, curve) * 10) / 10 : null;
  const status = few || typical === null ? "few" : Math.abs(weighted / impressions - shown!) > MOVED ? "moved" : isLowCtr({ position: shown!, impressions, clicks, ctr }, curve) ? "low" : ctr >= typical * 1.3 ? "high" : "typical";
  return { clicks, impressions, ctr, position: shown, typical, status };
}

export type OwnPage = { page: string; clicks: number; impressions: number; position: number; share: number };
/**
 * The site's pages that showed for one search, biggest first. Two or more pages each taking 10%+ of the
 * impressions means they compete: Google keeps switching between them.
 */
export function ownPages(rows: { page: string; clicks: number; impressions: number; positionSum: number }[]): { pages: OwnPage[]; competing: boolean } {
  const total = rows.reduce((a, r) => a + r.impressions, 0);
  const pages = rows.filter((r) => r.impressions > 0).map((r) => ({ page: r.page, clicks: r.clicks, impressions: r.impressions, position: Math.round((r.positionSum / r.impressions) * 10) / 10, share: total ? Math.round((r.impressions / total) * 100) : 0 }))
    .sort((a, b) => b.impressions - a.impressions);
  return { pages, competing: pages.filter((p) => p.share >= 10).length >= 2 };
}

export type Competitor = { position: number; domain: string; url: string | null; you: boolean };
/** Who ranks for the keyword on the latest live check, in order, with the client's own result marked. */
export function serpCompetitors(rows: { position: number; domain: string; url: string | null }[], website: string | null | undefined, limit = 10): Competitor[] {
  const host = String(website ?? "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/:?#]/)[0];
  return [...rows].sort((a, b) => a.position - b.position).slice(0, limit).map((r) => ({ ...r, you: sameSite(r.domain.replace(/^www\./, ""), host) }));
}

/** The results just above the client: the sites to beat next. Everything on page one when the client is not on it. */
export function toBeat(list: Competitor[]): Competitor[] {
  const at = list.findIndex((x) => x.you);
  return at < 0 ? list.filter((x) => x.position <= 10) : list.slice(Math.max(0, at - 3), at);
}
