import { HISTORY_DAYS, recordSourceSync } from "../data-history";
import { dailyRankCheck } from "../rank-tracker";
import { syncStoreOrders } from "../site-connections";
import { syncOrderFacts } from "../store-orders";
import { syncSuiteLeads } from "../crm-sync";
import { syncGbp } from "../gbp";
import { syncMerchant } from "../merchant";
import { syncLinkedin } from "../linkedin";
import { and, eq, sql } from "drizzle-orm";
import { db, metricsDaily, keywordStats, pageStats, gscMonthly, campaignStats, clients, settings, type Client } from "../db";
import { foldSections, pageThrough, monthsToArchive, monthRange, hiddenShare, QUERY_CAP, PAGE_CAP } from "../gsc-sync-math";
import { daysAgo } from "../dates";
import { fillGsc } from "../gsc-store";
import { gscQuery, ga4Daily, googleAdsSearch, adsMetrics, type GscRow } from "../integrations/google";
import { getBingKey } from "../service-config";
import { bingSites, matchSite, bingTraffic } from "../integrations/bing";
import { metaDailyInsights, metaCampaignInsights } from "../integrations/meta";
import type { Source } from "../metrics";

type DailyRow = Partial<Omit<typeof metricsDaily.$inferInsert, "clientId" | "source">> & { date: string };

export async function upsertDaily(clientId: string, source: Source, rows: DailyRow[]) {
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200).map((r) => ({ clientId, source, ...r }));
    if (!chunk.length) continue;
    await db
      .insert(metricsDaily)
      .values(chunk)
      .onConflictDoUpdate({
        target: [metricsDaily.clientId, metricsDaily.source, metricsDaily.date],
        set: {
          impressions: sql`excluded.impressions`,
          clicks: sql`excluded.clicks`,
          positionSum: sql`excluded.position_sum`,
          sessions: sql`excluded.sessions`,
          users: sql`excluded.users`,
          conversions: sql`excluded.conversions`,
          spend: sql`excluded.spend`,
          leads: sql`excluded.leads`,
          revenue: sql`excluded.revenue`,
          purchases: sql`excluded.purchases`,
          purchaseRevenue: sql`excluded.purchase_revenue`,
        },
      });
  }
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
/**
 * For tables whose rows are replaced as a whole. Two syncs of one client can overlap ("Sync now" during the daily job), so the lock comes first:
 * the second sync waits, then sees the first one's rows and replaces them instead of adding its own to them.
 */
const locked = (clientId: string, work: (tx: Tx) => Promise<void>) => db.transaction(async (tx) => { await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`sync:${clientId}`}))`); await work(tx); });
async function insertChunks<T extends Record<string, unknown>>(table: Parameters<typeof db.insert>[0], rows: T[], tx: Tx) {
  for (let i = 0; i < rows.length; i += 300) {
    const chunk = rows.slice(i, i + 300);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    if (chunk.length) await tx.insert(table).values(chunk as any);
  }
}

function mergePeriods(cur: GscRow[], prev: GscRow[]) {
  const prevMap = new Map(prev.map((r) => [r.keys[0], r]));
  return cur.map((r) => ({
    key: r.keys[0],
    clicks: r.clicks,
    impressions: r.impressions,
    ctr: r.ctr * 100,
    position: r.position,
    prevClicks: prevMap.get(r.keys[0])?.clicks ?? 0,
    prevPosition: prevMap.get(r.keys[0])?.position ?? null,
  }));
}

export async function syncGsc(c: Client) {
  if (!c.gscSiteUrl) return null;
  const daily = await gscQuery(c.gscSiteUrl, {
    startDate: daysAgo(HISTORY_DAYS),
    endDate: daysAgo(1),
    dimensions: ["date"],
    rowLimit: 500,
  });
  await upsertDaily(
    c.id,
    "gsc",
    daily.map((r) => ({
      date: r.keys[0],
      clicks: r.clicks,
      impressions: r.impressions,
      positionSum: r.position * r.impressions,
    })),
  );

  // 28-day snapshot vs previous 28 days (shifted for GSC data lag). Paged past the API's 25,000-row page.
  const cur = { startDate: daysAgo(30), endDate: daysAgo(3) };
  const prev = { startDate: daysAgo(58), endDate: daysAgo(31) };
  const all = (range: typeof cur, dim: string, cap: number) => pageThrough((startRow, rowLimit) => gscQuery(c.gscSiteUrl!, { ...range, dimensions: [dim], rowLimit, startRow }), cap);
  const [qCur, qPrev, pCur, pPrev, siteCur] = await Promise.all([
    all(cur, "query", QUERY_CAP), all(prev, "query", QUERY_CAP), all(cur, "page", PAGE_CAP).then((r) => foldSections(r, 0)), all(prev, "page", PAGE_CAP).then((r) => foldSections(r, 0)),
    gscQuery(c.gscSiteUrl, { ...cur, dimensions: [], rowLimit: 1 }),
  ]);

  // Pages that lost all traffic still matter for refresh detection.
  const pageRows = mergePeriods(pCur, pPrev);
  const seen = new Set(pageRows.map((p) => p.key));
  for (const p of pPrev) {
    if (!seen.has(p.keys[0]) && p.clicks >= 20) {
      pageRows.push({ key: p.keys[0], clicks: 0, impressions: 0, ctr: 0, position: 0, prevClicks: p.clicks, prevPosition: p.position });
    }
  }

  // Replace the snapshot in one transaction, so a failed insert never leaves the client with no keywords.
  await locked(c.id, async (tx) => {
    await tx.delete(keywordStats).where(eq(keywordStats.clientId, c.id));
    await tx.delete(pageStats).where(eq(pageStats.clientId, c.id));
    await insertChunks(keywordStats, mergePeriods(qCur, qPrev).map(({ key, ...r }) => ({ clientId: c.id, query: key, ...r })), tx);
    await insertChunks(pageStats, pageRows.map((r) => ({ clientId: c.id, page: r.key, clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position, prevClicks: r.prevClicks })), tx);
  });

  // How much of the site's search traffic the query list can't show (privacy-hidden searches).
  const site = siteCur[0] ?? { clicks: 0, impressions: 0 };
  const hidden = { ...hiddenShare(site, qCur), queries: qCur.length, capped: qCur.length >= QUERY_CAP, at: new Date().toISOString() };
  const key = gscCoverageKey(c.id), value = JSON.stringify(hidden);
  await db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } });

  const archived = await archiveGscMonths(c).catch(() => 0);
  // Newest days of the full store (query × page × country × device), and days that are stored twice; the 15-minute job fills the rest of the 16 months.
  const filled = await fillGsc(c, 5, 60000, true).catch(() => 0);
  return `${daily.length} days, ${qCur.length} keywords, ${pCur.length} pages, ${hidden.clicks}% of clicks from hidden searches${archived ? `, ${archived} month${archived === 1 ? "" : "s"} archived` : ""}${filled ? `, ${filled} day${filled === 1 ? "" : "s"} of full data loaded` : ""}`;
}

export const gscCoverageKey = (clientId: string) => `gsc_coverage:${clientId}`;

/** Saves finished months (queries, pages, totals) before Search Console's 16-month window drops them. A few months per run. */
export async function archiveGscMonths(c: Client) {
  if (!c.gscSiteUrl) return 0;
  const done = await db.selectDistinct({ month: gscMonthly.month }).from(gscMonthly).where(and(eq(gscMonthly.clientId, c.id), eq(gscMonthly.kind, "total")));
  const months = monthsToArchive(daysAgo(0), new Set(done.map((d) => d.month)));
  for (const month of months) {
    const r = monthRange(month);
    const range = { startDate: r.start, endDate: r.end };
    const all = (dim: string, cap: number) => pageThrough((startRow, rowLimit) => gscQuery(c.gscSiteUrl!, { ...range, dimensions: [dim], rowLimit, startRow }), cap);
    const [queries, pages, total] = await Promise.all([all("query", QUERY_CAP), all("page", PAGE_CAP).then((r) => foldSections(r, 0)), gscQuery(c.gscSiteUrl, { ...range, dimensions: [], rowLimit: 1 })]);
    const row = (kind: string) => (x: { keys: string[]; clicks: number; impressions: number; position: number }) => ({ clientId: c.id, month, kind, key: x.keys[0] ?? "", clicks: x.clicks, impressions: x.impressions, position: x.position });
    await db.transaction(async (tx) => {
      await tx.delete(gscMonthly).where(and(eq(gscMonthly.clientId, c.id), eq(gscMonthly.month, month)));
      await insertChunks(gscMonthly, [...queries.map(row("query")), ...pages.map(row("page"))], tx);
      // The total row marks the month as archived, so it goes in last.
      const t = total[0] ?? { keys: [], clicks: 0, impressions: 0, position: 0 };
      await insertChunks(gscMonthly, [row("total")({ ...t, keys: ["site"] })], tx);
    });
  }
  return months.length;
}

/** Bing Webmaster: clicks and impressions per day. The client's site is matched to a verified Bing site by website host. */
export async function syncBing(c: Client) {
  const key = await getBingKey();
  if (!key || !c.website) return null;
  const site = matchSite(await bingSites(key), c.website);
  if (!site) return null;
  const since = daysAgo(HISTORY_DAYS);
  const rows = (await bingTraffic(key, site.url)).filter((r) => r.date >= since && r.date <= daysAgo(0));
  await upsertDaily(c.id, "bing", rows.map((r) => ({ date: r.date, clicks: r.clicks, impressions: r.impressions })));
  return `${rows.length} days`;
}

export async function syncGa4(c: Client) {
  if (!c.ga4PropertyId) return null;
  const rows = await ga4Daily(c.ga4PropertyId, daysAgo(HISTORY_DAYS), daysAgo(1));
  await upsertDaily(
    c.id,
    "ga4",
    rows.map((r) => ({ date: r.date, sessions: r.sessions, users: r.users, conversions: r.keyEvents, revenue: r.revenue, purchases: r.purchases, purchaseRevenue: r.purchaseRevenue })),
  );
  return `${rows.length} days`;
}

type Campaign = Omit<typeof campaignStats.$inferInsert, "id" | "clientId" | "platform" | "syncedAt">;
/** Replaces one platform's campaigns in one transaction, so a failed insert never leaves the client without campaigns. */
const replaceCampaigns = (clientId: string, platform: "meta" | "google_ads", rows: Campaign[]) => locked(clientId, async (tx) => {
  await tx.delete(campaignStats).where(and(eq(campaignStats.clientId, clientId), eq(campaignStats.platform, platform)));
  await insertChunks(campaignStats, rows.map((r) => ({ clientId, platform, ...r })), tx);
});

export async function syncMeta(c: Client) {
  if (!c.metaAdAccountId) return null;
  const daily = await metaDailyInsights(c.metaAdAccountId, daysAgo(HISTORY_DAYS), daysAgo(1));
  await upsertDaily(
    c.id,
    "meta",
    daily.map((r) => ({
      date: r.date,
      spend: r.spend,
      impressions: r.impressions,
      clicks: r.clicks,
      leads: r.leads,
      conversions: r.purchases,
      revenue: r.revenue,
      purchases: r.purchases,
      purchaseRevenue: r.revenue,
    })),
  );
  const campaigns = await metaCampaignInsights(c.metaAdAccountId, daysAgo(7), daysAgo(1));
  await replaceCampaigns(
    c.id,
    "meta",
    campaigns.map((r) => ({
      campaignId: r.campaignId,
      name: r.name,
      status: r.status,
      spend: r.spend,
      impressions: r.impressions,
      clicks: r.clicks,
      leads: r.leads,
      revenue: r.revenue,
      purchases: r.purchases,
      purchaseRevenue: r.revenue,
    })),
  );
  return `${daily.length} days, ${campaigns.length} campaigns`;
}

/** Restrict ecommerce results to purchase conversion actions, never all key events. */
export async function googlePurchaseRows(customerId: string, start: string, end: string, level: "campaign" | "daily") {
  const rows = await googleAdsSearch(customerId,
    `SELECT ${level === "campaign" ? "campaign.id" : "segments.date"}, segments.conversion_action_category, metrics.conversions, metrics.conversions_value
     FROM ${level === "campaign" ? "campaign" : "customer"}
     WHERE segments.date BETWEEN '${start}' AND '${end}' AND segments.conversion_action_category = 'PURCHASE'`);
  const grouped = new Map<string, {purchases: number; purchaseRevenue: number}>();
  for (const row of rows) {
    const key = level === "campaign" ? String(row.campaign?.id) : row.segments!.date!;
    const old = grouped.get(key) ?? {purchases: 0, purchaseRevenue: 0};
    const m = adsMetrics(row.metrics);
    grouped.set(key, {purchases: old.purchases + m.conversions, purchaseRevenue: old.purchaseRevenue + m.revenue});
  }
  return grouped;
}
export async function googleAdsCampaigns(customerId: string, start: string, end: string) {
  const [rows, purchases] = await Promise.all([
    googleAdsSearch(customerId,
      `SELECT campaign.id, campaign.name, campaign.status, metrics.cost_micros, metrics.impressions,
              metrics.clicks, metrics.conversions, metrics.conversions_value
       FROM campaign
       WHERE segments.date BETWEEN '${start}' AND '${end}' AND campaign.status != 'REMOVED'`),
    googlePurchaseRows(customerId, start, end, "campaign"),
  ]);
  return rows.map(r => ({ campaignId: String(r.campaign?.id), name: r.campaign?.name ?? "", status: r.campaign?.status ?? null,
    ...adsMetrics(r.metrics), ...(purchases.get(String(r.campaign?.id)) ?? {purchases: 0, purchaseRevenue: 0}) }))
    .filter(r => r.impressions > 0 || r.spend > 0);
}

export async function syncGoogleAds(c: Client) {
  if (!c.googleAdsCustomerId) return null;
  const rows = await googleAdsSearch(
    c.googleAdsCustomerId,
    `SELECT segments.date, metrics.cost_micros, metrics.impressions, metrics.clicks,
            metrics.conversions, metrics.conversions_value
     FROM customer
     WHERE segments.date BETWEEN '${daysAgo(HISTORY_DAYS)}' AND '${daysAgo(1)}'`,
  );
  const purchases = await googlePurchaseRows(c.googleAdsCustomerId, daysAgo(HISTORY_DAYS), daysAgo(1), "daily");
  await upsertDaily(
    c.id,
    "google_ads",
    rows.map((r) => {
      const m = adsMetrics(r.metrics);
      // Google Ads "conversions" are the lead/sale actions advertisers optimise for.
      return { date: r.segments!.date!, spend: m.spend, impressions: m.impressions, clicks: m.clicks, leads: m.conversions, conversions: m.conversions, revenue: m.revenue, ...(purchases.get(r.segments!.date!) ?? {purchases: 0, purchaseRevenue: 0}) };
    }),
  );
  const campaigns = await googleAdsCampaigns(c.googleAdsCustomerId, daysAgo(7), daysAgo(1));
  await replaceCampaigns(
    c.id,
    "google_ads",
    campaigns.map((r) => ({
      campaignId: r.campaignId,
      name: r.name,
      status: r.status,
      spend: r.spend,
      impressions: r.impressions,
      clicks: r.clicks,
      leads: r.conversions,
      revenue: r.revenue,
      purchases: r.purchases,
      purchaseRevenue: r.purchaseRevenue,
    })),
  );
  return `${rows.length} days, ${campaigns.length} campaigns`;
}

export type ExtraSource = "business_suite" | "indiamart" | "google_business" | "merchant_center" | "linkedin" | "store_orders";
export type SyncResult = { source: Source | ExtraSource; ok: boolean; message: string };

/** Sync every connected source for a client. One failing source never blocks the others. */
export async function syncClient(c: Client): Promise<SyncResult[]> {
  const tasks: [Source | ExtraSource, (c: Client) => Promise<string | null>][] = [
    ["gsc", syncGsc],
    ["ga4", syncGa4],
    ["bing", syncBing],
    ["meta", syncMeta],
    ["google_ads", syncGoogleAds],
    ["shopify", (c) => syncStoreOrders(c, "shopify")],
    ["woocommerce", (c) => syncStoreOrders(c, "woocommerce")],
    ["store_orders", syncOrderFacts],
    ["business_suite", syncSuiteLeads],
    ["google_business", syncGbp],
    ["merchant_center", syncMerchant],
    ["linkedin", syncLinkedin],
  ];
  const results: SyncResult[] = [];
  for (const [source, fn] of tasks) {
    try {
      const msg = await fn(c);
      if (msg !== null) { await recordSourceSync(c.id,source,true).catch(()=>{}); results.push({ source, ok: true, message: msg }); }
    } catch (e) {
      await recordSourceSync(c.id,source,false).catch(()=>{});
      results.push({ source, ok: false, message: e instanceof Error ? e.message : String(e) });
    }
  }
  // Tracked keyword positions come from the same Search Console data; a failure here never blocks the sync.
  if (results.some((r) => r.source === "gsc" && r.ok)) await dailyRankCheck(c).catch(() => null);
  await db.update(clients).set({ lastSyncedAt: new Date() }).where(eq(clients.id, c.id));
  return results;
}
