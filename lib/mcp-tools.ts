import "server-only";
import { ideaOnly, impactFacts, lightIdea, staleIdeas } from "./idea-queue";
import { ARCHIVE_DAYS, IDLE_DAYS, TOP_IDEAS, channelOf, rankIdeas, topPerClient } from "./idea-queue-rules";
import { adviceOf, changeProblems, ideaProblems } from "./advice";
import { NO_RULES } from "./advice-rules";
import { and, desc, eq, gte, inArray, lte, ne, sql, asc } from "drizzle-orm";
import { checkLine } from "./alert-recheck-rules";
import { db, indexStatus, sitemapFiles, clients, siteConnections, metricsDaily, keywordStats, pageStats, campaignStats, alerts, seoChanges, adChanges, socialPosts, contentIdeas, rankKeywords, socialMedia, gbpChanges, gbpItems, type Client, type ClientIntegration } from "./db";
import { adsLinked, offers, offersAds, servicesLabel, servicesOf } from "./client-services";
import { isEcommerce } from "./client-reporting";
import { SOURCE_LABEL, type Source } from "./metrics";
import { NOT_READ, NO_BEFORE, changeIn, changePct, clickShare, dataNote, daysNote, hide, periodNote, periods, readGap, unknown, withFailure } from "./mcp-number-rules";
import { linkDays } from "./read-days-rules";
import { blank, known, type Known } from "./report-data-rules";
import { hideName } from "./mcp-local-rules";
import { cleanReview } from "./review-insight-rules";
import { countryCode, deviceCode } from "./gsc-store-math";
import { volumesFor, livePositions } from "./keyword-data";
import { MIN_IMPRESSIONS, NOT_SHOWING, TOO_LITTLE, enoughData, noChance } from "./seo-number-rules";
import { seoInsights, competitorInsights } from "./seo-insights";
import { mainPages, withPages } from "./insight-view-rules";
import { redirectOf } from "./crawl-math";
import { volumeState, volumeCell } from "./keyword-data-math";
import { REASONS, summarize, sitemapProblems, type Reason } from "./index-coverage-math";
import { scorePosts, formatStats, bestSlots, hookOf } from "./social-insights-math";

/*
 * Read-only data for the Claude connector. Every function returns small plain objects (no secrets, tokens,
 * passwords or connection credentials) shaped for an assistant to read.
 */

export class ToolError extends Error {}

type SiteLink = { provider: string; syncOrders: boolean; woocommerce: boolean };
const SAFE_CLIENT = (c: Client, sites: SiteLink[] = []) => ({
  id: c.id, name: c.name, /** The client this business belongs to; equals name when the business is its own client. */ client: c.clientGroup ?? c.name, website: c.website, industry: c.industry, services: servicesOf(c), currency: c.currency || "INR",
  connected: {
    searchConsole: !!c.gscSiteUrl, analytics: !!c.ga4PropertyId, metaAds: !!c.metaAdAccountId, googleAds: !!c.googleAdsCustomerId, facebook: !!c.facebookPageId, instagram: !!c.instagramAccountId,
    /** Website the Hub can edit: "wordpress" | "shopify" | null */
    website: sites.find((s) => s.provider === "wordpress")?.provider ?? sites.find((s) => s.provider === "shopify")?.provider ?? null,
    /** Store whose orders sync into results: "shopify" | "woocommerce" | null */
    store: sites.find((s) => s.provider === "shopify" && s.syncOrders) ? "shopify" : sites.find((s) => s.provider === "wordpress" && s.woocommerce && s.syncOrders) ? "woocommerce" : null,
  },
  lastSyncedAt: c.lastSyncedAt,
});

/** Connected websites/stores per client (provider and flags only — never URLs' credentials). */
async function siteLinks(clientIds: string[]): Promise<Map<string, SiteLink[]>> {
  const out = new Map<string, SiteLink[]>();
  if (!clientIds.length) return out;
  const rows = await db.select({ clientId: siteConnections.clientId, provider: siteConnections.provider, syncOrders: siteConnections.syncOrders, data: siteConnections.data }).from(siteConnections).where(inArray(siteConnections.clientId, clientIds));
  for (const r of rows) {
    const list = out.get(r.clientId) ?? [];
    list.push({ provider: r.provider, syncOrders: r.syncOrders, woocommerce: !!(r.data as { woocommerce?: boolean } | null)?.woocommerce });
    out.set(r.clientId, list);
  }
  return out;
}

/** Finds a client by id or (part of) its name. */
export async function resolveClient(ref: string): Promise<Client> {
  const all = await db.select().from(clients).where(eq(clients.active, true));
  const r = ref.trim().toLowerCase();
  const exact = all.find((c) => c.id === ref || c.name.toLowerCase() === r);
  if (exact) return exact;
  const hits = all.filter((c) => c.name.toLowerCase().includes(r));
  if (hits.length === 1) return hits[0];
  throw new ToolError(hits.length ? `“${ref}” matches several clients: ${hits.map((c) => c.name).join(", ")}. Use the full name or id.` : `No active client matches “${ref}”. Use list_clients to see names.`);
}

export async function listClients() {
  const all = await db.select().from(clients).where(eq(clients.active, true)).orderBy(asc(clients.name));
  const sites = await siteLinks(all.map((c) => c.id));
  return all.map((c) => SAFE_CLIENT(c, sites.get(c.id)));
}

export async function clientProfile(c: Client) {
  const [{ sourceEntries }, { scanLog }, { scanText }] = await Promise.all([import("./source-state"), import("./scan-log"), import("./scan-rules")]);
  const [sources, scan] = await Promise.all([sourceEntries([c.id]), scanLog(c.id)]);
  return { ...SAFE_CLIENT(c, (await siteLinks([c.id])).get(c.id)), businessType: c.businessType, brandVoice: c.brandVoice, goals: c.goals, profile: c.businessProfile ?? {}, monthlyBudget: (c.thresholds as { monthlyBudget?: number } | null)?.monthlyBudget ?? null,
    dataSources: sources.map((s) => ({ source: s.label, status: s.state.text, needsAttention: s.state.alert || s.state.kind === "error" })), websiteScan: scanText(scan, new Date()).text };
}

const day = (d: Date) => d.toISOString().slice(0, 10);
/** Date range: explicit start/end (YYYY-MM-DD), or the last `days` days ending yesterday. */
export function range(a: { days?: number; start?: string; end?: string }) {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (a.start && a.end) {
    if (!iso.test(a.start) || !iso.test(a.end) || a.start > a.end) throw new ToolError("start and end must be YYYY-MM-DD with start ≤ end.");
    const len = Math.round((Date.parse(a.end) - Date.parse(a.start)) / 86400000) + 1;
    if (len > 731) throw new ToolError("Range is limited to 2 years.");
    return { start: a.start, end: a.end, prevStart: day(new Date(Date.parse(a.start) - len * 86400000)), prevEnd: day(new Date(Date.parse(a.start) - 86400000)), days: len };
  }
  const days = Math.min(Math.max(Math.round(a.days ?? 30), 1), 365);
  const end = new Date(Date.now() - 86400000), start = new Date(end.getTime() - (days - 1) * 86400000);
  return { start: day(start), end: day(end), prevStart: day(new Date(start.getTime() - days * 86400000)), prevEnd: day(new Date(start.getTime() - 86400000)), days };
}

async function totals(clientId: string, start: string, end: string) {
  const rows = await db.select({
    source: metricsDaily.source, impressions: sql<number>`coalesce(sum(${metricsDaily.impressions}),0)::float`, clicks: sql<number>`coalesce(sum(${metricsDaily.clicks}),0)::float`,
    positionSum: sql<number>`coalesce(sum(${metricsDaily.positionSum}),0)::float`, sessions: sql<number>`coalesce(sum(${metricsDaily.sessions}),0)::float`, users: sql<number>`coalesce(sum(${metricsDaily.users}),0)::float`,
    conversions: sql<number>`coalesce(sum(${metricsDaily.conversions}),0)::float`, spend: sql<number>`coalesce(sum(${metricsDaily.spend}),0)::float`, leads: sql<number>`coalesce(sum(${metricsDaily.leads}),0)::float`,
    revenue: sql<number>`coalesce(sum(${metricsDaily.revenue}),0)::float`, purchases: sql<number>`coalesce(sum(${metricsDaily.purchases}),0)::float`, purchaseRevenue: sql<number>`coalesce(sum(${metricsDaily.purchaseRevenue}),0)::float`, daysWithData: sql<number>`count(distinct ${metricsDaily.date})::int`,
  }).from(metricsDaily).where(and(eq(metricsDaily.clientId, clientId), gte(metricsDaily.date, start), lte(metricsDaily.date, end))).groupBy(metricsDaily.source);
  return Object.fromEntries(rows.map((r) => [r.source, r]));
}
const r2 = (n: number) => Math.round(n * 100) / 100;
/** Return on ad spend. A client whose sales the platform doesn't count has none: 0 would read as ads that sold nothing. */
const roasOf = (t: { spend: number; purchaseRevenue: number }, shop: boolean) => (t.spend && (shop || t.purchaseRevenue) ? r2(t.purchaseRevenue / t.spend) : null);

type SourceTotals = Awaited<ReturnType<typeof totals>>[string];
const adAccount = (c: Client, platform: string) => (platform === "meta" ? c.metaAdAccountId : c.googleAdsCustomerId);
const isAds = (src: string) => src === "meta" || src === "google_ads", isStore = (src: string) => src === "shopify" || src === "woocommerce";
/** Did it send anything? A store is read day by day, so a day without orders is a real 0. The others send no row for a day without activity, so nothing but zeros is no data. */
const sent = (src: string, t: SourceTotals | undefined) => !!t && (isStore(src) || !blank({ ...t, source: null, daysWithData: null }));
/** The figures a source has. Bing has no spend and a store no clicks: those are left out, never 0. Under 10 impressions a click rate or position is chance. */
function shape(src: string, t: SourceTotals, shop = false): Record<string, number | null> {
  const ctrPct = t.impressions ? r2((t.clicks / t.impressions) * 100) : null, fair = enoughData(t.impressions);
  if (src === "gsc") return { clicks: t.clicks, impressions: t.impressions, ctrPct: fair ? ctrPct : null, avgPosition: fair ? r2(t.positionSum / t.impressions) : null };
  if (src === "ga4") return { sessions: t.sessions, users: t.users, conversions: t.conversions, revenue: r2(t.revenue) };
  if (src === "bing") return { clicks: t.clicks, impressions: t.impressions, ctrPct: fair ? ctrPct : null };
  if (isStore(src)) return { purchases: t.purchases, purchaseRevenue: r2(t.purchaseRevenue) };
  return { spend: r2(t.spend), impressions: t.impressions, clicks: t.clicks, ctrPct, cpc: t.clicks ? r2(t.spend / t.clicks) : null, leads: t.leads, costPerLead: !shop && t.leads ? r2(t.spend / t.leads) : null, purchases: t.purchases, ...(shop ? { costPerPurchase: t.spend && t.purchases ? r2(t.spend / t.purchases) : null } : {}), purchaseRevenue: r2(t.purchaseRevenue), roas: roasOf(t, shop) };
}

/**
 * Ads have no row for a day they did not run. Only an account that was read for every day of the range can tell "no ads ran", a real 0 (`idle`), from days
 * nobody read (`note` says which ones).
 */
async function adReads(c: Client, r: { start: string; end: string }) {
  const { daysRead } = await import("./data-history"), read = await daysRead(c.id, ["meta", "google_ads"]);
  const gap = (platform: string) => { const d = adAccount(c, platform) ? read.get(platform as "meta" | "google_ads") : undefined; return d && readGap(`${SOURCE_LABEL[platform as Source]} figures are`, r, d); };
  return { note: (platform: string) => gap(platform)?.note, idle: (platform: string) => { const g = gap(platform); return !!g && !g.note; } };
}
const AD_PLATFORMS = ["meta", "google_ads"];

/** Channels outside the client's plan come back with a plain note instead of empty numbers that look like a fault. */
function planNote(c: Client, need: "paid" | "social") {
  const has = need === "social" ? offers(c, "social") : offersAds(c);
  return has ? null : `${need === "paid" ? "Paid ads are" : "Social media is"} not part of ${c.name}'s plan (services: ${servicesLabel(servicesOf(c))}), so there is nothing to show here.`;
}

/** KPIs per data source for the range, with the previous period of equal length for comparison. */
export async function performance(c: Client, a: { days?: number; start?: string; end?: string }) {
  const r = range(a), shop = isEcommerce(c), label = (s: string) => SOURCE_LABEL[s as Source];
  const [now, prev, ads, adsBoth] = await Promise.all([totals(c.id, r.start, r.end), totals(c.id, r.prevStart, r.prevEnd), adReads(c, r), adReads(c, { start: r.prevStart, end: r.end })]);
  // Google and Bing are days behind: they are compared with as many days before as they have sent, like on every screen.
  const { searchDates } = await import("./search-dates"), { fairNote } = await import("./screen-number-rules"), notes: Record<string, string | null> = {};
  for (const [s, name] of [["gsc", "Google"], ["bing", "Bing"]] as const) {
    if (!now[s]) continue;
    const d = await searchDates(c.id, { start: r.start, end: r.end }, { start: r.prevStart, end: r.prevEnd }, s);
    notes[s] = fairNote(d, name);
    if (d.until && prev[s]) { const same = (await totals(c.id, d.previous.start, d.previous.end))[s]; if (same) prev[s] = same; else delete prev[s]; }
  }
  const wanted = [{ id: "gsc", on: c.gscSiteUrl, plan: offers(c, "seo") }, { id: "ga4", on: c.ga4PropertyId, plan: offers(c, "seo") || offersAds(c) }, { id: "meta", on: c.metaAdAccountId, plan: offers(c, "meta_ads") }, { id: "google_ads", on: c.googleAdsCustomerId, plan: offers(c, "google_ads") }].filter((s) => s.plan);
  const store = await (await import("./store-orders")).storeOf(c.id);
  const connected = [...wanted.filter((s) => s.on).map((s) => s.id), ...(store ? [store.source] : [])], notConnected = wanted.filter((s) => !s.on).map((s) => label(s.id));
  // A connected source that sent nothing is listed too, with the reason: left out, it would read as one that stopped.
  const sources = Object.fromEntries([...new Set([...Object.keys(now), ...Object.keys(prev), ...connected])].map((s) => {
    const has = { now: sent(s, now[s]), before: sent(s, prev[s]) }, before = has.before ? shape(s, prev[s], shop) : null;
    if (!has.now) return [s, { ...(before ? { previous: before } : {}), changePct: null, daysWithData: 0, ...dataNote(...(ads.idle(s) ? [`No ads ran in this period${before ? ", so nothing is compared" : ""}.`] : [periodNote(has, { lastSyncAt: c.lastSyncedAt, lastError: null }), isAds(s) && ads.note(s)])) }];
    const cur = shape(s, now[s], shop), few = now[s].impressions > 0 && !enoughData(now[s].impressions) && !isAds(s);
    const change = before ? Object.fromEntries(Object.entries(cur).map(([k, v]) => { const b = before[k]; return [k, typeof v === "number" && typeof b === "number" ? changePct(v, b) : null]; })) : null;
    // A site or a store without a row for the day has not been read. For ads the day of the last read tells.
    return [s, { ...cur, changePct: change, daysWithData: now[s].daysWithData, ...dataNote(periodNote(has), before && notes[s], isAds(s) ? (before ? adsBoth : ads).note(s) : before && daysNote(now[s].daysWithData, prev[s].daysWithData), few && `${TOO_LITTLE} for a click rate or position.`) }];
  }));
  const ran = AD_PLATFORMS.filter((s) => sent(s, now[s])), silent = connected.filter((s) => isAds(s) && !ran.includes(s)), unsure = silent.filter((s) => !ads.idle(s)), paid = ran.map((s) => now[s]);
  const spend = paid.reduce((n, x) => n + x.spend, 0), leads = paid.reduce((n, x) => n + x.leads, 0), bought = paid.reduce((n, x) => n + x.purchases, 0), sold = paid.reduce((n, x) => n + x.purchaseRevenue, 0);
  // A shop is judged on sales: its spend divided by a stray lead is a meaningless figure.
  const total = shop ? { spend: r2(spend), purchases: bought, costPerPurchase: bought ? r2(spend / bought) : null, purchaseRevenue: r2(sold), roas: spend ? r2(sold / spend) : null, ...(spend > 0 && bought > 0 && sold > 0 && sold < spend ? { warning: "The ads cost more than they sold in this period, by the ad platforms' own count." } : {}) } : { spend: r2(spend), leads, costPerLead: leads ? r2(spend / leads) : null };
  const paidTotal = ran.length ? { ...total, ...dataNote(unsure.length > 0 && `${ran.map(label).join(", ")} only: ${unsure.map(label).join(", ")} sent no data in this period.`, ...ran.map(ads.note)) }
    : !offersAds(c) ? null : silent.length && !unsure.length ? { ...total, ...dataNote("No ads ran in this period.") }
    : { ...unknown(total), ...dataNote(silent.length ? "No ad data in this period: unknown, not 0." : "No ad account is connected: unknown, not 0.") };
  const plan = { services: servicesLabel(servicesOf(c)), ...(offersAds(c) ? {} : { paidAds: `Not part of this client's plan${paidTotal ? "" : ", so there is no paidTotal"}.` }) };
  return { client: c.name, currency: c.currency || "INR", plan, period: { start: r.start, end: r.end, comparedWith: { start: r.prevStart, end: r.prevEnd } },
    paidTotal, sources, ...(notConnected.length ? { notConnected } : {}), note: "gsc = Google Search Console, ga4 = Google Analytics, meta / google_ads = ad platforms, shopify / woocommerce = the store's own orders. Search Console and Bing are two to three days behind: then dataNote says which days are compared." };
}

/** Search Console queries and pages (last 28 days, with the previous 28) plus easy wins. */
/** Search performance for any range, country and device, from the full store; falls back to the 28-day snapshot while it loads. */
export async function seo(c: Client, a: StoreArgs & { limit?: number; offset?: number } = {}) {
  const limit = Math.min(Math.max(a.limit ?? 25, 1), 1000), offset = Math.max(0, a.offset ?? 0);
  const { storeStatus, exploreGsc } = await import("./gsc-store");
  // An empty list would read as "no searches".
  if (!c.gscSiteUrl) throw new ToolError(`${c.name} has no Search Console property connected.`);
  const st = await storeStatus(c.id);
  // Easy wins never include a search this client excluded or its profile rules out; each one carries the rules that concern it.
  const advice = await adviceOf(c.id), fits = (x: { query: string }) => !advice.keyword(x.query);
  const ruled = <T extends { query: string }>(x: T) => { const rules = advice.remind(x.query), approvedPage = advice.pageFor(x.query); return { ...x, ...(approvedPage ? { approvedPage } : {}), ...(rules.length ? { clientRules: rules } : {}) }; };
  const clientRules = advice.known.profile || advice.known.keywords ? "nearPageOne and lowCtr leave out searches this client excluded or its profile rules out." : NO_RULES;
  if (st?.days) {
    const r = await storeRange(c, a), f = storeFilters(a);
    const base = { start: r.start, end: r.end, ...f, compare: true };
    const [qs, ps] = await Promise.all([
      exploreGsc(c, { ...base, groupBy: ["query"], sort: "impressions", limit: 5000 }),
      exploreGsc(c, { ...base, groupBy: ["page"], sort: "clicks", limit, offset }),
    ]);
    // With too few days stored before, a search without earlier clicks is not a gaining one.
    const compared = !qs.notCompared;
    const q = qs.rows.map((x) => ({ query: x.query!, clicks: x.clicks, prevClicks: compared ? x.previous?.clicks ?? 0 : null, impressions: x.impressions, ctrPct: x.ctr, position: x.position ?? 0, prevPosition: compared && enoughData(x.previous?.impressions) ? x.previous?.position ?? null : null }));
    const byClicks = [...q].sort((x, y) => y.clicks - x.clicks || y.impressions - x.impressions);
    return {
      client: c.name, window: `Search Console ${r.start} to ${r.end} vs the ${r.days} days before${f.country ? `, country ${f.country.toUpperCase()}` : ""}${f.device ? `, ${f.device.toLowerCase()}` : ""}`, ...(compared ? {} : { notCompared: qs.notCompared }),
      totals: { searches: qs.total, pages: ps.total, pageClicks: ps.sums.clicks, siteClicks: qs.hidden?.total.clicks ?? null }, hiddenByGoogle: qs.hidden ? { clicksPct: clickShare(qs.hidden.clicks, qs.hidden.total.clicks), impressionsPct: qs.hidden.impressions, meaning: "Share of the site's clicks and impressions whose searches Google hides, so topQueries never adds up to siteClicks." } : null, pageTotals: ps.note, coverage: qs.coverage, storeNote: storeNote(r.store),
      clientRules,
      topQueries: noChance(byClicks.slice(offset, offset + limit)), nextOffset: offset + limit < byClicks.length ? offset + limit : null,
      nearPageOne: q.filter((x) => x.position >= 8 && x.position <= 20 && x.impressions >= 30 && fits(x)).sort((x, y) => y.impressions - x.impressions).slice(0, Math.max(15, limit)).map(ruled),
      lowCtr: q.filter((x) => x.position <= 10 && x.impressions >= 100 && x.ctrPct < 2 && fits(x)).sort((x, y) => y.impressions - x.impressions).slice(0, Math.max(10, limit)).map(ruled),
      gaining: compared ? noChance(q.filter((x) => x.clicks >= 5 && x.clicks >= 1.5 * Math.max(1, x.prevClicks!)).sort((x, y) => (y.clicks - y.prevClicks!) - (x.clicks - x.prevClicks!)).slice(0, Math.max(10, limit))) : null,
      losing: compared ? noChance(q.filter((x) => x.prevClicks! >= 10 && x.clicks <= 0.6 * x.prevClicks!).sort((x, y) => (y.prevClicks! - y.clicks) - (x.prevClicks! - x.clicks)).slice(0, Math.max(10, limit))) : null,
      topPages: noChance(ps.rows.map((x) => ({ page: x.page, clicks: x.clicks, prevClicks: compared ? x.previous?.clicks ?? 0 : null, impressions: x.impressions, ctrPct: x.ctr, position: x.position }))),
      note: "For every search with its page use seo_search_data (bulk keyword lookup, any grouping, CSV); for pages competing for a search use seo_competing_pages.",
    };
  }
  if (a.start || a.country || a.device) throw new ToolError(`Full Search Console data for ${c.name} is still loading, so custom ranges, countries and devices are not available yet. Leave them out for the 28-day snapshot, or try again in about 15 minutes.`);
  const [q, p] = await Promise.all([
    db.select().from(keywordStats).where(eq(keywordStats.clientId, c.id)).orderBy(desc(keywordStats.clicks)).limit(400),
    db.select().from(pageStats).where(eq(pageStats.clientId, c.id)).orderBy(desc(pageStats.clicks)).limit(200),
  ]);
  // The snapshot saves 0 where Google had nothing. When no row at all has an earlier figure, the 28 days before are unknown.
  const compared = q.some((x) => x.prevClicks || x.prevPosition !== null) || p.some((x) => x.prevClicks);
  const qq = (x: (typeof q)[number]) => ({ query: x.query, clicks: x.clicks, prevClicks: compared ? x.prevClicks : null, impressions: x.impressions, ctrPct: r2(x.ctr), position: r2(x.position), prevPosition: x.prevPosition != null ? r2(x.prevPosition) : null });
  return {
    client: c.name, window: "Search Console, last 28 days vs the 28 before",
    ...dataNote(!q.length && !p.length ? "No searches or pages are stored for the last 28 days: unknown, not 0. Search Console has not been read yet, or had none to give." : !compared && NO_BEFORE),
    clientRules,
    topQueries: noChance(q.slice(0, limit).map(qq)),
    nearPageOne: q.filter((x) => x.position >= 8 && x.position <= 20 && x.impressions >= 30 && fits(x)).sort((a, b) => b.impressions - a.impressions).slice(0, 15).map((x) => ruled(qq(x))),
    lowCtr: q.filter((x) => x.position <= 10 && x.impressions >= 100 && x.ctr < 2 && fits(x)).sort((a, b) => b.impressions - a.impressions).slice(0, 10).map((x) => ruled(qq(x))),
    gaining: compared ? noChance(q.filter((x) => x.clicks >= 5 && x.clicks >= 1.5 * Math.max(1, x.prevClicks)).sort((a, b) => (b.clicks - b.prevClicks) - (a.clicks - a.prevClicks)).slice(0, 10).map(qq)) : null,
    losing: compared ? noChance(q.filter((x) => x.prevClicks >= 10 && x.clicks <= 0.6 * x.prevClicks).sort((a, b) => (b.prevClicks - b.clicks) - (a.prevClicks - a.clicks)).slice(0, 10).map(qq)) : null,
    topPages: noChance(p.slice(0, limit).map((x) => ({ page: x.page, clicks: x.clicks, prevClicks: compared ? x.prevClicks : null, impressions: x.impressions, ctrPct: r2(x.ctr), position: r2(x.position) }))),
  };
}

/** Tracked keywords with latest position and change over ~30 days. */
export async function rankings(c: Client, a: { keywords?: string[]; group?: string; details?: boolean } = {}) {
  const { rankExtras, clickRates } = await import("./rank-tracker");
  const { ctrCheck, toBeat, RANK_WINDOW_DAYS } = await import("./rank-insight-math");
  const { normKeyword, targetCheck } = await import("./rank-math");
  const { serpMix, intentCheck, directoryShare } = await import("./serp-mix-rules");
  const { keywordKind } = await import("./keyword-data-math");
  const want = a.keywords?.length ? new Set(a.keywords.map(normKeyword)) : null;
  const { trackedNow } = await import("./tracked-keywords");
  // Excluded keywords are paused: they are read only when asked for by name.
  const kws = (await db.select().from(rankKeywords).where(and(eq(rankKeywords.clientId, c.id), want ? undefined : trackedNow))).filter((k) => (!want || want.has(k.keyword)) && (!a.group || (k.groupName ?? "").toLowerCase() === a.group.toLowerCase()));
  if (!kws.length) return { client: c.name, keywords: [], note: want || a.group ? "None of the tracked keywords match. Use track_keywords to add them (needs write access), or seo_search_data / seo_keyword_volumes for any keyword." : "No keywords are tracked yet (SEO → Rankings, or track_keywords)." };
  const { rankBasis, rankPoints, windowStart } = await import("./rank-points");
  const { summarise } = await import("./rank-math");
  const basis = await rankBasis(c.id), points = await rankPoints(c.id, kws, windowStart(basis, 40), basis);
  const [vol, live, extra, rates] = await Promise.all([volumesFor(c.id, kws.map((k) => k.keyword)), livePositions(kws.map((k) => k.id)), rankExtras(c, kws), clickRates(c.id)]);
  const from = windowStart(basis, RANK_WINDOW_DAYS);
  const details = a.details ?? kws.length <= 25;
  const groupNames = [...new Set(kws.map((k) => k.groupName ?? ""))];
  const directories = groupNames.map((g) => ({ group: g || null, ...directoryShare(kws.filter((k) => (k.groupName ?? "") === g).map((k) => extra.get(k.id)?.serp ?? [])) })).filter((g) => g.withDirectory);
  return { client: c.name, mainPosition: { market: basis.label, why: basis.why, window: "the last 7 days with data, the site's best page", upTo: basis.end }, directories, note: `position = the main position (see mainPosition), the same one the Hub shows; byCountry, topCountry and livePosition are other readings, never the main one. Under 10 impressions there is no position: positionNote says “Too little data”, or “Not showing” after 7 days without an impression. “No recent Search Console data” and “Search Console not connected” mean unknown, not that the site doesn't show. searchKind = buyer (ready to buy or enquire), research or mixed, from the words. intent = whether the site's page type fits what Google shows (mismatch = e.g. a blog post where Google shows suppliers; directories = 4+ directory listings on page one). directories = per group, how much of page one IndiaMART, Justdial, TradeIndia and similar take (from live checks). These tracked keywords are the client's targets; main = true marks the most important ones (listed first). Search Console is about 2 days behind. topCountry = where most impressions come from; byCountry (in details) splits it. ctr/typicalCtr/ctrStatus cover the last ${RANK_WINDOW_DAYS} days (low = clearly below what can be expected at the position, given how often the site's other pages are clicked). ownPages = every page of the site that showed (competingPages = 2+ pages each take 10%+ of impressions). targetPage = the page meant to rank; pageCheck: wrong_page = Google shows another page, split = several pages share the search. livePosition = a real Google results page (DataForSEO); competitors = who ranks on the latest live check. Details (pages, countries, competitors) are included for up to 25 keywords unless details is set.${details ? "" : " Pass details: true or fewer keywords for pages, countries and competitors."}`, keywords: kws.map((k) => {
    const h = points.get(k.id) ?? [], now = summarise(h, basis.end), before = summarise(h, windowStart(basis, 31)), v = vol.get(k.keyword), l = live.get(k.id), x = extra.get(k.id);
    // Without any day read, no impressions is unknown, not 0.
    const ctr = ctrCheck(h, from, now.current, rates, now.page), counted = ctr.impressions > 0 || (basis.connected && basis.read);
    const tc = targetCheck(k.targetUrl, now.page, x?.competing ?? false);
    const mix = serpMix(x?.serp ?? []), ic = intentCheck(mix, k.targetUrl ?? now.page);
    return { keyword: k.keyword, priority: k.main, group: k.groupName ?? null, searchKind: keywordKind(k.keyword), intent: ic.status, ...(ic.status === "mismatch" || ic.status === "directories" ? { intentNote: ic.text } : {}), directoriesOnPageOne: mix.directories, targetPage: k.targetUrl ?? null, pageCheck: tc.status, pageCheckNote: tc.status === "ok" || tc.status === "no_target" ? undefined : tc.text, position: now.current, ...(now.current === null ? { positionNote: !basis.connected ? "Search Console not connected" : !basis.read ? "No recent Search Console data" : now.state === "few" ? TOO_LITTLE : NOT_SHOWING } : {}), date: h.at(-1)?.date ?? null, page: now.page, change30d: now.current !== null && before.current !== null ? r2(before.current - now.current) : null,
      clicks28d: counted ? ctr.clicks : null, impressions28d: counted ? ctr.impressions : null, ctr: enoughData(ctr.impressions) ? ctr.ctr : null, typicalCtr: ctr.typical, ctrStatus: ctr.status, competingPages: x?.competing ?? false,
      monthlySearches: v?.searches ?? null, ...(v?.searches == null ? { volumeNote: volumeCell(volumeState(v, ctr.impressions)).hint } : {}), adCompetition: v?.competition ?? null, livePosition: l?.position ?? null, liveChecked: l?.date ?? null, liveUrl: l?.url ?? null, mapPack: l?.localPack ?? null, aiOverview: l?.aiOverview ?? null, topCountry: x?.countries[0] ? { name: x.countries[0].name, impressions: x.countries[0].impressions, position: enoughData(x.countries[0].impressions) ? x.countries[0].position : null } : null,
      ...(details ? { ownPages: noChance(x?.pages.slice(0, 8) ?? []), byCountry: noChance(x?.countries ?? []), competitors: x?.serp ?? [], nextToBeat: toBeat(x?.serp ?? []).at(-1) ?? null } : {}) };
  }).sort((a, b) => Number(b.priority) - Number(a.priority) || (a.position ?? 999) - (b.position ?? 999)) };
}

export const INDEX_SHOW = ["not_indexed", "indexed", "unchecked", "all", "redirects", "broken", "noindex", "canonical_elsewhere", "not_in_sitemap", "no_search"] as const;
export type IndexShow = (typeof INDEX_SHOW)[number];

/** Index coverage: sitemap health, Google/Bing index counts and reasons, the sitemap against Google search,
 * the Hub's own page check (redirects, broken pages, noindex, canonicals) and a filtered list of pages with every fact. */
export async function indexCoverage(c: Client, a: { show?: IndexShow; engine?: "google" | "bing"; contains?: string; limit?: number; offset?: number; format?: "json" | "csv" } = {}) {
  const { searchByPage } = await import("./index-coverage"), { searchRead } = await import("./gsc-store"), { getBingKey } = await import("./service-config");
  const { CRAWL, CRAWL_FILTERS, crawlVerdict, searchOverlap, urlKey } = await import("./crawl-math");
  const { isPageUrl, reasonInfo, stateWord, factAge } = await import("./index-coverage-math");
  const { savedProbe } = await import("./missing-page-check"), { probeText } = await import("./missing-page-rules");
  const all = (await db.select().from(indexStatus).where(eq(indexStatus.clientId, c.id)).orderBy(asc(indexStatus.url))).filter((r) => isPageUrl(r.url)), nowAt = new Date();
  const rows = all.filter((r) => r.inSitemap), watched = all.filter((r) => r.inSitemap || r.origin !== "sitemap");
  if (!watched.length) return { client: c.name, note: "No pages checked yet (SEO → Indexing → Read sitemap and check, or check_pages with write access)." };
  const label = (e: "google" | "bing", r: string) => (r ? reasonInfo(e, r as Reason).label : "");
  const reasons = (e: "google" | "bing", s: ReturnType<typeof summarize>) => s.reasons.map((r) => ({ reason: label(e, r.reason), pages: r.count, advice: reasonInfo(e, r.reason).advice }));
  const gs = summarize(rows), bs = summarize(rows.map((r) => ({ state: r.bingState, reason: r.bingReason })));
  // Not connected, not checked and 0 are three different answers.
  const none = (s: typeof gs, on: boolean) => (s.indexed + s.notIndexed ? null : { status: on ? "Not checked yet" : "Not connected", pages: s.total });
  const google = none(gs, !!c.gscSiteUrl) ?? { indexed: gs.indexed, notIndexed: gs.notIndexed, notCheckedYet: gs.unchecked + gs.errors, percentIndexed: gs.percent, reasons: reasons("google", gs) };
  const bing = none(bs, !!(await getBingKey())) ?? { openedByBing: bs.indexed, notOpened: bs.notIndexed, notCheckedYet: bs.unchecked + bs.errors, reasons: reasons("bing", bs), note: "Bing only says when it opened a page and the answer it got. It does not say whether a page is in its index." };
  const d = (x: Date | null) => x?.toISOString().slice(0, 10) ?? null;
  const search = await searchByPage(c.id), sn = (u: string) => search.get(urlKey(u));
  // No page with impressions is a real 0 only when Search Console was read in those 90 days.
  const read = search.size > 0 || (await searchRead(c.id));
  const verdict = new Map(watched.map((r) => [r.id, crawlVerdict(r.url, r.crawl)]));
  const { templateCounted } = await import("./content-text");
  const tpl = templateCounted(watched.filter((r) => r.crawl).map((r) => ({ url: r.url, words: r.crawl!.words, hash: r.crawl!.textHash })));
  const { qualityReport } = await import("./content-quality-rules");
  const qr = qualityReport(rows.filter((r) => r.crawl?.status === 200 && !r.crawl.hops?.length).map((r) => ({ url: r.url, title: r.crawl!.title, h1: r.crawl!.h1, words: r.crawl!.words, noindex: r.crawl!.noindex, canonical: r.crawl!.canonical, template: tpl.has(r.url), googleReason: r.reason })));
  const likely = new Map(qr.notIndexed.map((n) => [n.url, n.reason]));
  const guess = (u: string): { hubsGuess?: string; reasonUnknown?: string } => { const n = likely.get(u); return !n ? {} : n.code === "unknown" ? { reasonUnknown: n.text } : { hubsGuess: n.text }; };
  const inCrawl = (r: (typeof all)[number], k: string) => (CRAWL_FILTERS[k] ?? []).includes(verdict.get(r.id)!);
  const show: IndexShow = a.show ?? "not_indexed", eng = a.engine ?? "google", st = (r: (typeof all)[number]) => (eng === "bing" ? r.bingState : r.state);
  const pick: Record<IndexShow, (r: (typeof all)[number]) => boolean> = {
    not_indexed: (r) => r.inSitemap && (a.engine ? st(r) === "not_indexed" : r.state === "not_indexed" || r.bingState === "not_indexed"),
    indexed: (r) => r.inSitemap && st(r) === "indexed", unchecked: (r) => r.inSitemap && (st(r) === "unchecked" || st(r) === "error"), all: () => true,
    redirects: (r) => inCrawl(r, "redirect"), broken: (r) => inCrawl(r, "broken"), noindex: (r) => inCrawl(r, "noindex"), canonical_elsewhere: (r) => inCrawl(r, "canonical"),
    not_in_sitemap: (r) => !r.inSitemap && r.origin === "search", no_search: (r) => read && r.inSitemap && !sn(r.url)?.impressions,
  };
  const q = a.contains?.toLowerCase();
  const list = watched.filter((r) => pick[show](r) && (!q || r.url.toLowerCase().includes(q))).sort((x, y) => show === "not_in_sitemap" ? (sn(y.url)?.impressions ?? 0) - (sn(x.url)?.impressions ?? 0) : 0);
  const limit = Math.min(Math.max(a.limit ?? 100, 1), 2000), offset = Math.max(a.offset ?? 0, 0);
  const page = (r: (typeof all)[number]) => {
    const v = verdict.get(r.id), cr = r.crawl;
    return { url: r.url, inSitemap: r.inSitemap, foundFrom: r.origin === "search" ? "google_search" : r.origin === "manual" ? "added_by_hand" : "sitemap",
      google: r.state, googleReason: label("google", r.reason), googleSays: r.coverage, googleCheckedOn: d(r.checkedAt), ...(factAge(r.checkedAt, nowAt)?.old ? { googleAnswerIsOld: "Checked over 30 days ago: it may have changed." } : {}), googleLastVisit: d(r.lastCrawl), ...guess(r.url), googleCanonical: r.googleCanonical || null,
      bing: stateWord("bing", r.bingState), bingReason: label("bing", r.bingReason), bingHttp: r.bingHttp, bingCheckedOn: d(r.bingCheckedAt), bingLastVisit: d(r.bingCrawl),
      pageCheck: v ? { verdict: CRAWL[v].label, status: cr!.status, redirectsTo: cr!.hops.length ? cr!.finalUrl : null, redirectChain: cr!.hops.map((h) => `${h.status} ${h.url}`), title: cr!.title, metaDescription: cr!.description, h1: cr!.h1, h1Count: cr!.h1Count, canonical: cr!.canonical || null, robots: cr!.robots || null, words: cr!.words, ...(tpl.has(r.url) ? { wordsUnreliable: "Same count as many other pages: a shared template was counted, not this page. Re-check the page to recount." } : {}), responseMs: cr!.ms, fetched: d(r.crawledAt), error: cr!.error || null } : null,
      search90d: sn(r.url) ?? (read ? { clicks: 0, impressions: 0 } : null) };
  };
  const pages = list.slice(offset, offset + limit).map(page);
  const counts = Object.fromEntries(Object.keys(CRAWL_FILTERS).map((k) => [k, watched.filter((r) => inCrawl(r, k)).length])), fetched = watched.filter((r) => r.crawledAt).length;
  const base = {
    client: c.name, sitemapPages: rows.length, otherPagesWatched: watched.length - rows.length,
    sitemaps: await db.select().from(sitemapFiles).where(eq(sitemapFiles.clientId, c.id)).then((fs) => fs.map((f) => ({ url: f.url, kind: f.kind, pages: f.pages, googleSubmitted: f.google?.submitted ?? null, googleLastRead: f.google?.lastRead ?? null, bingSubmitted: f.bing?.submitted ?? null, bingStatus: f.bing?.status ?? null, problems: sitemapProblems({ ...f, googleOn: !!c.gscSiteUrl, bingOn: !!f.bing, childOf: fs.some((x) => x.url === f.parent) }).map((p) => p.text) }))),
    google, bing, missingPageTest: probeText(await savedProbe(c)),
    sitemapVsSearch90d: read ? searchOverlap(rows.map((r) => r.url), search) : null,
    pageCheck: !fetched ? { status: "Not checked yet", pages: watched.length } : { wordCountsFromTemplate: tpl.size, fetched, ok: watched.filter((r) => verdict.get(r.id) === "ok").length, redirects: counts.redirect, brokenOrFailing: counts.broken, noindex: counts.noindex, canonicalElsewhere: counts.canonical },
    contentQuality: !fetched ? { status: "Not checked yet" } : { crawledNotIndexedLikely: qr.reasonCounts, duplicateTitles: qr.duplicateTitles.slice(0, 20), duplicateH1s: qr.duplicateH1s.slice(0, 10).map((g) => ({ text: g.text, pages: g.urls.length })), copiedPages: qr.slugCopies.slice(0, 30), titleMismatches: qr.titleMismatches.slice(0, 30), note: "Per page, google / googleSays / googleLastVisit are what Google answered on googleCheckedOn. hubsGuess = the strongest fault the Hub found on a page Google crawled but left out: a guess, Google gives no reason. reasonUnknown = no fault found. titleMismatches = titles sharing no word with the address (often copied from another page)." },
    show, total: list.length, offset, more: offset + pages.length < list.length,
    note: "show: not_indexed | indexed | unchecked | all | redirects | broken | noindex | canonical_elsewhere | not_in_sitemap (shown in Google search, missing from the sitemap) | no_search (sitemap pages with no impressions in 90 days).",
    ...dataNote(!read && `${c.gscSiteUrl ? "No Search Console data for the last 90 days" : "Search Console is not connected"}: pages without impressions are unknown, not 0.`),
  };
  if (a.format !== "csv") return { ...base, pages };
  const { exportCsv } = await import("./channel-navigation");
  const csv = exportCsv([["URL", "In sitemap", "Found from", "Google", "Google reason", "Hub's guess (crawled, not indexed)", "Google last crawled", "Bing", "Bing reason", "Page check", "HTTP", "Redirects to", "Title", "Meta description", "H1", "Canonical", "Robots", "Words", "Response ms", "Fetched", "Impressions 90d", "Clicks 90d"],
    ...pages.map((p) => [p.url, p.inSitemap ? "yes" : "no", p.foundFrom, p.google, p.googleReason, p.hubsGuess ?? p.reasonUnknown ?? "", p.googleLastVisit ?? "", p.bing, p.bingReason, p.pageCheck?.verdict ?? "", p.pageCheck?.status ?? "", p.pageCheck?.redirectsTo ?? "", p.pageCheck?.title ?? "", p.pageCheck?.metaDescription ?? "", p.pageCheck?.h1 ?? "", p.pageCheck?.canonical ?? "", p.pageCheck?.robots ?? "", p.pageCheck?.words ?? "", p.pageCheck?.responseMs ?? "", p.pageCheck?.fetched ?? "", p.search90d?.impressions ?? "", p.search90d?.clicks ?? ""])]);
  return { ...base, csv };
}

/** Campaigns with spend and results (latest sync). */
export async function campaigns(c: Client, platform?: string) {
  const off = planNote(c, "paid"), shop = isEcommerce(c);
  if (off) return { client: c.name, inPlan: false, note: off, campaigns: [] };
  const rows = await db.select().from(campaignStats).where(and(eq(campaignStats.clientId, c.id), platform ? eq(campaignStats.platform, platform) : undefined)).orderBy(desc(campaignStats.spend)).limit(60);
  const linked = platform ? adAccount(c, platform) : adsLinked(c);
  return { client: c.name, currency: c.currency || "INR", note: "Campaign totals from the latest sync window.",
    ...dataNote(!rows.length && (linked ? "No campaigns are stored from the latest sync: none ran, or the ad account could not be read." : `${platform ? `${SOURCE_LABEL[platform as Source]} is not` : "No ad account is"} connected: unknown, not 0.`)), campaigns: rows.map((x) => ({ platform: x.platform, name: x.name, status: x.status, spend: r2(x.spend), impressions: x.impressions, clicks: x.clicks, leads: x.leads, costPerLead: !shop && x.leads ? r2(x.spend / x.leads) : null, purchases: x.purchases, purchaseRevenue: r2(x.purchaseRevenue), roas: roasOf(x, shop), syncedAt: x.syncedAt })) };
}

/** Meta campaigns, ad sets, ads or creatives for a date range, read live: full funnel with good/weak marks. */
export async function metaAds(c: Client, a: { days?: number; start?: string; end?: string; campaign?: string; level?: "campaign" | "adset" | "ad" | "creative" }) {
  const off = planNote(c, "paid");
  if (off) return { client: c.name, inPlan: false, note: off };
  if (!c.metaAdAccountId) throw new ToolError(`${c.name} has no Meta ad account connected.`);
  const r = range(a), ecommerce = c.businessType === "ecommerce", lvl = a.level ?? "ad";
  const [{ metaAdLevel }, M, X] = await Promise.all([import("./ad-level"), import("./ad-level-math"), import("./ad-metrics")]);
  const d = await metaAdLevel(c, { start: r.start, end: r.end });
  if (d.error) throw new ToolError(d.error);
  const std = await (await import("./ad-standards")).getAdStandards(c), metrics = X.metricsFor(c.currency || "INR", std.agency, std.client);
  const keep = <T extends { campaign: string }>(rows: T[]) => (a.campaign ? rows.filter((x) => x.campaign.toLowerCase().includes(a.campaign!.toLowerCase())) : rows);
  const show = (x: import("./ad-level-math").AdMetrics) => {
    const good: string[] = [], weak: string[] = [], zero: string[] = [], out: Record<string, number> = {};
    for (const m of metrics) { const v = m.value(x); if (v === null) continue; if (v === 0 && !["leads", "purchases", "qualified", "won"].includes(m.key)) { zero.push(m.key); continue; } out[m.key] = r2(v); const t = X.toneOf(m, x); if (t) (t === "good" ? good : weak).push(m.key); }
    return { ...out, good, weak, ...(zero.length ? { zero } : {}) };
  };
  const top = 25;
  const source = lvl === "campaign" ? keep(d.campaigns) : lvl === "adset" ? keep(d.adsets) : keep(d.ads);
  const verdicts = M.judgeRows(lvl === "adset" ? d.adsets : d.ads, ecommerce);
  const rows = lvl === "creative"
    ? M.byCreative(keep(d.ads)).slice(0, top).map((x) => ({ name: x.name, format: x.format, usedInAds: x.ads, ...show(x) }))
    : X.sortByMetric(source, "spend").slice(0, top).map((x) => {
      const v = lvl === "campaign" ? null : verdicts.get(x.id), ad = lvl === "ad" ? (x as import("./ad-level-math").AdLevelRow) : null;
      return { name: x.name, ...(lvl === "campaign" ? {} : { campaign: x.campaign }), ...(ad ? { adSet: x.adset, metaRanking: { quality: ad.quality, engagement: ad.engagement, conversion: ad.conversion } } : {}), status: x.status, verdict: v ? M.VERDICT_LABEL[v] : null, ...show(x) };
    });
  return {
    client: c.name, currency: c.currency || "INR", period: { start: r.start, end: r.end }, level: lvl,
    note: `Top ${top} by spend. good/weak list metrics past the fixed standard. verdict compares ads inside one campaign. zero lists the metrics that are 0; any other missing one does not apply or Meta gives none. Lead quality (crmLeads, qualified, won) comes from the client's CRM.${[d.warning, d.qualityNote].filter(Boolean).map((x) => ` ${x}`).join("")}`,
    metrics: Object.fromEntries(metrics.map((m) => [m.key, `${m.label}: ${m.help}${m.good !== undefined ? ` Standard: good ${m.lower ? "≤" : "≥"} ${r2(m.good)}, weak ${m.lower ? "≥" : "<"} ${r2(m.weak!)}${m.custom ? " (set by the team)" : m.suggested ? " (suggested)" : ""}.` : ""}`])),
    account: d.account ? show(d.account) : null, rows,
    ...dataNote(!rows.length && (a.campaign && d.campaigns.length && !keep(d.campaigns).length ? `No campaign with “${a.campaign}” in its name ran in this period.` : "Meta reports no ads running in this period, so there are no results to judge.")),
  };
}

/** Which of the client's own posts, formats, days and times beat its usual result. */
export async function socialResults(c: Client) {
  const off = planNote(c, "social");
  if (off) return { client: c.name, inPlan: false, note: off };
  const media = await db.select().from(socialMedia).where(and(eq(socialMedia.clientId, c.id), gte(socialMedia.postedAt, new Date(Date.now() - 120 * 86400000))));
  if (!media.length && !c.facebookPageId && !c.instagramAccountId) return { client: c.name, posts: null, ...dataNote("No Facebook page or Instagram account is connected: unknown, not 0.") };
  if (media.length < 4) return { client: c.name, note: "Not enough post results yet. Use Refresh post results in Social overview.", posts: media.length || null, ...dataNote(!media.length && "No post results are stored from the last 120 days: nothing was posted, or they were not read.") };
  const scored = scorePosts(media).filter((p) => p.format !== "story").sort((a, b) => b.times - a.times);
  const line = (p: (typeof scored)[number]) => ({ platform: p.platform, format: p.format, vsUsual: p.times, views: p.views, reach: p.reach, likes: p.likes, comments: p.comments, shares: p.shares, saves: p.saves, postedAt: p.postedAt.toISOString().slice(0, 10), hook: hookOf(p.caption), url: p.permalink });
  return { client: c.name, posts: media.length, window: "last 120 days", topPosts: scored.slice(0, 8).map(line), weakestPosts: scored.slice(-5).map(line), formats: formatStats(media), bestSlotsIST: bestSlots(media), ...dataNote(scored.some((p) => [p.views, p.reach, p.shares, p.saves].includes(null)) && "An empty figure is one Meta does not give for that post: unknown, not 0.") };
}

/** Ideas to review (top ones per client by likely impact, or all) and the approved ones still to do. */
export async function ideas(c: Client | null, kind?: "social" | "seo" | "paid", all = false) {
  const saved = (await db.select(lightIdea).from(contentIdeas).where(and(c ? eq(contentIdeas.clientId, c.id) : undefined, inArray(contentIdeas.status, ["new", "approved"]), ideaOnly()))).filter((r) => !kind || channelOf(r) === kind);
  const stale = await staleIdeas(saved), rows = saved.filter((r) => !stale.has(r.id));
  const facts = await impactFacts(rows), names = new Map((await db.select({ id: clients.id, name: clients.name }).from(clients)).map((x) => [x.id, x.name]));
  const ranked = [...new Set(rows.map((r) => r.clientId))].flatMap((id) => ["social", "seo", "paid"].flatMap((ch) => rankIdeas(rows.filter((r) => r.clientId === id && channelOf(r) === ch), facts(id))));
  const broken = await ideaProblems(ranked.filter((r) => channelOf(r) !== "social")), clean = ranked.filter((r) => r.status === "new" && !broken.has(r.id));
  const fresh = all ? ranked.filter((r) => r.status === "new") : (["social", "seo", "paid"] as const).flatMap((ch) => topPerClient(clean.filter((r) => channelOf(r) === ch)));
  const line = (r: (typeof ranked)[number]) => ({
    ...(broken.has(r.id) ? { breaksClientRules: broken.get(r.id)!.map((h) => h.text) } : {}), id: r.id, client: names.get(r.clientId), channel: channelOf(r), type: r.type, title: r.title, status: r.status, impact: r.impact.level, impactWhy: r.impact.why,
    score: r.data.score ?? null, format: r.data.format ?? null, hook: r.data.hook ?? null, why: r.data.why ?? null, suggestedDate: r.data.date ?? null, brief: (r.brief ?? "").slice(0, 600), ...(Array.isArray(r.data.alsoCovers) ? { alsoCovers: r.data.alsoCovers } : {}), createdAt: r.createdAt,
  });
  return {
    toReview: fresh.slice(0, 100).map(line), approved: ranked.filter((r) => r.status === "approved").slice(0, 60).map(line), totalToReview: ranked.filter((r) => r.status === "new").length,
    note: `${all ? "Every idea to review" : `The top ${TOP_IDEAS} ideas to review per client and channel`}, best first by the client's own numbers. impact "unknown" means there are no numbers yet, not that it is low. Ideas that break a client's own rules are ${all ? "marked" : "left out; ask for all to see them"}. Ideas over ${ARCHIVE_DAYS} days old, or for a page that is gone or forwards elsewhere, and approved ones nobody started in ${IDLE_DAYS} days, are archived in the Hub and can be restored there.`,
  };
}

/** Everything waiting for a person: website changes, ad-account changes, social posts. */
export async function approvals(c: Client | null) {
  const scope = <T extends { clientId: unknown }>(col: T["clientId"]) => (c ? eq(col as never, c.id) : undefined);
  const { waitingMessages } = await import("./creator-collabs");
  const [web, ads, posts, creatorMessages] = await Promise.all([
    db.select().from(seoChanges).where(and(scope(seoChanges.clientId), inArray(seoChanges.status, ["draft", "approved"]))).orderBy(desc(seoChanges.createdAt)).limit(100),
    db.select().from(adChanges).where(and(scope(adChanges.clientId), inArray(adChanges.status, ["draft", "approved", "failed"]))).orderBy(desc(adChanges.createdAt)).limit(50),
    db.select().from(socialPosts).where(and(scope(socialPosts.clientId), eq(socialPosts.status, "draft"))).orderBy(desc(socialPosts.createdAt)).limit(50),
    waitingMessages(c ? [c.id] : null),
  ]);
  const names = new Map((await db.select({ id: clients.id, name: clients.name }).from(clients)).map((x) => [x.id, x.name]));
  const broken = await changeProblems(web.filter((x) => !x.applied.rulesAccepted));
  return {
    websiteChanges: web.map((x) => ({ ...(broken.has(x.id) ? { breaksClientRules: broken.get(x.id)!.map((h) => h.text) } : {}), id: x.id, client: names.get(x.clientId), url: x.url, field: x.field, before: String(x.before ?? "").slice(0, 300), after: String(x.after ?? "").slice(0, 300), reason: x.reason, status: x.status === "approved" ? "approved, waiting to go live" : "to approve", createdAt: x.createdAt })),
    adAccountChanges: ads.map((x) => ({ id: x.id, client: names.get(x.clientId), platform: x.platform, action: x.action, title: x.title, reason: x.reason, status: x.status, error: x.error, createdAt: x.createdAt })),
    socialPosts: posts.map((x) => ({ id: x.id, client: names.get(x.clientId), platforms: x.platforms, plannedFor: x.scheduledAt, text: x.content.slice(0, 500), createdAt: x.createdAt })),
    googleProfile: await googleProfileWaiting(c),
    creatorMessages: creatorMessages.map(({ m, c: x, client }) => ({ id: m.id, client, creator: x.username, text: m.text, status: m.status, error: m.error, createdAt: m.createdAt })),
    note: "Approve these in the Hub (Inbox), or with the approve tools if this connection has write access. Google profile drafts are approved in the Hub only.",
  };
}

/** Google Business Profile edits, posts and photos waiting, for one client or for every client that has any. */
async function googleProfileWaiting(c: Client | null) {
  const { waitingFor } = await import("./mcp-local");
  const list = c ? [c] : await db.select().from(clients).where(and(eq(clients.active, true), sql`(exists (select 1 from ${gbpChanges} where ${gbpChanges.clientId} = ${clients.id} and ${gbpChanges.status} = 'draft') or exists (select 1 from ${gbpItems} where ${gbpItems.clientId} = ${clients.id} and ${gbpItems.status} = 'draft'))`));
  const all = await Promise.all(list.map(async (x) => { const w = await waitingFor(x); return [...w.edits, ...w.posts].map((d) => ({ client: x.name, ...d })); }));
  return all.flat().slice(0, 100);
}

export async function openAlerts(c: Client | null) {
  const rows = await db.select().from(alerts).where(and(c ? eq(alerts.clientId, c.id) : undefined, eq(alerts.resolved, false))).orderBy(desc(alerts.createdAt)).limit(100);
  const names = new Map((await db.select({ id: clients.id, name: clients.name }).from(clients)).map((x) => [x.id, x.name]));
  return rows.map((a) => ({ id: a.id, client: names.get(a.clientId) ?? a.clientId, type: a.type, severity: a.severity, message: a.message, reason: a.note, day: a.day, lastSeen: a.lastDay ?? a.day, lastCheck: checkLine(a, (d) => d.toISOString().slice(0, 10)), createdAt: a.createdAt }));
}

/** What was changed recently: website (SEO) and ad-account changes, including undone ones. */
export async function history(c: Client, days = 30) {
  const since = new Date(Date.now() - Math.min(Math.max(days, 1), 365) * 86400000);
  const [web, ads] = await Promise.all([
    db.select().from(seoChanges).where(and(eq(seoChanges.clientId, c.id), gte(seoChanges.createdAt, since), inArray(seoChanges.status, ["live", "verified", "rolled_back", "failed", "manual", "queued"]))).orderBy(desc(seoChanges.createdAt)).limit(100),
    db.select().from(adChanges).where(and(eq(adChanges.clientId, c.id), gte(adChanges.createdAt, since), inArray(adChanges.status, ["live", "rolled_back", "rejected", "failed"]))).orderBy(desc(adChanges.createdAt)).limit(100),
  ]);
  return {
    client: c.name, since: day(since),
    website: web.map((x) => ({ url: x.url, field: x.field, after: String(x.after ?? "").slice(0, 200), status: x.status, appliedAt: x.appliedAt, rolledBackAt: x.rolledBackAt })),
    adAccount: ads.map((x) => ({ platform: x.platform, action: x.action, title: x.title, status: x.status, appliedAt: x.appliedAt, approvedBy: x.approvedBy })),
  };
}

export async function calendar(c: Client | null, days = 30) {
  const from = new Date(Date.now() - 86400000), to = new Date(Date.now() + Math.min(Math.max(days, 1), 120) * 86400000);
  const rows = await db.select().from(socialPosts).where(and(c ? eq(socialPosts.clientId, c.id) : undefined, ne(socialPosts.status, "rejected"), gte(socialPosts.scheduledAt, from), lte(socialPosts.scheduledAt, to))).orderBy(asc(socialPosts.scheduledAt)).limit(200);
  return rows.map((p) => ({ id: p.id, when: p.scheduledAt, status: p.status, kind: p.kind, platforms: p.platforms, format: (p.results as Record<string, unknown> | null)?.format ?? null, text: p.content.slice(0, 300) }));
}

/** How posts are doing, for the app that sent them. Ids of other clients are left out. */
export async function postStatus(c: Client, ids: string[]) {
  const { outsideStatus } = await import("./post-rules"), { httpsLink } = await import("./social-publish-rules");
  const want = [...new Set(ids.map((id) => id.toLowerCase()))].filter((id) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id));
  if (!want.length) return [];
  const rows = await db.select().from(socialPosts).where(and(eq(socialPosts.clientId, c.id), inArray(socialPosts.id, want)));
  return rows.map((p) => {
    const at = (x: string) => (p.results[x] ?? {}) as { id?: string; url?: string };
    // Posts from before links were saved: a Facebook post's address is its id (Pages API, "Page Post URLs").
    const fb = at("facebook"), url = httpsLink(at("instagram").url) ?? httpsLink(fb.url) ?? (/^\d+_\d+$/.test(fb.id ?? "") ? `https://www.facebook.com/${fb.id}` : null) ?? httpsLink(at("linkedin").url);
    return { id: p.id, status: outsideStatus(p.status), url, error: p.status === "failed" ? p.error ?? "The post did not go out." : null, publishedAt: p.status === "published" ? p.publishedAt?.toISOString() ?? null : null };
  });
}

// ─── Leads & listings (Business Suite, IndiaMART, Google Business Profile, Merchant Center) ──
export async function leadResults(c: Client, a: { days?: number; start?: string; end?: string }) {
  const { crmResults, leadDays } = await import("./crm-sync");
  const { linksOf } = await import("./client-integrations");
  const { PAID_PLATFORM } = await import("./crm-attribution-math");
  const links = (await linksOf(c.id)).filter((l) => l.provider === "dbs_suite" || l.provider === "indiamart");
  if (!links.length) throw new ToolError(`${c.name} has no Business Suite or IndiaMART connected (Client setup → Leads & listings).`);
  const r = range(a), name = (l: (typeof links)[number]) => (l.provider === "indiamart" ? "IndiaMART" : "The Business Suite");
  const [x, read, ads] = await Promise.all([crmResults(c.id, r), leadDays(links), adReads(c, r)]);
  // No leads is a real 0 only for days a source was read for.
  const gaps = read.map((d) => ({ link: d.link, ...readGap(`${name(d.link)}'s leads are`, r, d) })), unread = links.filter((l) => !read.some((d) => d.link === l)), known = x.total.leads > 0 || gaps.some((g) => !g.none);
  const platform = (ch: { channel: string }) => PAID_PLATFORM[ch.channel as keyof typeof PAID_PLATFORM], split = x.channels.filter((ch) => platform(ch) === "meta").length > 1;
  const spendNote = (ch: (typeof x.channels)[number]) => {
    const p = platform(ch), why = !p ? undefined : ch.spend !== null ? ads.note(p) : split && p === "meta" ? "Meta's spend can't be split between its two kinds of leads." : !adAccount(c, p) ? "The ad account is not connected: unknown, not 0." : ads.idle(p) ? "No ads ran in this period." : "No ad data in this period: unknown, not 0.";
    return why ? { adSpendNote: why } : {};
  };
  return {
    client: c.name, currency: c.currency || "INR", range: { start: r.start, end: r.end }, sources: x.origins,
    total: known ? { ...x.total, winRate: x.total.winRate === null ? null : Math.round(x.total.winRate * 100) } : unknown(x.total),
    ...dataNote(unread.length > 0 && withFailure(known || read.length ? `${unread.map(name).join(" and ")} has not been read yet, so its leads are missing.` : NOT_READ, unread.find((l) => l.lastError)), ...gaps.map((g) => g.note && withFailure(g.note, g.link))),
    byChannel: x.channels.map((ch) => ({ channel: ch.label, leads: ch.leads, won: ch.won, lost: ch.lost, winRatePct: ch.winRate === null ? null : Math.round(ch.winRate * 100), wonValue: r2(ch.wonValue), paid: r2(ch.paid), adSpend: ch.spend === null ? null : r2(ch.spend), costPerLead: ch.costPerLead === null ? null : r2(ch.costPerLead), costPerSale: ch.costPerSale === null ? null : r2(ch.costPerSale), returnOnSpend: ch.roas === null ? null : r2(ch.roas), ...spendNote(ch) })),
    topCampaigns: x.campaigns.map((cp) => ({ campaign: cp.campaign, channel: cp.channel, leads: cp.leads, won: cp.won, wonValue: r2(cp.wonValue) })),
    note: "Won value = invoiced amount, else the deal value. Win rate needs at least 3 closed leads. Ad spend appears only where a channel maps to one ad platform; adSpendNote says why it is missing there.",
  };
}

export async function orderProfit(c: Client, a: { days?: number; start?: string; end?: string }) {
  const { orderDays, profitFor, storeOf } = await import("./store-orders");
  if (!(await storeOf(c.id))) throw new ToolError(`${c.name} has no online store with order sync on (Client setup → Website & store).`);
  const r = range(a), [x, days, ads] = await Promise.all([profitFor(c, { start: r.start, end: r.end }), orderDays(c.id), adReads(c, r)]);
  const pc = (v: number | null) => (v === null ? null : Math.round(v * 100));
  // Orders are unknown outside the days they were read for, and so is the spend of an ad account that sent nothing.
  const gap = days && readGap("Orders are", r, days), loaded = !!gap && !gap.none, ready = x.ready && loaded;
  const linked = AD_PLATFORMS.filter((p) => adAccount(c, p)), idle = !x.adsKnown && linked.length > 0 && linked.every(ads.idle), spendKnown = x.adsKnown || idle, adNotes = x.adsKnown ? linked.map(ads.note).filter(Boolean) : [];
  const row = (t: typeof x.total) => { const v = { orders: t.orders, delivered: t.delivered, returned: t.returned, cancelled: t.cancelled, onTheWay: t.pending, returnRatePct: pc(t.returnRate), deliveredSales: r2(t.sales) }; return loaded ? v : unknown(v); };
  return {
    client: c.name, currency: c.currency || "INR", range: { start: r.start, end: r.end }, ordersLoadedFrom: x.firstDay,
    total: { ...row(x.total), onTheWayValue: loaded ? r2(x.total.pendingValue) : null, adSpend: spendKnown ? r2(x.spend) : null, deliveredReturnOnSpend: x.spend && loaded ? r2(x.total.sales / x.spend) : null },
    ...dataNote(
      !gap ? "Orders are not loaded yet: unknown, not 0. They load every morning." : gap.note, loaded && gap?.note && x.adsKnown && !adNotes.length && "The ad spend of those days is counted, so profit reads too low.", ...adNotes, idle && "No ads ran in this period.",
      !spendKnown && `${adsLinked(c) ? "No ad data in this period" : "No ad account is connected"}: ad spend is unknown, not 0${ready ? ", so profitBeforeAds is given instead of profitAfterAds" : ""}.`,
    ),
    costsEntered: x.ready, profitAfterAds: ready && spendKnown ? r2(x.total.contribution - x.spend) : null, ...(ready && !spendKnown ? { profitBeforeAds: r2(x.total.contribution) } : {}), breakEvenAdCostPerOrder: x.ready && x.breakEven !== null ? r2(x.breakEven) : null,
    cod: row(x.cod), prepaid: row(x.prepaid),
    campaigns: x.campaigns.map((k) => ({ campaign: k.label, platform: k.platform, spend: k.spend === null ? null : r2(k.spend), purchasesClaimedByPlatform: k.claimed, ...row(k), profit: ready ? r2(k.profit) : null })),
    problems: x.errors,
    note: "Profit counts delivered orders only and charges returned ones for courier costs. Orders still on the way are left out while their ad spend is counted, so recent dates look worse than they end up. profitAfterAds is null until costs are filled in on the Orders & profit page. A campaign row without spend holds orders no campaign was found for, so its profit is before ad spend.",
  };
}

export async function googleBusiness(c: Client, a: { days?: number; start?: string; end?: string }) {
  const { gbpReviewFlow, gbpSummary } = await import("./gbp");
  const { getLink } = await import("./client-integrations"), { reviewsUnread } = await import("./gbp-locations-rules");
  const link = await getLink(c.id, "gbp");
  if (!link?.config.location) throw new ToolError(`${c.name} has no Google Business Profile linked (Client setup → Leads & listings).`);
  const r = range(a);
  const s = await gbpSummary(c.id, r, { start: r.prevStart, end: r.prevEnd });
  // Days with data and no calls are a real 0. Without any day the figures are unknown.
  const two = (cur: typeof s.cur, old: typeof s.cur) => { const has = { now: cur.days > 0, before: old.days > 0 }; return { has, out: periods(cur, old, has, periodNote(has, link) ?? daysNote(cur.days, old.days)) }; };
  const { has, out } = two(s.cur, s.old), unread = reviewsUnread(link), read = s.lifetime.n > 0 || !unread;
  // Reviews that came in after the last good read are missing: counted to today, they would read as reviews that stopped.
  const at = link.lastSyncAt, to = at && { from: null, to: day(at) }, gap = to && readGap("Reviews are", r, to), yesterday = day(new Date(Date.now() - 86400000)), late = !!to && to.to < yesterday, flow = late ? await gbpReviewFlow(c.id, at!) : s.flow;
  return {
    client: c.name, location: s.branches.length ? `${s.branches.length} locations (totals below, each one under locations)` : link.config.title, range: { start: r.start, end: r.end }, note: "Google publishes these figures 2–3 days late.",
    ...out,
    change: changeIn(s.cur, s.old, has, ["calls", "websiteClicks", "directions", "views"]),
    rating: read ? { average: s.lifetime.avg === null ? null : r2(s.lifetime.avg), reviews: s.lifetime.n, source: s.lifetime.fromGoogle ? "Google lifetime figures" : "average of synced reviews", syncedAtOrBelow3Stars: s.rating.low, newInRange: gap?.none ? null : s.newReviews, ...dataNote(gap?.note && withFailure(gap.note, link)) }
      : { average: null, reviews: null, ...dataNote(withFailure(`${unread}: unknown, not 0.`, link)) },
    reviewFlow: !read ? null : { ...(late ? { countedTo: to.to } : {}), last30Days: flow.last30, last90Days: flow.last90, previous90Days: flow.prev90, daysSinceLastReview: flow.daysSinceLast, usualDaysBetween: flow.typicalGap, status: flow.status, summary: flow.message, perMonth: flow.months },
    // As in local_reviews, the name and contact details stay in the Hub. Cut last: half a phone number would not be recognised.
    waitingForReply: !read ? null : s.waiting.map((w) => ({ rating: w.rating, comment: hideName(cleanReview(w.comment ?? ""), w.reviewer).slice(0, 500), date: w.createdAt.toISOString().slice(0, 10), hasDraft: !!w.draft, ...(w.branch ? { location: w.branch } : {}) })),
    ...(s.branches.length ? { locations: s.branches.map((b) => ({ location: b.label, address: b.address, ...two(b.cur, b.old).out, rating: b.rating === null ? null : r2(b.rating), reviews: b.reviews || (link.lastSyncAt && !b.error ? 0 : null), ...(b.error ? { problem: b.error } : {}) })) } : {}),
  };
}

/** What to fix on each branch's Google profile, and the searches that showed it. */
export async function localProfileCheck(c: Client) {
  const { gbpCheckReport } = await import("./gbp-check");
  const branches = await gbpCheckReport(c);
  if (!branches.length) throw new ToolError(`${c.name} has no Google Business Profile linked (Client setup → Leads & listings).`);
  return {
    client: c.name,
    locations: branches.map((b) => ({
      location: b.label, checkedOn: b.checkedAt?.toISOString().slice(0, 10) ?? null,
      toFix: b.result?.findings.filter((f) => f.severity === "fix").map((f) => ({ problem: f.title, todo: f.todo })) ?? null,
      toImprove: b.result?.findings.filter((f) => f.severity === "improve").map((f) => ({ problem: f.title, todo: f.todo })) ?? null,
      alreadyFine: b.result?.passed ?? null,
      searches: b.keywords ? { month: b.keywords.month, previousMonth: b.keywords.previousMonth, total: b.keywords.rows.length, top: b.keywords.rows.slice(0, 50).map((r) => ({ search: r.keyword, people: r.people, ...(r.under !== null ? { peopleUnder: r.under } : {}), previousMonth: r.before && (r.before.people ?? (r.before.under !== null ? `under ${r.before.under}` : null)) })) } : null,
      ...(b.factsError ? { profileNotRead: b.factsError } : {}), ...(b.keywordsError ? { searchesNotRead: b.keywordsError } : {}),
    })),
    note: "Read with the daily sync; null means not read yet. people = people who used the search and saw the profile; for rare searches Google only gives peopleUnder. Hours, services, description and links are edited in the Hub under Local → Profile, and reach Google after a person approves them.",
  };
}

/** Where each branch ranks on Google Maps around it, per tracked search, and who shows above it. */
export async function localMapRanking(c: Client, a: { location?: string; search?: string } = {}) {
  const [{ mapReport }, { spotName }] = await Promise.all([import("./map-grid"), import("./map-grid-rules")]);
  const first = await mapReport(c);
  if (!first) throw new ToolError(`${c.name} has no Google Business Profile linked (Client setup → Leads & listings).`);
  if (!first.connected) return { client: c.name, searches: [], note: "Map ranking is off: it needs DataForSEO, which isn't switched on." };
  const place = a.location ? first.places.find((p) => p.label.toLowerCase().includes(a.location!.toLowerCase())) : first.places[0];
  if (!place) throw new ToolError(`No linked location matches “${a.location}”. Linked: ${first.places.map((p) => p.label).join("; ")}.`);
  const base = place.id === first.location ? first : (await mapReport(c, { location: place.id }))!;
  if (!base.keywords.length) return { client: c.name, location: place.label, searches: [], note: "No searches are tracked for this location. Add them in Local → Map ranking." };
  const want = a.search?.trim().toLowerCase(), keywords = want ? base.keywords.filter((k) => k.includes(want)) : base.keywords;
  if (!keywords.length) throw new ToolError(`“${a.search}” isn't tracked for this location. Tracked: ${base.keywords.join(", ")}.`);
  const reports = await Promise.all(keywords.map((k) => mapReport(c, { location: place.id, keyword: k })));
  return {
    client: c.name, location: place.label, otherLocations: first.places.filter((p) => p.id !== place.id).map((p) => p.label), checkedWeekly: base.weekly,
    searches: reports.flatMap((r) => (r ? [{
      search: r.keyword, checkedOn: r.scan?.date ?? null, areaKm: r.scan?.reachKm ?? r.reachKm,
      ...(r.scan ? { spotsChecked: r.summary.n, spotsInTop3: r.summary.top3, spotsFound: r.summary.found, weakestSide: r.summary.weakest, before: r.previous && { date: r.previous.date, spotsInTop3: r.previous.top3 } } : {}),
      branch: r.you, competitors: r.rivals.map(({ name, spots, rating, reviews, category }) => ({ name, spotsInTop3: spots, rating, reviews, category })), gaps: r.gaps,
      ...(want && r.scan ? { spots: r.scan.spots.map((s) => ({ where: spotName(s.point, r.scan!.reachKm), rank: s.rank })) } : {}),
    }] : [])),
    note: "Google Maps read from 49 spots around the branch; rank null = not in the first 20 results. Gaps are differences from the leaders, not proven causes.",
  };
}

/** The two periods of a linked account. Days it was not read for would pass as a fall or as growth, so they are named and nothing is compared then. */
function linkedPeriods<T extends object, K extends keyof T & string>(what: string, s: { cur: T; old: T }, has: Known, link: ClientIntegration, r: ReturnType<typeof range>, keys: readonly K[], other?: string) {
  const read = linkDays(link), why = periodNote(has, link), gap = read && readGap(`${what} figures are`, { start: r.prevStart, end: r.end }, read).note;
  return { ...periods(s.cur, s.old, has, dataNote(why, gap ? (has.now ? withFailure(gap, link) : gap) : !why && other).dataNote), change: changeIn(s.cur, s.old, { ...has, before: has.before && !gap }, keys) };
}

export async function merchantCenter(c: Client, a: { days?: number; start?: string; end?: string }) {
  const { merchantSummary, STATUS_LABEL, issueLabel } = await import("./merchant");
  const { getLink } = await import("./client-integrations");
  const link = await getLink(c.id, "merchant");
  if (!link?.config.accountId) throw new ToolError(`${c.name} has no Merchant Center linked (Client setup → Leads & listings).`);
  const r = range(a);
  const s = await merchantSummary(link, r, { start: r.prevStart, end: r.prevEnd }), productsRead = !!link.lastSyncAt;
  return {
    client: c.name, account: link.config.name, range: { start: r.start, end: r.end },
    ...linkedPeriods("Merchant Center", s, known({ cur: s.cur, prev: s.old }), link, r, ["clicks", "impressions"]),
    products: !productsRead ? null : Object.fromEntries(Object.entries(s.statuses).map(([k, v]) => [STATUS_LABEL[k] ?? k, v])),
    problems: !productsRead ? null : s.issues.slice(0, 15).map((i) => ({ problem: issueLabel(i.code), blocksProduct: i.severity === "DISAPPROVED", products: i.products })),
    worstAffected: !productsRead ? null : s.problemProducts.slice(0, 10).map((p) => ({ offerId: p.offerId, title: p.title, status: STATUS_LABEL[p.status ?? ""] ?? p.status, clicks30d: p.clicks30, issues: p.issues.map((i) => issueLabel(i.code)) })),
  };
}

export async function linkedinPage(c: Client, a: { days?: number; start?: string; end?: string }) {
  const { linkedinSummary } = await import("./linkedin");
  const { getLink } = await import("./client-integrations");
  const link = await getLink(c.id, "linkedin");
  if (!link?.config.orgId) throw new ToolError(`${c.name} has no LinkedIn page linked (Client setup → Leads & listings).`);
  const r = range(a);
  const s = await linkedinSummary(link, r, { start: r.prevStart, end: r.prevEnd }), has = { now: s.cur.days > 0, before: s.old.days > 0 };
  return {
    client: c.name, page: link.config.name, followers: link.config.followers ? Number(link.config.followers) : null, range: { start: r.start, end: r.end },
    ...linkedPeriods("LinkedIn", s, has, link, r, ["impressions", "clicks"], daysNote(s.cur.days, s.old.days)),
    engagementRatePct: s.engagementRate === null ? null : r2(s.engagementRate * 100), previousEngagementRatePct: s.prevEngagementRate === null ? null : r2(s.prevEngagementRate * 100),
  };
}

// ─── Work done, what needs attention ──
const appLink = (href: string) => `${process.env.APP_URL || ""}${href}`;

/** Everything done for the client in the range: tasks finished, daily work logged, and what went live through the Hub. */
export async function workDone(c: Client, a: { days?: number; start?: string; end?: string }) {
  const { allWorkFor } = await import("./report-work");
  // Work logged today counts: without explicit dates the range ends today (India time), not yesterday.
  const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  const r = a.start && a.end ? range(a) : (() => { const n = Math.min(Math.max(Math.round(a.days ?? 30), 1), 365); return { start: day(new Date(Date.parse(today) - (n - 1) * 86400000)), end: today }; })();
  const w = await allWorkFor(c.id, { start: r.start, end: r.end }, { names: false });
  if (!w) return { client: c.name, range: { start: r.start, end: r.end }, total: 0, note: "Nothing recorded as done in this period (client-visible tasks, work logs, live website/ad changes, page changes logged by hand, published posts, review replies)." };
  return { client: c.name, range: { start: r.start, end: r.end }, total: w.total, summary: w.brief.map((b) => b.label), groups: w.groups.map((g) => ({ group: g.label, items: g.items })), note: "Same list the client report shows under work done, without reviewer names. Only tasks marked visible to the client are included." };
}

/** The Home "Needs you" queue: ranked items needing a person, plus the caller's own tasks due within 3 days. */
export async function needsAttention(c: Client | null, userId: string) {
  const { todayFor } = await import("./today");
  const { channelOffered } = await import("./client-services");
  const svc = c ? servicesOf(c) : null;
  const services = svc ? { seo: channelOffered(svc, "seo"), paid: channelOffered(svc, "paid"), social: channelOffered(svc, "social") } : null;
  const { items, myTasks, myTotal, today } = await todayFor(c ? [c.id] : null, userId, services);
  const { serviceLabel, statusLabel, isOverdue } = await import("./task-rules");
  return {
    scope: c?.name ?? "All clients", today,
    needsYou: items.map((i) => ({ kind: i.tone, client: i.client ?? (c ? c.name : "Agency"), count: i.n, title: i.title, detail: i.detail, action: i.action, link: appLink(i.href) })),
    myTasks: { total: myTotal, soonest: myTasks.map(({ t, clientName }) => ({ id: t.id, title: t.title, client: clientName ?? "Internal (agency)", service: serviceLabel(t.service), status: statusLabel(t.status), due: t.dueDate, overdue: isOverdue(t, today) })) },
    note: "Ranked most important first, one line per client: urgent (critical alerts, broken data syncs, failed posts, alerts), work (late work), approve, review. myTasks are tasks assigned to you that are due within 3 days, overdue or undated.",
  };
}

// ─── Pages to refresh and page analysis (SEO) ──
const plain = async <T,>(p: Promise<T>) => { try { return await p; } catch (e) { throw e instanceof ToolError ? e : new ToolError(e instanceof Error ? e.message : "The Hub could not read that data."); } };

/** Pages whose Search Console numbers say they need a content refresh, with reasons, suggestions and their queries. */
export async function refreshPages(c: Client, a: { days?: number; start?: string; end?: string; limit?: number; page?: string; keyword?: string }) {
  const { refreshCandidates, pageEvidence } = await import("./refresh-candidates");
  const { savedPageAnalysis } = await import("./page-analysis"), { fairNote } = await import("./screen-number-rules");
  const r = range({ days: a.days ?? 28, start: a.start, end: a.end });
  // One page on request, whether or not it made the list.
  const one = a.page?.trim() ? await plain(knownPage(c, a.page).then((u) => pageEvidence(c, { start: r.start, end: r.end }, { start: r.prevStart, end: r.prevEnd }, u, a.keyword?.trim().slice(0, 200) || undefined))) : null;
  const { items, error, notice, noData, dates } = one ? { items: [one], error: null, notice: null, noData: false, dates: one.dates } : await plain(refreshCandidates(c, { start: r.start, end: r.end }, { start: r.prevStart, end: r.prevEnd }, Math.min(Math.max(a.limit ?? 10, 1), 25)));
  if (error) throw new ToolError(error);
  const saved = await Promise.all(items.map((i) => savedPageAnalysis(c.id, i.page).catch(() => null)));
  return {
    client: c.name, period: { ...(dates?.current ?? { start: r.start, end: r.end }), comparedWith: dates?.previous ?? { start: r.prevStart, end: r.prevEnd } }, notice: notice ?? null, ...dataNote(noData && "Search Console has no pages for these dates, so none could be judged.", dates && fairNote(dates)),
    pages: items.map((i, n) => noChance({ page: i.page, clicks: i.clicks, prevClicks: i.prevClicks, impressions: i.impressions, ctrPct: r2(i.ctr), position: r2(i.position), reasons: i.reasons, suggestions: i.suggestions, topQueries: i.queries.map((q) => ({ query: q.query, clicks: q.clicks, impressions: q.impressions, position: r2(q.position) })), analysed: saved[n] ? { at: saved[n]!.at, score: saved[n]!.score } : null })),
    note: "Use page_analysis to read a saved analysis, or analyse_page (write access) to analyse a page now.",
  };
}

/** The last saved in-depth analysis of one page (score, facts, query coverage, findings, AI content gaps). */
export async function pageAnalysis(c: Client, page: string) {
  const { savedPageAnalysis } = await import("./page-analysis");
  const url = await knownPage(c, page);
  const a = (await savedPageAnalysis(c.id, url)) ?? (url !== page ? await savedPageAnalysis(c.id, page) : null);
  const facts = await liveFacts(c, url);
  if (!a) return { client: c.name, page: url, analysed: false, ...facts, note: "No saved in-depth analysis yet. Below is what the Hub already knows (index status, its own page check, Search Console). Run analyse_page (write access), or press Analyse page in the Page workbench, for the full analysis." };
  return { client: c.name, analysed: true, ...a, ...facts };
}

/** A page on the client's site from a full address or a path ("/products/x"). Throws for other sites. */
export async function pageUrl(c: Client, value: string): Promise<string> {
  const { clientPage } = await import("./ctr-rewriter");
  const v = value.trim();
  try { return clientPage(c, v.startsWith("/") && c.website ? new URL(v, c.website).toString() : v); } catch (e) { throw new ToolError(e instanceof Error ? e.message : "Not a page on this client's website."); }
}

/** The same for reading: typed without its last slash or with www, a page the Hub knows is still found. */
export const knownPage = async (c: Client, value: string) => (await import("./page-workbench")).knownAddress(c.id, await pageUrl(c, value));

/** What the Hub already holds for one page: Google/Bing index status, its own fetch of the page and Search Console numbers (28 days). */
async function liveFacts(c: Client, url: string) {
  const { crawlVerdict, CRAWL } = await import("./crawl-math"), { stateWord } = await import("./index-coverage-math");
  const [row] = await db.select().from(indexStatus).where(and(eq(indexStatus.clientId, c.id), eq(indexStatus.url, url))).limit(1);
  const d = (x: Date | null) => x?.toISOString().slice(0, 10) ?? null, v = row ? crawlVerdict(row.url, row.crawl) : null;
  const [ps] = await db.select().from(pageStats).where(and(eq(pageStats.clientId, c.id), eq(pageStats.page, url))).limit(1);
  return {
    indexStatus: row ? { inSitemap: row.inSitemap, google: row.state, googleReason: REASONS[row.reason as Reason]?.label ?? row.reason, googleLastVisit: d(row.lastCrawl), googleCanonical: row.googleCanonical || null, bing: stateWord("bing", row.bingState), checked: d(row.checkedAt) } : null,
    pageCheck: row?.crawl && v ? { verdict: CRAWL[v].label, status: row.crawl.status, redirectsTo: row.crawl.hops.length ? row.crawl.finalUrl : null, title: row.crawl.title, metaDescription: row.crawl.description, h1: row.crawl.h1, canonical: row.crawl.canonical || null, robots: row.crawl.robots || null, words: row.crawl.words, fetched: d(row.crawledAt) } : null,
    search28d: ps ? noChance({ clicks: ps.clicks, impressions: ps.impressions, ctrPct: r2(ps.ctr), position: r2(ps.position) }) : null, ...(ps ? {} : { search28dNote: c.gscSiteUrl ? "No figures in the latest read of Search Console: unknown, not 0." : "Search Console is not connected: unknown, not 0." }),
  };
}

/** Keyword reports (Keyword insights page): position bands, movers, intent, brand split, competing pages, top pages, devices and countries. */
export async function seoInsightsTool(c: Client, a: { days?: number; start?: string; end?: string; limit?: number }) {
  if (!c.gscSiteUrl) throw new ToolError(`${c.name} has no Search Console property connected.`);
  const r = range(a), { fairNote } = await import("./screen-number-rules");
  let d: Awaited<ReturnType<typeof seoInsights>>;
  try { d = await seoInsights(c, { start: r.start, end: r.end }, { start: r.prevStart, end: r.prevEnd }); }
  catch { throw new ToolError("Search Console could not be read for these dates. Try again shortly."); }
  const n = Math.min(Math.max(a.limit ?? 25, 1), 1000);
  const moved = (url: string) => { const r = redirectOf(d.redirects, url); return r ? { redirectsTo: r.to, redirectBroken: r.broken } : {}; };
  const competing = d.cannibalization.filter((x) => x.action !== "fine");
  // Google can hide every search of a small site and still list its pages, so the two are known apart. Nothing moved, came or went when one period is missing.
  const { searches, positions, pages } = d.known, both = searches.now && searches.before, said = [periodNote(searches), periodNote(pages)];
  const shown = <T,>(v: T) => (searches.now ? v : null), moves = <T,>(v: T) => (both ? v : null);
  const split = (l: typeof d.intent) => noChance(l.map((x) => hide(hide(x, ["keywords", "clicks", "impressions", "ctr", "position"], searches.now), ["prevClicks", "prevImpressions"], searches.before)));
  const before = <T extends { prevClicks: number }>(l: T[]) => l.map((x) => hide(x, ["prevClicks"], pages.before));
  const clicksOf = (l: { clicks: number }[]) => l.reduce((n, x) => n + x.clicks, 0);
  // Only the ten with the most clicks are listed: none in these is none at all.
  const places = (l: typeof d.devices) => noChance(before(l).map((x) => ({ ...x, share: clickShare(x.share, clicksOf(l)) })));
  const now = mainPages(d.rows.pageQueries), then = mainPages(d.rows.prevPageQueries);
  const mv = (l: typeof d.movers.improved) => moves(withPages(l.slice(0, n), now, then, () => null).map((m) => ({ query: m.query, page: m.page, ...(m.was ? { pageBefore: m.was } : {}), position: m.position, previous: m.prevPosition, change: m.change, clicks: m.clicks, prevClicks: m.prevClicks, impressions: m.impressions || m.prevImpressions })));
  return {
    client: c.name, period: d.dates.current, previous: d.dates.previous,
    note: "Search Console (two to three days behind). Each list shows up to `limit` rows; `listed` has the full counts. redirectsTo = the Hub's page check saw this address redirect (Search Console still reports the old one). change > 0 = moved up. page = the page Google shows most for a search, pageBefore = the one it showed before. ctrByPosition.expected = what can be expected at that position, going by this site's own pages. Intent and brand are rule-based labels. trafficValue = clicks × average top-of-page bid, only for keywords with a saved bid, in the client's currency.",
    ...dataNote(...(said[0] === said[1] ? [said[0]] : [said[0] && `Searches: ${said[0]}`, said[1] && `Pages, devices and countries: ${said[1]}`]), searches.now && !positions.now && `${TOO_LITTLE} for a position: no search had ${MIN_IMPRESSIONS} impressions.`, searches.before && fairNote(d.dates)),
    totals: { keywords: shown(d.totals.keywords), prevKeywords: searches.before ? d.totals.prevKeywords : null, top10: positions.now ? d.totals.top10 : null, prevTop10: positions.before ? d.totals.prevTop10 : null, pages: pages.now ? d.totals.pages : null, pageClicks: pages.now ? d.pageClicks : null, siteClicks: d.hidden?.siteClicks ?? null }, hiddenByGoogle: d.hidden ? { clicksPct: clickShare(d.hidden.clicks, d.hidden.siteClicks), impressionsPct: d.hidden.impressions } : null, tooLittleData: { keywords: shown(d.few.keywords), previous: searches.before ? d.few.prev : null, clicks: shown(d.few.clicks), meaning: "Under 10 impressions: no position, in no band and not on page one." }, positionBands: d.distribution.map((b) => ({ band: b.label, keywords: shown(b.keywords), previous: searches.before ? b.prevKeywords : null, clicks: shown(b.clicks) })),
    movers: { counts: moves(d.movers.counts), enteredPageOne: moves(d.movers.enteredTop10), leftPageOne: moves(d.movers.leftTop10), improved: mv(d.movers.improved), declined: mv(d.movers.declined), newKeywords: mv(d.movers.gained), lostKeywords: mv(d.movers.lost) },
    brandTerms: d.brand, brandSplit: split(d.brandSplit), intent: split(d.intent), ctrByPosition: d.ctr.filter((p) => enoughData(p.impressions)),
    trafficValue: d.value.keywords ? { value: d.value.value, currency: c.currency, pricedShareOfClicks: clickShare(d.value.coverage, clicksOf(d.rows.queries)) } : null,
    listed: { limit: n, topPages: d.topPages.length, competingPages: shown(competing.length), improved: moves(d.movers.improved.length), declined: moves(d.movers.declined.length), newKeywords: moves(d.movers.gained.length), lostKeywords: moves(d.movers.lost.length) },
    topPages: noChance(before(d.topPages.slice(0, n)).map((p) => ({ ...hide(p, ["keywords", "top10"], searches.now), ...moved(p.page) }))),
    competingPages: shown(competing.slice(0, n).map((x) => ({ ...x, pages: x.pages.map((p) => ({ ...p, ...moved(p.page) })) }))), competingPagesFine: shown(d.cannibalization.filter((c) => c.action === "fine").length), devices: places(d.devices), countries: places(d.countries),
  };
}

/** Share of voice and keyword gap from live Google results for tracked keywords (DataForSEO). */
export async function seoCompetitorsTool(c: Client) {
  const d = await competitorInsights(c);
  if (!d.keywords) return { client: c.name, competitors: [], note: "No live Google results yet. Needs DataForSEO and live positions turned on for this client (SEO → Rankings)." };
  return {
    client: c.name, website: d.host, keywordsChecked: d.keywords,
    note: "share = % of the estimated clicks all top-20 results get across the tracked keywords (search volume × typical CTR for the position). prevShare = about a week before.",
    you: d.client ? { ...d.client, prevShare: d.prevClientShare } : null,
    competitors: d.competitors.slice(0, 15),
    keywordGap: d.gap.slice(0, 25),
  };
}

// ─── Full Search Console store (16 months, query × page × country × device) ──
type StoreArgs = { days?: number; start?: string; end?: string; country?: string; device?: string };
/** Range for stored data: explicit dates, or the last N days ending on the newest stored day (Google's data lags ~3 days). */
async function storeRange(c: Client, a: StoreArgs) {
  const { storeStatus } = await import("./gsc-store");
  if (!c.gscSiteUrl) throw new ToolError(`${c.name} has no Search Console property connected (Client setup).`);
  const st = await storeStatus(c.id);
  if (!st.days) throw new ToolError(`Full Search Console data for ${c.name} is still loading (it starts with the next sync). Try again in about 15 minutes.`);
  if (a.start && a.end) {
    const r = range(a);
    // Nothing stored for the whole range: every figure would read as 0.
    if (r.end < st.first! || r.start > st.last!) throw new ToolError(`No Search Console data is stored for these dates, so they are unknown, not 0. ${storeNote(st)}`);
    return { ...r, store: st };
  }
  const days = Math.min(Math.max(Math.round(a.days ?? 28), 1), 486), end = st.last!;
  const start = day(new Date(Date.parse(end) - (days - 1) * 86400000));
  return { ...range({ start, end }), store: st };
}
function storeFilters(a: StoreArgs) {
  const country = a.country ? countryCode(a.country) : null, device = a.device ? deviceCode(a.device) : null;
  if (a.country && !country) throw new ToolError(`Unknown country “${a.country}”. Use an ISO code such as IND, USA or ARE.`);
  if (a.device && !device) throw new ToolError(`Unknown device “${a.device}”. Use DESKTOP, MOBILE or TABLET.`);
  return { country, device };
}
const storeNote = (st: { days: number; first: string | null; last: string | null; capped: number; complete: boolean }) =>
  `Stored: ${st.days} days (${st.first} to ${st.last})${st.complete ? "" : ", older days still loading"}${st.capped ? `; ${st.capped} day(s) hit Google's daily row limit, so their long tail is cut` : ""}.`;

export type SearchDataArgs = StoreArgs & {
  groupBy?: ("query" | "page" | "date" | "country" | "device")[]; keywords?: string[]; queryContains?: string; page?: string; pageContains?: string; appearance?: string;
  minImpressions?: number; sort?: "clicks" | "impressions" | "ctr" | "position" | "volume"; order?: "asc" | "desc"; limit?: number; offset?: number; compare?: boolean; format?: "json" | "csv"; fresh?: boolean;
};
/** The last 3 days straight from Google's fresh (not final) data, not stored: numbers can still change. */
async function freshGsc(c: Client, groupBy: string[], a: SearchDataArgs) {
  const { gscQuery } = await import("./integrations/google");
  const start = day(new Date(Date.now() - 3 * 86400000)), end = day(new Date());
  const filters = [...(a.page ? [{ dimension: "page" as const, operator: "equals", expression: a.page }] : []), ...(a.pageContains ? [{ dimension: "page" as const, operator: "contains", expression: a.pageContains }] : []), ...(a.queryContains ? [{ dimension: "query" as const, operator: "contains", expression: a.queryContains }] : [])];
  try {
    const rows = await gscQuery(c.gscSiteUrl!, { startDate: start, endDate: end, dimensions: [...new Set([...groupBy, "date"])], rowLimit: Math.min(a.limit ?? 500, 5000), dataState: "all", ...(filters.length ? { dimensionFilterGroups: [{ groupType: "and" as const, filters }] } : {}) } as Parameters<typeof gscQuery>[1]);
    const dims = [...new Set([...groupBy, "date"])];
    return { start, end, note: "Provisional: Google's fresh data for the last 3 days. Numbers can still change; they are not saved or used in reports.", rows: noChance(rows.map((r) => ({ ...Object.fromEntries(dims.map((d, i) => [d, r.keys[i]])), clicks: r.clicks, impressions: r.impressions, ctrPct: r2(r.ctr * 100), position: r2(r.position) }))) };
  } catch (e) { return { start, end, error: e instanceof Error ? e.message.slice(0, 200) : "Couldn't read fresh data." }; }
}

/** Any slice of the stored Search Console data, including a bulk keyword lookup. */
export async function searchData(c: Client, a: SearchDataArgs) {
  const { exploreGsc } = await import("./gsc-store");
  const { keywordList } = await import("./gsc-store-math");
  const r = await storeRange(c, a), f = storeFilters(a);
  const keywords = a.keywords?.length ? keywordList(a.keywords) : undefined;
  const groupBy = a.groupBy?.length ? [...new Set(a.groupBy)] : keywords ? ["query" as const, "page" as const] : ["query" as const];
  const out = await exploreGsc(c, { start: r.start, end: r.end, groupBy, queries: keywords, queryContains: a.queryContains, page: a.page, pageContains: a.pageContains, appearance: a.appearance, ...f, minImpressions: a.minImpressions, sort: a.sort, order: a.order, limit: a.limit ?? 500, offset: a.offset, compare: a.compare });
  const more = out.offset + out.rows.filter((x) => (x as { found?: boolean }).found !== false).length < out.total;
  // A row that did not show before had 0. With too few days stored before, that is unknown.
  const rows = noChance(!out.previous ? out.rows : out.rows.map((x) => ({ ...x, previous: out.notCompared ? null : x.previous ?? { clicks: 0, impressions: 0 } })));
  const base = { client: c.name, ...out, hidden: out.hidden && { ...out.hidden, clicks: clickShare(out.hidden.clicks, out.hidden.total.clicks) }, rows, note: `${out.note} Under 10 impressions a row has no position or CTR (dataNote).`, filters: { country: f.country, device: f.device, appearance: a.appearance ?? null }, nextOffset: more ? out.offset + out.limit : null, storeNote: storeNote(r.store) };
  if (a.fresh && c.gscSiteUrl) Object.assign(base, { freshDays: await freshGsc(c, groupBy, a) });
  if (a.format !== "csv") return base;
  const { exportCsv } = await import("./channel-navigation");
  const cols = [...groupBy, "clicks", "impressions", "ctr", "position", ...(groupBy.includes("query") ? ["volume", "intent"] : []), ...(a.compare ? ["prevClicks", "prevImpressions", "prevPosition"] : [])];
  const csv = exportCsv([cols, ...rows.map((row) => {
    const x = row as Record<string, unknown> & { previous?: { clicks: number; impressions: number; position?: number | null } | null };
    return cols.map((k) => k === "prevClicks" ? x.previous?.clicks ?? "" : k === "prevImpressions" ? x.previous?.impressions ?? "" : k === "prevPosition" ? x.previous?.position ?? "" : (x[k] ?? "") as string | number);
  })]);
  return { ...base, rows: undefined, csv };
}

export type KeywordVolumeArgs = StoreArgs & { keywords?: string[]; fetchMissing?: boolean; unseenOnly?: boolean; queryContains?: string; limit?: number; offset?: number };
/**
 * Monthly searches joined to the client's Search Console figures. With keywords: those keywords (tracked or not),
 * optionally fetching missing volumes. Without: every stored volume, biggest first.
 */
export async function keywordVolumesTool(c: Client, a: KeywordVolumeArgs) {
  const { volumeView, exploreGsc } = await import("./gsc-store");
  const { lookupVolumes } = await import("./keyword-data");
  const { shareSeen } = await import("./keyword-volume-import");
  const r = await storeRange(c, a);
  const days = Math.round((Date.parse(r.end) - Date.parse(r.start)) / 86400000) + 1;
  const note = "searches = Google's average monthly searches. seen = impressions per month ÷ monthly searches (rough share of searches where the site showed).";
  if (a.keywords?.length) {
    const look = await lookupVolumes(c, a.keywords, !!a.fetchMissing);
    const gsc = await exploreGsc(c, { start: r.start, end: r.end, groupBy: ["query"], queries: look.keywords, limit: 5000 });
    const by = new Map(gsc.rows.map((x) => [x.query, x]));
    return {
      client: c.name, range: { start: r.start, end: r.end }, note, fetchNote: look.error ?? look.note ?? (a.fetchMissing || look.keywords.every((k) => look.volumes.has(k)) ? null : "Some keywords have no stored volume. Pass fetchMissing: true to look up missing ones (Keyword Planner free; DataForSEO costs about $0.08 per 1,000 within the monthly limit)."),
      keywords: look.keywords.map((k) => {
        const v = look.volumes.get(k), g = by.get(k), impressions = g?.impressions ?? 0;
        return { keyword: k, searches: v?.searches ?? null, competition: v?.competition ?? null, lowBid: v?.lowBid ?? null, highBid: v?.highBid ?? null, trend: v?.trend ?? [], source: v?.source ?? null, clicks: g?.clicks ?? 0, impressions, position: enoughData(impressions) ? g?.position ?? null : null, ...(impressions && !enoughData(impressions) ? { dataNote: TOO_LITTLE } : {}), seen: shareSeen(impressions, days, v?.searches) };
      }),
      storeNote: storeNote(r.store),
    };
  }
  const out = await volumeView(c, { start: r.start, end: r.end, q: a.queryContains, unseen: a.unseenOnly, limit: a.limit ?? 500, offset: a.offset });
  return { client: c.name, range: out.range, note, summary: out.summary, total: out.total, rows: noChance(out.rows.map(({ updatedAt, share, ...x }) => ({ ...x, seen: share, updated: updatedAt.toISOString().slice(0, 10) }))), nextOffset: out.offset + out.rows.length < out.total ? out.offset + out.limit : null, storeNote: storeNote(r.store) };
}

/** Searches where two or more of the client's pages got impressions. */
export async function competingPagesTool(c: Client, a: StoreArgs & { query?: string; pageContains?: string; minPageImpressions?: number; limit?: number; offset?: number }) {
  const { competingSearches } = await import("./gsc-store");
  const r = await storeRange(c, a);
  const out = await competingSearches(c, { start: r.start, end: r.end, query: a.query, pageContains: a.pageContains, minPageImpressions: a.minPageImpressions, limit: a.limit ?? 200, offset: a.offset });
  return { client: c.name, range: { start: r.start, end: r.end }, note: "Every search where 2+ pages got impressions. action: fine = Google has a clear favourite; merge/sharpen = the overlap costs clicks; minor = too small to matter yet.", ...noChance(out), nextOffset: out.offset + out.searches.length < out.total ? out.offset + out.limit : null, storeNote: storeNote(r.store) };
}

/** Rich results and other search appearances (review stars, FAQ, video…) and the pages that earned them. */
export async function searchAppearanceTool(c: Client, a: StoreArgs) {
  const { richDays, searchAppearances } = await import("./gsc-store");
  const r = await storeRange(c, a);
  const [types, read] = await Promise.all([searchAppearances(c, { start: r.start, end: r.end }), richDays(c.id, r.start, r.end)]), left = r.days - read;
  // Only the days rich results were read for can say there were none.
  const part = left > 0 && `; the other ${left} of these ${r.days} days ${left === 1 ? "is" : "are"} unknown, not none.`;
  const note = types.length ? `total = Google's figures for that appearance; pages = pages that showed with it.${part ? ` Rich results were read for ${read} days${part}` : ""}`
    : !r.store.appearance ? "Rich results have not been read from Search Console yet: unknown, not none." : !read ? "Rich results were not read for these dates: unknown, not none."
    : part ? `No rich results or special appearances on the ${read} days that were read${part}` : "No rich results or special appearances in this range.";
  return { client: c.name, range: { start: r.start, end: r.end }, appearances: noChance(types), note, storeNote: storeNote(r.store) };
}
