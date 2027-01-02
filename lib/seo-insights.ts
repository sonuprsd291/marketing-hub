import "server-only";
import { trackedNow } from "./tracked-keywords";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { db, rankKeywords, serpResults, keywordVolumes, indexStatus, seoServices, type Client } from "./db";
import { redirectTargets } from "./crawl-math";
import { gscQuery } from "./integrations/google";
import { foldSections, hiddenShare, pageThrough } from "./gsc-sync-math";
import { totalsFor } from "./metrics";
import { enoughData } from "./seo-number-rules";
import { siteRates } from "./ctr-benchmark";
import { ownCountries } from "./insight-view-rules";
import { searchDates } from "./search-dates";
import { memoAssets } from "./asset-memo";
import { volumesFor } from "./keyword-data";
import { normKeyword } from "./rank-math";
import { hostOf } from "./keyword-data-math";
import {
  positionDistribution, tooFew, keywordMovers, productVocab, clientBrandTerms, brandSplit, intentMix, ctrByPosition, topPages, cannibalization, trafficValue, breakdown,
  shareOfVoice, keywordGap, reportKeywordSummary, type DimRow, type PageQueryRow, type SerpKeyword, type Bid,
} from "./seo-insights-math";
import { protectMerges } from "./seo-safe";
import type { Range } from "./dates";

type Gsc = { keys: string[]; clicks: number; impressions: number; position: number };
const dim = (rows: Gsc[]): DimRow[] => rows.map((r) => ({ key: r.keys[0], clicks: r.clicks, impressions: r.impressions, position: r.position }));

/** Raw Search Console rows behind every keyword report, fetched in parallel and kept for 5 minutes. */
export async function insightRows(client: Pick<Client, "gscSiteUrl">, cur: Range, prev: Range) {
  const site = client.gscSiteUrl!;
  return memoAssets(`seo-insights:${site}:${cur.start}:${cur.end}:${prev.start}:${prev.end}`, async () => {
    const q = (range: Range, dimensions: string[]) => pageThrough((startRow, rowLimit) => gscQuery(site, { startDate: range.start, endDate: range.end, dimensions, rowLimit, startRow }), 200000);
    const page = async (rows: ReturnType<typeof q>, at: number) => foldSections(await rows, at);
    const [queries, prevQueries, pages, prevPages, pq, prevPq, devices, prevDevices, countries, prevCountries] = await Promise.all([
      q(cur, ["query"]), q(prev, ["query"]), page(q(cur, ["page"]), 0), page(q(prev, ["page"]), 0), page(q(cur, ["query", "page"]), 1), page(q(prev, ["query", "page"]), 1),
      q(cur, ["device"]), q(prev, ["device"]), q(cur, ["country"]), q(prev, ["country"]),
    ]);
    return {
      queries: dim(queries), prevQueries: dim(prevQueries), pages: dim(pages), prevPages: dim(prevPages),
      pageQueries: pq.map((r): PageQueryRow => ({ query: r.keys[0], page: r.keys[1], clicks: r.clicks, impressions: r.impressions, position: r.position })),
      prevPageQueries: prevPq.map((r): PageQueryRow => ({ query: r.keys[0], page: r.keys[1], clicks: r.clicks, impressions: r.impressions, position: r.position })),
      devices: dim(devices), prevDevices: dim(prevDevices), countries: dim(countries), prevCountries: dim(prevCountries),
    };
  });
}
export type InsightRows = Awaited<ReturnType<typeof insightRows>>;

/** Ad bids saved with search volumes (Keyword Planner / DataForSEO), keyed by normalised keyword. */
async function bidsFor(clientId: string): Promise<Map<string, Bid>> {
  const rows = await db.select({ keyword: keywordVolumes.keyword, lowBid: keywordVolumes.lowBid, highBid: keywordVolumes.highBid }).from(keywordVolumes).where(eq(keywordVolumes.clientId, clientId));
  return new Map(rows.map((r) => [r.keyword, { lowBid: r.lowBid, highBid: r.highBid }]));
}

/** Every keyword report for one client and period. Throws when Search Console can't be read. */
export async function seoInsights(client: Client, chosen: Range, before: Range) {
  const dates = await searchDates(client.id, chosen, before), { current: cur, previous: prev } = dates;
  const [rows, bids, tracked, checked, services] = await Promise.all([insightRows(client, cur, prev), bidsFor(client.id), db.select({ k: rankKeywords.keyword }).from(rankKeywords).where(and(eq(rankKeywords.clientId, client.id), trackedNow)),
    db.select({ url: indexStatus.url, crawl: indexStatus.crawl }).from(indexStatus).where(and(eq(indexStatus.clientId, client.id), sql`${indexStatus.crawl} is not null`)),
    db.select({ areas: seoServices.areas }).from(seoServices).where(eq(seoServices.clientId, client.id))]);
  const brand = clientBrandTerms(client);
  const site = await totalsFor(client.id, "gsc", cur).catch(() => null), listed = { clicks: rows.queries.reduce((a, r) => a + r.clicks, 0), impressions: rows.queries.reduce((a, r) => a + r.impressions, 0) };
  const hidden = site?.impressions ? { ...hiddenShare(site, [listed]), siteClicks: site.clicks } : null;
  // What the site sells: AI profile, tracked keywords and its own page addresses (for the "Product / service" intent).
  const vocab = productVocab([client.businessProfile?.offerings, client.businessProfile?.keywords, ...tracked.map((t) => t.k)], rows.pages.slice(0, 500).map((p) => p.key), brand);
  const ranking = rows.queries.filter((r) => r.impressions > 0);
  return {
    /** The days these figures cover. */
    dates,
    rows,
    /** Which of the two periods Google has data for. It can hide every search of a small site and still list its pages. `positions`: at least one search showed often enough for a position. */
    known: { searches: { now: rows.queries.length > 0, before: rows.prevQueries.length > 0 }, positions: { now: rows.queries.some((r) => enoughData(r.impressions)), before: rows.prevQueries.some((r) => enoughData(r.impressions)) }, pages: { now: rows.pages.length > 0, before: rows.prevPages.length > 0 } },
    redirects: redirectTargets(checked), // pages the Hub's page check saw redirect (Search Console may still report the old address)
    brand,
    vocab,
    totals: {
      keywords: ranking.length,
      prevKeywords: rows.prevQueries.filter((r) => r.impressions > 0).length,
      top10: ranking.filter((r) => enoughData(r.impressions) && r.position <= 10).length,
      prevTop10: rows.prevQueries.filter((r) => enoughData(r.impressions) && r.position <= 10).length,
      pages: rows.pages.filter((r) => r.clicks > 0).length,
    },
    /** Keywords in no band: they showed under 10 times. */
    few: { ...tooFew(rows.queries), prev: tooFew(rows.prevQueries).keywords },
    /** Clicks on all pages, as in Search terms and All pages. */
    pageClicks: rows.pages.reduce((a, r) => a + r.clicks, 0),
    hidden,
    distribution: positionDistribution(rows.queries, rows.prevQueries),
    movers: keywordMovers(rows.queries, rows.prevQueries),
    brandSplit: brandSplit(rows.queries, rows.prevQueries, brand),
    intent: intentMix(rows.queries, rows.prevQueries, brand, vocab),
    ctr: ctrByPosition(rows.queries, 10, siteRates(rows.pages.map((p) => ({ ...p, page: p.key })))),
    topPages: topPages(rows.pages, rows.prevPages, rows.pageQueries),
    cannibalization: await protectMerges(client.id, cannibalization(rows.pageQueries, { brand, prev: rows.prevPageQueries })),
    value: trafficValue(rows.queries, bids, normKeyword),
    devices: breakdown(rows.devices, rows.prevDevices),
    countries: breakdown(rows.countries, rows.prevCountries),
    /** The countries the client sells in, by its own areas served; none when they don't say. */
    served: ownCountries(client.businessProfile?.markets, services),
  };
}
export type SeoInsights = Awaited<ReturnType<typeof seoInsights>>;

// ─── Competitors from live Google results ───────────────
/** Latest stored results page per tracked keyword on or before `asOf`, within `maxAgeDays`. */
async function serpSnapshot(clientId: string, asOf: string, maxAgeDays: number): Promise<SerpKeyword[]> {
  const kws = await db.select({ id: rankKeywords.id, keyword: rankKeywords.keyword }).from(rankKeywords).where(and(eq(rankKeywords.clientId, clientId), trackedNow));
  if (!kws.length) return [];
  const from = new Date(new Date(`${asOf}T00:00:00Z`).getTime() - maxAgeDays * 86_400_000).toISOString().slice(0, 10);
  const rows = await db.select().from(serpResults).where(and(inArray(serpResults.keywordId, kws.map((k) => k.id)), gte(serpResults.date, from), sql`${serpResults.date} <= ${asOf}`)).orderBy(desc(serpResults.date));
  const latest = new Map<string, string>();
  for (const r of rows) if (!latest.has(r.keywordId)) latest.set(r.keywordId, r.date);
  const vol = await volumesFor(clientId, kws.map((k) => k.keyword));
  return kws.filter((k) => latest.has(k.id)).map((k) => ({
    keyword: k.keyword,
    searches: vol.get(k.keyword)?.searches ?? null, date: latest.get(k.id),
    results: rows.filter((r) => r.keywordId === k.id && r.date === latest.get(k.id)).map((r) => ({ domain: r.domain, position: r.position, url: r.url })).sort((a, b) => a.position - b.position),
  }));
}

/** Share of voice now and about a week before, plus the keyword gap. Empty until live Google checks have run. */
export async function competitorInsights(client: Pick<Client, "id" | "website">) {
  const host = hostOf(client.website);
  const now = new Date().toISOString().slice(0, 10);
  const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);
  const [latest, before] = await Promise.all([serpSnapshot(client.id, now, 14), serpSnapshot(client.id, weekAgo, 14)]);
  const sov = shareOfVoice(latest, host), prevSov = shareOfVoice(before, host, { limit: 500 });
  const prevShare = new Map(prevSov.competitors.map((c) => [c.domain, c.share]));
  const read = latest.map((k) => k.date!).sort();
  return {
    host,
    keywords: latest.length,
    /** The days the results were read on, from the oldest to the newest. */
    checked: read.length ? { start: read[0], end: read.at(-1)! } : null,
    competitors: sov.competitors.map((c) => ({ ...c, prevShare: before.length ? prevShare.get(c.domain) ?? 0 : null })),
    client: sov.client,
    prevClientShare: before.length ? prevSov.client?.share ?? 0 : null,
    gap: keywordGap(latest, host),
    snapshot: latest,
  };
}
export type CompetitorInsights = Awaited<ReturnType<typeof competitorInsights>>;

/** Keyword section for client reports: two light Search Console reads (queries now and before). */
export async function reportKeywords(client: Pick<Client, "gscSiteUrl">, cur: Range, prev: Range) {
  if (!client.gscSiteUrl) return undefined;
  const q = (r: Range) => gscQuery(client.gscSiteUrl!, { startDate: r.start, endDate: r.end, dimensions: ["query"], rowLimit: 25000 });
  const [a, b] = await Promise.all([q(cur), q(prev)]);
  return reportKeywordSummary(dim(a), dim(b));
}
