/**
 * What a screen shows for a number, by the rules the client reports follow: no data, too little data and 0 are different results.
 * A period that sent nothing shows a dash and is never compared, and nor is a rate with nothing to divide by. A real 0 stays 0.
 * Only for showing: to calculate with a rate, use derived() in metrics.ts, where one without data is 0.
 * Pure: no server imports, so scripts/test-screen-numbers.mjs can load it.
 */
import { leadStats, purchaseStats } from "./client-reporting";
import { money, num, pct, rateCell, safeDiv } from "./format";
import type { Totals } from "./metrics";
import { known, type Known } from "./report-data-rules";
import { ctrText, enoughData, positionText } from "./seo-number-rules";

/** A count or an amount: known in each period that has data, also when it is 0. */
export const countCell = (has: Known, now: number, before: number, show: (v: number) => string) => rateCell(has.now ? now : null, has.before ? before : null, show);
/** Under a dash, why it is one: the source is not connected, or it sent nothing for these dates. Undefined when there is data. */
export const emptyNote = (hasData: boolean, connected = true) => (hasData ? undefined : connected ? "No data in this period" : "Not connected");

/** Search Console, two periods. A position or click rate from under 10 impressions is chance: “Too little data”, and nothing to compare with. */
export function searchCells(t: Totals, p: Totals) {
  const has = known({ cur: t, prev: p }), fair = enoughData(t.impressions) && enoughData(p.impressions);
  const ctr = (x: Totals) => safeDiv(x.clicks, x.impressions) * 100, position = (x: Totals) => safeDiv(x.positionSum, x.impressions);
  const rate = (of: (x: Totals) => number, value: string) => ({ value, cur: fair ? of(t) : undefined, prev: fair ? of(p) : undefined });
  return {
    has,
    clicks: countCell(has, t.clicks, p.clicks, num),
    impressions: countCell(has, t.impressions, p.impressions, num),
    ctr: rate(ctr, ctrText(ctr(t), t.impressions, 2)),
    position: rate(position, positionText(position(t), t.impressions)),
    /** The position in the line under another number. */
    positionNote: enoughData(t.impressions) ? `pos ${position(t).toFixed(1)}` : "Too little data for a position",
  };
}

/** Ads, two periods. `shop`: the results are purchases, not leads. */
export function adCells(t: Totals, p: Totals, shop: boolean, currency: string) {
  const has = known({ cur: t, prev: p }), m = (v: number) => money(v, currency), result = shop ? "purchases" : "leads";
  const cost = (x: Totals) => (shop ? purchaseStats(x).cpa : leadStats(x).cpl), { ctr, cpc } = leadStats(t);
  return {
    has,
    spend: countCell(has, t.spend, p.spend, m),
    results: countCell(has, t[result], p[result], (v) => num(v, 1)),
    cost: rateCell(cost(t), cost(p), m),
    ctr: ctr === null ? "—" : pct(ctr),
    cpc: cpc === null ? "—" : m(cpc),
    /** Both rates in one line under another number, each only when it is known. */
    ratesNote: [ctr !== null && `Click rate ${pct(ctr)}`, cpc !== null && `${m(cpc)} a click`].filter(Boolean).join(" · ") || undefined,
  };
}
