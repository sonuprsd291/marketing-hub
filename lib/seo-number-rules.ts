/** One meaning for every SEO number: when there is enough data to show it, which position is meant, and what counts once. Pure. */
import { countriesIn, countryName, countryOf } from "./countries";

/** Below this many impressions in the period, a position or click-through rate is chance, not a result. */
export const MIN_IMPRESSIONS = 10;
export const TOO_LITTLE = "Too little data";
export const NOT_SHOWING = "Not showing";
export const enoughData = (impressions: number | null | undefined) => (impressions ?? 0) >= MIN_IMPRESSIONS;
/** A position for a screen: the figure, “Too little data”, or a dash when the site didn't show at all. */
export const positionText = (position: number | null | undefined, impressions: number | null | undefined) =>
  !impressions || position === null || position === undefined || !(position > 0) ? "—" : enoughData(impressions) ? position.toFixed(1) : TOO_LITTLE;
export const ctrText = (ctr: number, impressions: number, digits = 1) => (!impressions ? "—" : enoughData(impressions) ? `${ctr.toFixed(digits)}%` : TOO_LITTLE);
type SiteTotals = Omit<DayTotals, "date">;
/**
 * A site's click rate and average position for a tile: the texts above, and a change only when both periods have enough data. A site
 * that wasn't shown has no position: as a 0 it would read as a move to the very top. Shown but never clicked is a real 0%.
 */
export function searchCells(now: SiteTotals, before: SiteTotals) {
  const ctr = (t: SiteTotals) => (t.clicks / t.impressions) * 100, position = (t: SiteTotals) => t.positionSum / t.impressions || undefined;
  const compared = (rate: typeof position, t: SiteTotals) => (enoughData(t.impressions) ? rate(t) : undefined);
  return {
    ctr: { value: ctrText(ctr(now), now.impressions, 2), cur: compared(ctr, now), prev: compared(ctr, before) },
    position: { value: positionText(position(now), now.impressions), cur: compared(position, now), prev: compared(position, before) },
  };
}
const RATES = ["position", "ctr", "ctrPct"] as const;
/**
 * For the connector: in every row with its own impressions, a position or rate from under 10 of them is taken out and
 * `dataNote` says why, so chance is never read as a result. Goes through lists and nested rows.
 */
export function noChance<T>(value: T): T {
  if (Array.isArray(value)) return value.map(noChance) as T;
  if (!value || typeof value !== "object" || value instanceof Date) return value;
  const out = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, noChance(v)])) as Record<string, unknown>;
  if (typeof out.impressions === "number" && !enoughData(out.impressions)) {
    const had = RATES.filter((k) => k in out);
    for (const k of had) out[k] = null;
    if (had.length) out.dataNote = out.impressions ? TOO_LITTLE : "No impressions";
  }
  return out as T;
}

// ─── The main position ──────────────────────────────────
/**
 * The country positions are read in. It comes from the client's own profile (the first country its markets name), then
 * from the place set for its Google checks. Neither names one: the country most of its clicks come from, said as such.
 * Nothing clear: null, and positions cover every country.
 */
export type Market = { code: string; name: string; from: "profile" | "place" | "clicks"; others: string[] };
export function mainMarket(o: { markets?: string | null; place?: string | null; countries?: { country: string; clicks: number; impressions: number }[] }): Market | null {
  const own = countriesIn(o.markets);
  if (own.length) return { code: own[0], name: countryName(own[0]), from: "profile", others: own.slice(1).map(countryName) };
  const place = countryOf((o.place ?? "").split(",").at(-1));
  if (place) return { code: place, name: countryName(place), from: "place", others: [] };
  const rows = (o.countries ?? []).filter((r) => r.country && r.country !== "zzz"), by = rows.some((r) => r.clicks >= MIN_IMPRESSIONS) ? "clicks" as const : "impressions" as const;
  const total = rows.reduce((n, r) => n + r[by], 0), top = [...rows].sort((a, b) => b[by] - a[by])[0];
  return top && total >= MIN_IMPRESSIONS && top[by] / total > 0.5 ? { code: top.country, name: countryName(top.country), from: "clicks", others: [] } : null;
}
export const marketWhy = (m: Market | null) => !m ? "Every country together: the client's profile names no country and no single country leads its searches."
  : m.from === "profile" ? `${m.name} is the main market in the client's profile.`
  : m.from === "place" ? `${m.name} is the place set for this client's Google checks.`
  : `Most of this client's searches come from ${m.name}. Its profile names no country, so add one under Areas served to choose another.`;

// ─── Volumes ────────────────────────────────────────────
/**
 * Monthly searches of a group. Google gives close variants one shared figure: the same number with the same twelve
 * months. Those count once; adding them up would count the same people several times.
 */
export function sumVolumes(rows: { searches: number | null | undefined; volumeKey?: string | null; trend?: number[] | null }[]): number {
  const seen = new Set<string>();
  let n = 0;
  for (const r of rows) {
    if (!r.searches) continue;
    const key = r.volumeKey ?? (r.trend?.length ? `${r.searches}:${r.trend.join()}` : null);
    if (key) { if (seen.has(key)) continue; seen.add(key); }
    n += r.searches;
  }
  return n;
}

// ─── Totals for the chosen dates ─────────────────────────
export type DayTotals = { date: string; clicks: number; impressions: number; positionSum: number };
const back = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
type Period = { start: string; end: string };
export type RangeTotals = { end: string; clicks: number; impressions: number; /** The part that can fairly be compared with the period before; null when none can. */ compare: { clicks: number; impressions: number; prevClicks: number; prevImpressions: number } | null };
const span = (p: Period) => Math.round((Date.parse(p.end) - Date.parse(p.start)) / 86400000) + 1;
/**
 * Totals for the chosen dates of one site. Google is about three days behind, so the figures stop at its newest day, and
 * a period of the same length before is cut by the same days: otherwise every recent range would look like a drop.
 * Null when most days have no data.
 */
export function rangeTotals(rows: DayTotals[], current: Period, previous: Period): RangeTotals | null {
  const pick = (a: string, b: string) => rows.filter((r) => r.date >= a && r.date <= b), all = pick(current.start, current.end);
  if (!all.length) return null;
  const end = all.reduce((a, r) => (r.date > a ? r.date : a), ""), days = span({ start: current.start, end });
  if (all.length < Math.ceil(days * 0.6)) return null;
  const prevEnd = span(current) === span(previous) ? back(previous.end, span({ start: end, end: current.end }) - 1) : previous.end, prev = pick(previous.start, prevEnd);
  const sum = (l: DayTotals[], k: "clicks" | "impressions") => l.reduce((n, r) => n + r[k], 0), clicks = sum(all, "clicks"), impressions = sum(all, "impressions"), prevClicks = sum(prev, "clicks");
  const fair = all.length >= Math.ceil(days * 0.8) && prev.length >= Math.ceil(span({ start: previous.start, end: prevEnd }) * 0.8) && prevClicks >= MIN_IMPRESSIONS;
  return { end, clicks, impressions, compare: fair ? { clicks, impressions, prevClicks, prevImpressions: sum(prev, "impressions") } : null };
}
/** Several sites added up. Only the ones that can be compared count towards the change. */
export function addRangeTotals(list: (RangeTotals | null)[]): RangeTotals | null {
  const t = list.filter((x): x is RangeTotals => !!x), c = t.flatMap((x) => x.compare ?? []);
  if (!t.length) return null;
  const sum = (k: "clicks" | "impressions" | "prevClicks" | "prevImpressions") => c.reduce((n, x) => n + x[k], 0);
  return { end: t.reduce((a, x) => (x.end > a ? x.end : a), ""), clicks: t.reduce((n, x) => n + x.clicks, 0), impressions: t.reduce((n, x) => n + x.impressions, 0), compare: c.length ? { clicks: sum("clicks"), impressions: sum("impressions"), prevClicks: sum("prevClicks"), prevImpressions: sum("prevImpressions") } : null };
}
/** Alerts about search traffic: these go on top of the SEO overview, whatever their age. */
export const TRAFFIC_ALERTS = ["seo_clicks_drop", "rank_drop", "site_down", "robots_server_error"] as const;
