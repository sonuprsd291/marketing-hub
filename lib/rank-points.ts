import "server-only";
import { wholePage } from "./gsc-page-sql";
/** The one place ranking positions are read from: the client's main market, the site's best page for each search. */
import { and, eq, gte, inArray, lte, ne, sql } from "drizzle-orm";
import { db, clients, gscFacts, gscFactDays, rankHistory, type Client } from "./db";
import { daysAgo } from "./dates";
import { shiftDay } from "./gsc-store-math";
import { mainMarket, marketWhy, type Market } from "./seo-number-rules";
import type { RankPoint } from "./rank-math";

type MarketClient = Pick<Client, "id" | "businessProfile" | "serpLocation">;
/** market null = every country together. `end` = the newest day stored: "this week" ends there. */
export type RankBasis = { market: Market | null; label: string; why: string; end: string; connected: boolean; /** Any day read in the last month or so. Without one, no impressions is unknown, not “not showing”. */ read: boolean };
const ONE = (n: number) => Math.round(n * 10) / 10;

export async function marketOf(c: MarketClient): Promise<Market | null> {
  const named = mainMarket({ markets: c.businessProfile?.markets, place: c.serpLocation });
  if (named) return named;
  const countries = await db.select({ country: gscFacts.country, clicks: sql<number>`sum(${gscFacts.clicks})::int`, impressions: sql<number>`sum(${gscFacts.impressions})::int` })
    .from(gscFacts).where(and(eq(gscFacts.clientId, c.id), eq(gscFacts.page, ""), gte(gscFacts.date, daysAgo(90)))).groupBy(gscFacts.country);
  return mainMarket({ countries });
}

/** Which country positions are read in, why, and up to which day. Until about a month of full data is stored it is every country together, and says so. */
export async function rankBasis(clientId: string): Promise<RankBasis> {
  const c = await db.query.clients.findFirst({ where: eq(clients.id, clientId) });
  const last = daysAgo(2), from = daysAgo(30);
  const [days] = await db.select({ n: sql<number>`count(*)::int`, end: sql<string | null>`max(${gscFactDays.date})::text` }).from(gscFactDays).where(and(eq(gscFactDays.clientId, clientId), gte(gscFactDays.date, from), lte(gscFactDays.date, last)));
  const connected = Boolean(c?.gscSiteUrl);
  if (c && (days?.n ?? 0) >= 21) {
    const market = await marketOf(c);
    return { market, label: market?.name ?? "All countries", why: marketWhy(market), end: days.end ?? last, connected, read: true };
  }
  const [h] = await db.select({ end: sql<string | null>`max(${rankHistory.date})::text` }).from(rankHistory).where(and(gte(rankHistory.date, daysAgo(45)), sql`${rankHistory.keywordId} in (select id from rank_keywords where client_id = ${clientId})`));
  return { market: null, label: "All countries", why: "Every country together, until a month of full Search Console data is stored. Then positions switch to the client's main market.", end: h?.end && h.end < last ? h.end : last, connected, read: Boolean(days?.n || h?.end) };
}

/** Daily positions of these keywords on that basis, oldest first. */
export async function rankPoints(clientId: string, kws: { id: string; keyword: string }[], from: string, basis: RankBasis): Promise<Map<string, RankPoint[]>> {
  const out = new Map<string, RankPoint[]>();
  if (!kws.length) return out;
  const push = (id: string, p: RankPoint) => { const l = out.get(id); if (l) l.push(p); else out.set(id, [p]); };
  if (!basis.market) {
    const rows = await db.select().from(rankHistory).where(and(inArray(rankHistory.keywordId, kws.map((k) => k.id)), gte(rankHistory.date, from))).orderBy(rankHistory.date);
    for (const h of rows) push(h.keywordId, { date: String(h.date), position: h.position, clicks: h.clicks, impressions: h.impressions, page: h.page, mobile: h.mobilePosition, desktop: h.desktopPosition });
    return out;
  }
  const sum = (c: typeof gscFacts.clicks | typeof gscFacts.impressions) => sql<number>`sum(${c})::int`;
  const where = and(eq(gscFacts.clientId, clientId), inArray(gscFacts.query, kws.map((k) => k.keyword)), gte(gscFacts.date, from), eq(gscFacts.country, basis.market.code));
  const [rows, pages] = await Promise.all([
    db.select({ query: gscFacts.query, date: sql<string>`${gscFacts.date}::text`, device: gscFacts.device, clicks: sum(gscFacts.clicks), impressions: sum(gscFacts.impressions), ps: sql<number>`sum(${gscFacts.positionSum})::float` })
      .from(gscFacts).where(and(where, eq(gscFacts.page, ""))).groupBy(gscFacts.query, gscFacts.date, gscFacts.device),
    // The page shown most on each day.
    db.selectDistinctOn([gscFacts.query, gscFacts.date], { query: gscFacts.query, date: sql<string>`${gscFacts.date}::text`, page: wholePage(gscFacts.page) })
      .from(gscFacts).where(and(where, ne(gscFacts.page, ""))).groupBy(gscFacts.query, gscFacts.date, wholePage(gscFacts.page)).orderBy(gscFacts.query, gscFacts.date, sql`sum(${gscFacts.impressions}) desc`),
  ]);
  const ids = new Map(kws.map((k) => [k.keyword, k.id])), page = new Map(pages.map((p) => [`${p.query}|${p.date}`, p.page]));
  const day = new Map<string, { query: string; date: string; clicks: number; impressions: number; ps: number; dev: Record<string, number> }>();
  for (const r of rows) {
    if (!r.impressions) continue;
    const key = `${r.query}|${r.date}`, d = day.get(key) ?? { query: r.query, date: r.date, clicks: 0, impressions: 0, ps: 0, dev: {} };
    d.clicks += r.clicks; d.impressions += r.impressions; d.ps += r.ps; d.dev[r.device.toUpperCase()] = ONE(r.ps / r.impressions); day.set(key, d);
  }
  for (const [key, d] of [...day].sort((a, b) => (a[1].date < b[1].date ? -1 : 1)))
    push(ids.get(d.query)!, { date: d.date, position: ONE(d.ps / d.impressions), clicks: d.clicks, impressions: d.impressions, page: page.get(key) ?? null, mobile: d.dev.MOBILE ?? null, desktop: d.dev.DESKTOP ?? null });
  return out;
}
/** The first day of a window that ends on the basis' newest day. */
export const windowStart = (b: RankBasis, days: number) => shiftDay(b.end, -(days - 1));
