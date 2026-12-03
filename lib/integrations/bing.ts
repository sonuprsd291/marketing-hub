import { jsonFetch } from "./http";

const BASE = "https://ssl.bing.com/webmaster/api.svc/json";
export type BingSite = { url: string; verified: boolean };
export type BingDay = { date: string; clicks: number; impressions: number };
export type BingRow = { key: string; clicks: number; impressions: number; position: number };

type Raw = Record<string, unknown>;
async function call(apiKey: string, method: string, params: Record<string, string> = {}): Promise<Raw[]> {
  const url = `${BASE}/${method}?${new URLSearchParams({ apikey: apiKey, ...params })}`;
  const res = await jsonFetch<{ d?: Raw[] | Raw | null; Message?: string }>("Bing Webmaster", url, { signal: AbortSignal.timeout(30000) });
  return Array.isArray(res?.d) ? res.d : res?.d && typeof res.d === "object" ? [res.d] : [];
}
/** Bing returns dates as "/Date(1700000000000)/" in UTC. */
export function bingDate(value: unknown): string | null {
  const ms = /\/Date\((-?\d+)/.exec(String(value ?? ""))?.[1];
  return ms ? new Date(Number(ms)).toISOString().slice(0, 10) : null;
}
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
export const hostOf = (value: string) => { try { return new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };

export async function bingSites(apiKey: string): Promise<BingSite[]> {
  return (await call(apiKey, "GetUserSites")).map((r) => ({ url: String(r.Url ?? ""), verified: r.IsVerified !== false })).filter((s) => s.url);
}
/** Finds the verified Bing site that matches a client's website host. */
export function matchSite(sites: BingSite[], website: string | null | undefined): BingSite | null {
  const host = hostOf(website ?? "");
  return host ? sites.find((s) => hostOf(s.url) === host) ?? null : null;
}
export async function bingTraffic(apiKey: string, siteUrl: string): Promise<BingDay[]> {
  const out: BingDay[] = [];
  for (const r of await call(apiKey, "GetRankAndTrafficStats", { siteUrl })) {
    const date = bingDate(r.Date);
    if (date) out.push({ date, clicks: num(r.Clicks), impressions: num(r.Impressions) });
  }
  return out;
}
async function rows(apiKey: string, method: "GetQueryStats" | "GetPageStats", siteUrl: string, since: string): Promise<BingRow[]> {
  const map = new Map<string, { clicks: number; impressions: number; pos: number; w: number }>();
  for (const r of await call(apiKey, method, { siteUrl })) {
    const date = bingDate(r.Date), key = String(r.Query ?? "");
    if (!key || (date && date < since)) continue;
    const o = map.get(key) ?? { clicks: 0, impressions: 0, pos: 0, w: 0 }, imp = num(r.Impressions);
    o.clicks += num(r.Clicks); o.impressions += imp; o.pos += num(r.AvgImpressionPosition) * Math.max(imp, 1); o.w += Math.max(imp, 1);
    map.set(key, o);
  }
  return [...map].map(([key, o]) => ({ key, clicks: o.clicks, impressions: o.impressions, position: o.w ? o.pos / o.w : 0 })).sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions);
}
export const bingQueries = (k: string, s: string, since: string) => rows(k, "GetQueryStats", s, since);
export const bingPages = (k: string, s: string, since: string) => rows(k, "GetPageStats", s, since);

export type BingCrawlIssue = { url: string; httpCode: number; issues: number; inLinks: number };
/** Pages Bing could not crawl or index cleanly. */
export async function bingCrawlIssues(apiKey: string, siteUrl: string): Promise<BingCrawlIssue[]> {
  return (await call(apiKey, "GetCrawlIssues", { siteUrl })).map((r) => ({ url: String(r.Url ?? ""), httpCode: num(r.HttpCode), issues: num(r.Issues), inLinks: num(r.InLinks) })).filter((r) => r.url);
}
/** Submits up to 500 URLs to Bing for (re)indexing. Daily quota applies. */
export async function bingSubmitUrls(apiKey: string, siteUrl: string, urlList: string[]) {
  const url = `${BASE}/SubmitUrlBatch?${new URLSearchParams({ apikey: apiKey })}`;
  await jsonFetch("Bing Webmaster", url, { method: "POST", json: { siteUrl, urlList: urlList.slice(0, 500) }, signal: AbortSignal.timeout(30000) });
}
export async function bingSubmitQuota(apiKey: string, siteUrl: string): Promise<{ daily: number; monthly: number }> {
  const r = (await call(apiKey, "GetUrlSubmissionQuota", { siteUrl }))[0] as Raw | undefined;
  return { daily: num(r?.DailyQuota), monthly: num(r?.MonthlyQuota) };
}
/** One URL's record in Bing's index (GetUrlInfo). Null when Bing has no record of it. */
export async function bingUrlInfo(apiKey: string, siteUrl: string, url: string): Promise<Raw | null> {
  return (await call(apiKey, "GetUrlInfo", { siteUrl, url }))[0] ?? null;
}
/** Sitemaps (feeds) submitted in Bing Webmaster for the site. */
export type BingFeed = { url: string; status: string; urlCount: number; lastCrawled: string | null; submitted: string | null };
export async function bingFeeds(apiKey: string, siteUrl: string): Promise<BingFeed[]> {
  return (await call(apiKey, "GetFeeds", { siteUrl })).map((r) => ({ url: String(r.Url ?? ""), status: String(r.Status ?? ""), urlCount: num(r.UrlCount), lastCrawled: bingDate(r.LastCrawled), submitted: bingDate(r.Submitted) })).filter((f) => f.url);
}
/** Submits a sitemap (feed) to Bing Webmaster. */
export async function bingSubmitFeed(apiKey: string, siteUrl: string, feedUrl: string) {
  const url = `${BASE}/SubmitFeed?${new URLSearchParams({ apikey: apiKey })}`;
  await jsonFetch("Bing Webmaster", url, { method: "POST", json: { siteUrl, feedUrl }, signal: AbortSignal.timeout(30000) });
}
