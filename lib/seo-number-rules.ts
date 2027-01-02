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
const span = (p: Period) => Math.round((Date.parse(p.end) - Date.parse(p.start)) / 86400000) + 1;
/** Google sends a day's figures two to three days later. A day still empty this long after a good sync had none: that is a real 0. */
export const LATE_DAYS = 5;
/** Two months differ by up to three days, so a period about as long as the other is still "the same period, earlier". */
const ABOUT = 3;
/** Up to which day a source has sent its figures: its newest day with any, or LATE_DAYS before the last good sync when the site had none since. */
export const sentUntil = (newest: string | null | undefined, lastSync: string | null | undefined): string | null => {
  const read = lastSync ? back(lastSync, LATE_DAYS) : null;
  return newest && read ? (newest > read ? newest : read) : newest ?? null;
};
export type FairDates = { current: Period; previous: Period; /** The last day with figures, when the chosen dates go on after it. */ until: string | null };
/**
 * The days two periods can fairly be compared on. Google is two to three days behind, so the chosen dates stop at the last day it sent, and the period before
 * keeps as many days: otherwise every recent range would look like a drop. Dates of quite another length were picked on purpose and stay whole.
 */
export function fairDates(until: string | null | undefined, current: Period, previous: Period): FairDates {
  if (!until || until >= current.end || until < current.start) return { current, previous, until: null };
  const now = { start: current.start, end: until };
  if (Math.abs(span(current) - span(previous)) > ABOUT) return { current: now, previous, until };
  const end = back(previous.start, 1 - span(now));
  return { current: now, previous: { start: previous.start, end: end < previous.end ? end : previous.end }, until };
}
type Sums = { clicks: number; impressions: number; positionSum: number };
export type RangeTotals = Sums & { end: string; /** The part that can fairly be compared with the period before; null when none can. */ compare: { clicks: number; impressions: number; positionSum: number; prevClicks: number; prevImpressions: number; prevPositionSum: number } | null };
/** Enough days of a period are stored to compare it with another. One with gaps would make the other look better than it was. */
export const enoughDays = (stored: number, days: number) => stored >= Math.ceil(days * 0.8);
/** Totals for the chosen dates of one site, on the days that can be compared (fairDates). `sent`: see sentUntil(). Null when most days have no data. */
export function rangeTotals(rows: DayTotals[], current: Period, previous: Period, sent?: string | null): RangeTotals | null {
  const pick = (p: Period) => rows.filter((r) => r.date >= p.start && r.date <= p.end), stored = pick(current);
  if (!stored.length) return null;
  const newest = stored.reduce((a, r) => (r.date > a ? r.date : a), ""), read = !sent ? newest : sent < current.end ? sent : current.end, end = read > newest ? read : newest;
  const fair = fairDates(end, current, previous), all = pick(fair.current), prev = pick(fair.previous), days = span(fair.current);
  // The days after the newest one that Google did send, without anything in them: read, and really 0.
  const known = all.length + span({ start: newest, end }) - 1;
  if (known < Math.ceil(days * 0.6)) return null;
  const sum = (l: DayTotals[], k: keyof Sums) => l.reduce((n, r) => n + r[k], 0), now = { clicks: sum(all, "clicks"), impressions: sum(all, "impressions"), positionSum: sum(all, "positionSum") }, prevClicks = sum(prev, "clicks");
  const ok = enoughDays(known, days) && enoughDays(prev.length, span(fair.previous)) && prevClicks >= MIN_IMPRESSIONS;
  return { end, ...now, compare: ok ? { ...now, prevClicks, prevImpressions: sum(prev, "impressions"), prevPositionSum: sum(prev, "positionSum") } : null };
}
/** Several sites added up. Only the ones that can be compared count towards the change. */
export function addRangeTotals(list: (RangeTotals | null)[]): RangeTotals | null {
  const t = list.filter((x): x is RangeTotals => !!x), c = t.flatMap((x) => x.compare ?? []);
  if (!t.length) return null;
  const sum = (k: keyof NonNullable<RangeTotals["compare"]>) => c.reduce((n, x) => n + x[k], 0), all = (k: keyof Sums) => t.reduce((n, x) => n + x[k], 0);
  return { end: t.reduce((a, x) => (x.end > a ? x.end : a), ""), clicks: all("clicks"), impressions: all("impressions"), positionSum: all("positionSum"), compare: c.length ? { clicks: sum("clicks"), impressions: sum("impressions"), positionSum: sum("positionSum"), prevClicks: sum("prevClicks"), prevImpressions: sum("prevImpressions"), prevPositionSum: sum("prevPositionSum") } : null };
}
/** Alerts about search traffic: these go on top of the SEO overview, whatever their age. */
export const TRAFFIC_ALERTS = ["seo_clicks_drop", "rank_drop", "site_down", "robots_server_error"] as const;
