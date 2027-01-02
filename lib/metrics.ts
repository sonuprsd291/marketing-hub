import { and, between, eq, inArray, sql, asc } from "drizzle-orm";
import { db, metricsDaily, type Client } from "./db";
import { shift, type Range } from "./dates";
import { safeDiv } from "./format";
import { searchTotals } from "./search-dates";

export type Source = "gsc" | "ga4" | "meta" | "google_ads" | "bing" | "shopify" | "woocommerce";
export const SOURCE_LABEL: Record<Source, string> = {
  gsc: "Search Console",
  ga4: "Google Analytics",
  meta: "Meta Ads",
  google_ads: "Google Ads",
  bing: "Bing Webmaster",
  shopify: "Shopify",
  woocommerce: "WooCommerce",
};

export type Totals = {
  impressions: number;
  clicks: number;
  positionSum: number;
  sessions: number;
  users: number;
  conversions: number;
  spend: number;
  leads: number;
  revenue: number;
  purchases: number;
  purchaseRevenue: number;
};

export const emptyTotals = (): Totals => ({
  impressions: 0,
  clicks: 0,
  positionSum: 0,
  sessions: 0,
  users: 0,
  conversions: 0,
  spend: 0,
  leads: 0,
  revenue: 0,
  purchases: 0,
  purchaseRevenue: 0,
});

const sums = {
  purchases: sql<number>`coalesce(sum(${metricsDaily.purchases}),0)::float`,
  purchaseRevenue: sql<number>`coalesce(sum(${metricsDaily.purchaseRevenue}),0)::float`,
  impressions: sql<number>`coalesce(sum(${metricsDaily.impressions}),0)::float`,
  clicks: sql<number>`coalesce(sum(${metricsDaily.clicks}),0)::float`,
  positionSum: sql<number>`coalesce(sum(${metricsDaily.positionSum}),0)::float`,
  sessions: sql<number>`coalesce(sum(${metricsDaily.sessions}),0)::float`,
  users: sql<number>`coalesce(sum(${metricsDaily.users}),0)::float`,
  conversions: sql<number>`coalesce(sum(${metricsDaily.conversions}),0)::float`,
  spend: sql<number>`coalesce(sum(${metricsDaily.spend}),0)::float`,
  leads: sql<number>`coalesce(sum(${metricsDaily.leads}),0)::float`,
  revenue: sql<number>`coalesce(sum(${metricsDaily.revenue}),0)::float`,
};

/** Totals per client for one source over a date range. */
export async function totalsByClient(source: Source | Source[], range: Range, clientIds?: string[]) {
  const sources = Array.isArray(source) ? source : [source];
  const rows = await db
    .select({ clientId: metricsDaily.clientId, ...sums })
    .from(metricsDaily)
    .where(
      and(
        inArray(metricsDaily.source, sources),
        between(metricsDaily.date, range.start, range.end),
        clientIds ? inArray(metricsDaily.clientId, clientIds.length ? clientIds : ["00000000-0000-0000-0000-000000000000"]) : undefined,
      ),
    )
    .groupBy(metricsDaily.clientId);
  const map = new Map<string, Totals>();
  for (const { clientId, ...t } of rows) map.set(clientId, t);
  return map;
}

export async function totalsFor(clientId: string, source: Source | Source[], range: Range): Promise<Totals> {
  return (await totalsByClient(source, range, [clientId])).get(clientId) ?? emptyTotals();
}

/**
 * What one client's sources sent, now and before: added up, and `each` on its own. A sum of Meta and Google Ads can only be compared when both have data in both periods,
 * so adCells() in screen-number-rules.ts asks for each. `read`: for a test, which brings its own figures.
 */
export async function sentFor(c: Pick<Client, "id" | "metaAdAccountId" | "googleAdsCustomerId">, sources: Source[], current: Range, previous: Range, read = totalsFor) {
  const account: Partial<Record<Source, string | null>> = { meta: c.metaAdAccountId, google_ads: c.googleAdsCustomerId };
  const each = await Promise.all(sources.map(async (source) => {
    const [cur, prev] = await Promise.all([read(c.id, source, current), read(c.id, source, previous)]);
    return { source, name: SOURCE_LABEL[source], linked: !(source in account) || !!account[source], cur, prev };
  }));
  const sum = (when: "cur" | "prev") => each.reduce((t, s) => addTotals(t, s[when]), emptyTotals());
  return { cur: sum("cur"), prev: sum("prev"), each };
}

/** Ads, Google search and website visits by client, now and before: what Home and its Results tab show. */
export async function sentByClient(ids: string[], current: Range, previous: Range) {
  const of = async (source: Source) => { const [cur, prev] = await Promise.all([totalsByClient(source, current, ids), totalsByClient(source, previous, ids)]); return { cur, prev }; };
  // Google's search figures come late: only days that can be compared count, and a client without them has nothing before.
  const search = async () => {
    const list = [...(await searchTotals(ids, current, previous)).entries()];
    return {
      cur: new Map(list.map(([id, t]) => [id, { ...emptyTotals(), clicks: t.clicks, impressions: t.impressions, positionSum: t.positionSum }])),
      prev: new Map(list.flatMap(([id, { compare: c }]) => (c ? [[id, { ...emptyTotals(), clicks: c.prevClicks, impressions: c.prevImpressions, positionSum: c.prevPositionSum }] as const] : []))),
    };
  };
  const [meta, google, gsc, ga4] = await Promise.all([of("meta"), of("google_ads"), search(), of("ga4")]);
  return { meta, google, gsc, ga4 };
}

export function addTotals(a: Totals, b: Totals): Totals {
  const out = emptyTotals();
  for (const k of Object.keys(out) as (keyof Totals)[]) out[k] = a[k] + b[k];
  return out;
}

/** Rates to calculate with: 0 when there is nothing to divide by. To show or compare one, use leadStats() or purchaseStats(), where it is unknown. */
export const derived = (t: Totals) => ({
  ctr: safeDiv(t.clicks, t.impressions) * 100,
  cpc: safeDiv(t.spend, t.clicks),
  cpl: safeDiv(t.spend, t.leads),
  position: safeDiv(t.positionSum, t.impressions),
  convRate: safeDiv(t.conversions, t.sessions) * 100,
});

export async function dailySeries(clientId: string | null, sources: Source[], range: Range, clientIds?: string[]) {
  const rows = await db
    .select({ date: metricsDaily.date, source: metricsDaily.source, ...sums })
    .from(metricsDaily)
    .where(
      and(
        clientId ? eq(metricsDaily.clientId, clientId) : undefined,
        clientIds ? inArray(metricsDaily.clientId, clientIds.length ? clientIds : ["00000000-0000-0000-0000-000000000000"]) : undefined,
        inArray(metricsDaily.source, sources),
        between(metricsDaily.date, range.start, range.end),
      ),
    )
    .groupBy(metricsDaily.date, metricsDaily.source)
    .orderBy(asc(metricsDaily.date));
  return rows;
}

type DailyRow = Awaited<ReturnType<typeof dailySeries>>[number];

/**
 * Turn daily rows into chart points (one per day, dates without imported rows left unavailable).
 * Each field sums across all sources present for that date; `derive` can
 * compute ratios from the summed totals, with null for a day that has none.
 */
export function toChart(
  rows: DailyRow[],
  range: Range,
  fields: Record<string, (t: Totals) => number | null>,
) {
  const byDate = new Map<string, Totals>();
  for (const r of rows) {
    byDate.set(r.date, addTotals(byDate.get(r.date) ?? emptyTotals(), r));
  }
  const points: Record<string, number | string | null>[] = [];
  for (let d = range.start; d <= range.end; d = shift(d, 1)) {
    const t = byDate.get(d) ?? emptyTotals();
    const point: Record<string, number | string | null> = { date: d.slice(5) };
    for (const [key, fn] of Object.entries(fields)) { const v = byDate.has(d) ? fn(t) : null; point[key] = v === null ? null : Math.round(v * 100) / 100; }
    points.push(point);
  }
  return points;
}
