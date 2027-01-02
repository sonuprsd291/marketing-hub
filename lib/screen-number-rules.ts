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
import { blank, channelGap, known, type Known } from "./report-data-rules";
import { prettyDate, prettyRange, type Range } from "./dates";
import { ctrText, enoughData, positionText, type FairDates, type RangeTotals } from "./seo-number-rules";

/** A count or an amount: known in each period that has data, also when it is 0. */
export const countCell = (has: Known, now: number, before: number, show: (v: number) => string) => rateCell(has.now ? now : null, has.before ? before : null, show);
/** Under a dash, why it is one: the source is not connected, or it sent nothing for these dates (`none`: shorter words, for a table). Undefined when there is data. */
export const emptyNote = (hasData: boolean, connected = true, none = "No data in this period") => (hasData ? undefined : connected ? none : "Not connected");
/** A number with the line under it: why there is none, or else a `note` about what its change covers. A cost without any results is a dash for that reason alone, so it gets no note. */
const withHint = <C extends { value: string }>(cell: C, why?: string, note?: string) => ({ ...cell, hint: why ?? (cell.value === "—" ? undefined : note) });

type Row = { cur?: Totals; prev?: Totals };
/** One of the channels behind a sum, such as a client's Google Ads. `linked`: left out, it is. */
export type Channel = Row & { name: string; linked?: boolean };
/** In place of the change of a sum: which channel has no data in one of the periods, in the words of the client reports. `when`: left empty in a table. Undefined when they can be compared. */
export function gapNote(channels: Channel[], when = " in this period") {
  const gap = channelGap(channels), name = gap?.channel.name;
  return !gap ? undefined : gap.missing === "before" ? `No earlier data for ${name}` : gap.channel.linked === false ? `${name} not connected` : `No data for ${name}${when}`;
}

/**
 * Several accounts as one figure. It adds up everything this period has, but the change compares like with like: only the ones with data in both
 * periods. Otherwise an account whose data stopped would read as a fall, and a new one as growth. The accounts inside one entry, such as a client's Meta
 * and Google Ads, are compared as a whole or not at all (channelGap). `noun`: what the entries are, for the note.
 */
export function sumCells<R extends Row>(entries: R[][], noun = "clients") {
  type Of = (t: Totals, row: R) => number;
  type When = "cur" | "prev";
  const sent = (rows: R[], when: When) => rows.some((r) => { const t = r[when]; return !!t && !blank(t); });
  const any = entries.filter((e) => sent(e, "cur") || sent(e, "prev")), both = any.filter((e) => sent(e, "cur") && sent(e, "prev") && !channelGap(e));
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

/** What one source sent for each client, now and before. */
export type Sent = { cur: Map<string, Totals>; prev: Map<string, Totals> };
/** One service of these clients together: the channels of each. Several clients are compared account by account; one client's Meta and Google as a whole, as on its own page. */
function sourceCells(clients: Channel[][], linked: boolean, noun: string) {
  const one = clients.length === 1 ? clients[0] : null, cells = sumCells(one ? [one] : clients.flat().map((a) => [a]), noun);
  const why = emptyNote(cells.has.now, linked), note = cells.note ?? gapNote(one ?? []);
  return {
    has: cells.has, linked, note,
    /** As in sumCells(), with what goes under the number. */
    count: (...of: Parameters<typeof cells.count>) => withHint(cells.count(...of), why, note),
    per: (...of: Parameters<typeof cells.per>) => withHint(cells.per(...of), why, note),
    /** Under the number in a table, in shorter words. */
    short: emptyNote(cells.has.now, linked, "No data") ?? cells.note ?? gapNote(one ?? [], ""),
  };
}
export type SourceCells = ReturnType<typeof sourceCells>;
type Linked = Parameters<typeof adsLinked>[0] & { id: string; gscSiteUrl: string | null; ga4PropertyId: string | null };
/** Ads, Google search and website visits of these clients together, as Home and its Results tab show them. `noun`: what they are, for the note under a total. */
export function clientCells(clients: Linked[], d: Record<"meta" | "google" | "gsc" | "ga4", Sent>, noun = "clients") {
  const of = (sent: Sent, name: string, c: Linked, account: unknown): Channel => ({ name, linked: !!account, cur: sent.cur.get(c.id), prev: sent.prev.get(c.id) });
  return {
    paid: sourceCells(clients.map((c) => [of(d.meta, "Meta Ads", c, c.metaAdAccountId), of(d.google, "Google Ads", c, c.googleAdsCustomerId)]), clients.some(adsLinked), "accounts"),
    search: sourceCells(clients.map((c) => [of(d.gsc, "Search Console", c, c.gscSiteUrl)]), clients.some((c) => c.gscSiteUrl), noun),
    site: sourceCells(clients.map((c) => [of(d.ga4, "Google Analytics", c, c.ga4PropertyId)]), clients.some((c) => c.ga4PropertyId), noun),
  };
}

type Searches = Pick<Totals, "clicks" | "impressions" | "positionSum">;
/** Search Console, two periods. A position or click rate from under 10 impressions is chance: “Too little data”, and nothing to compare with. */
export function searchCells(t: Searches, p: Searches) {
  const has = known({ cur: t, prev: p }), fair = enoughData(t.impressions) && enoughData(p.impressions);
  const ctr = (x: Searches) => safeDiv(x.clicks, x.impressions) * 100, position = (x: Searches) => safeDiv(x.positionSum, x.impressions);
  const rate = (of: (x: Searches) => number, value: string) => ({ value, cur: fair ? of(t) : undefined, prev: fair ? of(p) : undefined });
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

/** searchCells() for one site from searchTotals(), so the change is only over days that can be compared. `until`: how far Google's figures go, when that is before the chosen end. */
export function googleCells(t: RangeTotals | undefined, chosen: Range) {
  const none = { clicks: 0, impressions: 0, positionSum: 0 }, c = t?.compare;
  return { ...searchCells(t ?? none, c ? { clicks: c.prevClicks, impressions: c.prevImpressions, positionSum: c.prevPositionSum } : none), until: t && t.end < chosen.end ? t.end : null, compared: !!c };
}
/** The four numbers of a site in Google search, for the strip on top of a page. `some`: a few days did arrive, only too few for a total. */
export function searchTiles(s: ReturnType<typeof googleCells>, some = false) {
  const hint = s.has.now ? undefined : some ? "Too few days have arrived yet" : emptyNote(false);
  return [
    { label: "Clicks", ...s.clicks, hint },
    { label: "Times shown in Google", ...s.impressions, hint },
    { label: "Click rate", ...s.ctr, hint },
    { label: "Average position", ...s.position, invert: true, places: true, hint },
  ];
}
/** In one line, which days are compared when Google is behind. Null when the chosen dates are complete. */
export const fairNote = (d: FairDates, source = "Google") => (d.until ? `${source} has sent figures up to ${prettyDate(d.until)}, so ${prettyRange(d.current)} is compared with ${prettyRange(d.previous)}.` : null);

/**
 * Ads, two periods. `shop`: the results are purchases, not leads. `each`: the accounts behind a sum, from sentFor(). When one of them has no data in one
 * of the periods there is no change, and `gap` says why. `linked`: is any of them connected? The three numbers bring the line that goes under them.
 */
export function adCells(t: Totals, p: Totals, shop: boolean, currency: string, each: Channel[] = [], linked = true) {
  const data = known({ cur: t, prev: p }), gap = gapNote(each), why = emptyNote(data.now, linked), m = (v: number) => money(v, currency), result = shop ? "purchases" : "leads";
  /** `before`: also false when the sum before can't be compared. */
  const has: Known = { now: data.now, before: data.before && !gap };
  const cost = (x: Totals) => (shop ? purchaseStats(x).cpa : leadStats(x).cpl), { ctr, cpc } = leadStats(t);
  return {
    has, gap,
    spend: withHint(countCell(has, t.spend, p.spend, m), why, gap),
    results: withHint(countCell(has, t[result], p[result], (v) => num(v, 1)), why, gap),
    cost: withHint(rateCell(cost(t), has.before ? cost(p) : null, m), why, gap),
    ctr: ctr === null ? "—" : pct(ctr),
    cpc: cpc === null ? "—" : m(cpc),
    /** Both rates in one line under another number, each only when it is known. */
    ratesNote: [ctr !== null && `Click rate ${pct(ctr)}`, cpc !== null && `${m(cpc)} a click`].filter(Boolean).join(" · ") || undefined,
  };
}
