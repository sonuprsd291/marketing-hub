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
  : `Most of this client's searches come from ${m.name}. Its profile names no country, so add one under Markets served to choose another.`;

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

// ─── Last 7 days beside last 30 ─────────────────────────
export type DayTotals = { date: string; clicks: number; impressions: number; positionSum: number };
export type Window = { start: string; end: string; days: number; clicks: number; impressions: number; position: number | null; perDay: number; prevClicks: number; change: number | null };
const back = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
/** Totals for the last `days` days ending on the newest day with data, next to the same number of days before. Null when a day is missing from most of it. */
export function windowOf(rows: DayTotals[], end: string, days: number): Window | null {
  const start = back(end, days - 1), pick = (a: string, b: string) => rows.filter((r) => r.date >= a && r.date <= b);
  const cur = pick(start, end), prev = pick(back(end, days * 2 - 1), back(end, days)), sum = (l: DayTotals[], k: "clicks" | "impressions" | "positionSum") => l.reduce((n, r) => n + r[k], 0);
  if (cur.length < Math.ceil(days * 0.6)) return null;
  const clicks = sum(cur, "clicks"), impressions = sum(cur, "impressions"), prevClicks = sum(prev, "clicks");
  // A change is only said when both sides have most of their days and enough clicks before to mean something.
  const fair = prev.length >= Math.ceil(days * 0.8) && cur.length >= Math.ceil(days * 0.8) && prevClicks >= MIN_IMPRESSIONS;
  return { start, end, days, clicks, impressions, position: enoughData(impressions) ? Math.round((sum(cur, "positionSum") / impressions) * 10) / 10 : null, perDay: Math.round((clicks / cur.length) * 10) / 10, prevClicks, change: fair ? Math.round(((clicks - prevClicks) / prevClicks) * 100) : null };
}
/** Alerts about search traffic: these go on top of the SEO overview, whatever their age. */
export const TRAFFIC_ALERTS = ["seo_clicks_drop", "rank_drop", "site_down", "robots_server_error"] as const;
/** Windows of several clients added up; null when none has enough days. */
export function addWindows(list: (Window | null)[]): Pick<Window, "clicks" | "impressions" | "change"> & { end: string; clients: number } | null {
  const w = list.filter((x): x is Window => !!x);
  if (!w.length) return null;
  const sum = (k: "clicks" | "impressions" | "prevClicks", l = w) => l.reduce((n, x) => n + x[k], 0), fair = w.filter((x) => x.change !== null);
  return { clicks: sum("clicks"), impressions: sum("impressions"), end: w.reduce((a, x) => (x.end > a ? x.end : a), w[0].end), clients: w.length, change: fair.length ? Math.round(((sum("clicks", fair) - sum("prevClicks", fair)) / sum("prevClicks", fair)) * 100) : null };
}
