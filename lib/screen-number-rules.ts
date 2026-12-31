/**
 * What a screen shows for a number, by the rules the client reports follow: no data, too little data and 0 are different results.
 * A period that sent nothing shows a dash and is never compared, and nor is a rate with nothing to divide by. A real 0 stays 0.
 * Only for showing: to calculate with a rate, use derived() in metrics.ts, where one without data is 0.
 * Pure: no server imports, so scripts/test-screen-numbers.mjs can load it.
 */
import { leadStats, purchaseStats } from "./client-reporting";
import { adsLinked } from "./client-services";
import { money, num, orDash, pct, rateCell, safeDiv } from "./format";
import type { Totals } from "./metrics";
import { blank, known, type Known } from "./report-data-rules";
import { ctrText, enoughData, positionText } from "./seo-number-rules";

/** A count or an amount: known in each period that has data, also when it is 0. */
export const countCell = (has: Known, now: number, before: number, show: (v: number) => string) => rateCell(has.now ? now : null, has.before ? before : null, show);
/** Under a dash, why it is one: the source is not connected, or it sent nothing for these dates (`none`: shorter words, for a table). Undefined when there is data. */
export const emptyNote = (hasData: boolean, connected = true, none = "No data in this period") => (hasData ? undefined : connected ? none : "Not connected");

/** What one source sent for each client, now and before. */
export type Sent = { cur: Map<string, Totals>; prev: Map<string, Totals> };
type Row = { cur?: Totals; prev?: Totals };

/**
 * Several accounts as one figure. It adds up everything this period has, but the change compares like with like: only the ones with data in both
 * periods. Otherwise an account whose data stopped would read as a fall, and a new one as growth. The accounts inside one entry are compared as a
 * whole, so a single entry says the same as countCell. `noun`: what the entries are, for the note.
 */
export function sumCells<R extends Row>(entries: R[][], noun = "clients") {
  type Of = (t: Totals, row: R) => number;
  type When = "cur" | "prev";
  const sent = (rows: R[], when: When) => rows.some((r) => { const t = r[when]; return !!t && !blank(t); });
  const any = entries.filter((e) => sent(e, "cur") || sent(e, "prev")), both = any.filter((e) => sent(e, "cur") && sent(e, "prev"));
  const has: Known = { now: sent(any.flat(), "cur"), before: sent(any.flat(), "prev") };
  const sum = (list: R[][], when: When, of: Of) => list.flat().reduce((n, r) => { const t = r[when]; return t ? n + of(t, r) : n; }, 0);
  const cell = (of: (list: R[][], when: When) => number | null, show: (v: number) => string) => {
    const change = (when: When) => (both.length ? of(both, when) ?? undefined : undefined);
    return { value: orDash(has.now ? of(any, "cur") : null, show), cur: change("cur"), prev: change("prev") };
  };
  return {
    has,
    /** A count or an amount. */
    count: (of: Of, show: (v: number) => string) => cell((list, when) => sum(list, when, of), show),
    /** One for each of the other, such as spend per lead. A dash with nothing to divide by. */
    per: (top: Of, under: Of, show: (v: number) => string) => cell((list, when) => { const n = sum(list, when, under); return n > 0 ? sum(list, when, top) / n : null; }, show),
    /** Under the number, when the change leaves some of them out. */
    note: both.length && both.length < any.length ? `${both.length} of ${any.length} ${noun} compared` : undefined,
  };
}

/** One service of these clients together. Several clients are compared account by account; one client's Meta and Google are added up first, as on its own page. */
function sourceCells<C extends { id: string }>(clients: C[], accounts: Sent[], isLinked: (c: C) => unknown) {
  const rows = clients.flatMap((c) => accounts.map((a) => ({ cur: a.cur.get(c.id), prev: a.prev.get(c.id) })));
  const cells = sumCells(clients.length > 1 ? rows.map((r) => [r]) : [rows], accounts.length > 1 ? "accounts" : "clients"), linked = clients.some(isLinked);
  /** `hint` goes under the number: why there is none, or how many its change covers. */
  return { ...cells, linked, hint: emptyNote(cells.has.now, linked) ?? cells.note };
}
export type SourceCells = ReturnType<typeof sourceCells>;
type Linked = Parameters<typeof adsLinked>[0] & { id: string; gscSiteUrl: string | null; ga4PropertyId: string | null };
/** Ads, Google search and website visits of these clients together, as Home and its Results tab show them. */
export const clientCells = (clients: Linked[], d: Record<"meta" | "google" | "gsc" | "ga4", Sent>) => ({
  paid: sourceCells(clients, [d.meta, d.google], adsLinked), search: sourceCells(clients, [d.gsc], (c) => c.gscSiteUrl), site: sourceCells(clients, [d.ga4], (c) => c.ga4PropertyId),
});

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
