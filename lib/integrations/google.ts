import { getGoogleConfig } from "../google-config";
import { getIntegration, saveIntegration } from "../settings";
import { jsonFetch, ApiError } from "./http";
import { REQUESTED_SCOPES, parseGranted, missingGoogleScopes, isScopeError, scopeErrorText } from "../google-scopes";
import type { PlannerResult } from "../keyword-data-math";
import type { PlannerIdea } from "../keyword-research-math";


const ADS_VERSION = () => process.env.GOOGLE_ADS_API_VERSION || "v26";

export function googleRedirectUri() {
  return `${process.env.APP_URL || "http://localhost:3000"}/api/google/callback`;
}

export async function googleAuthUrl(state: string) {
  const config = await getGoogleConfig();
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: googleRedirectUri(),
    response_type: "code",
    scope: REQUESTED_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent select_account",
    login_hint: config.accountEmail,
    include_granted_scopes: "true",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

type TokenResponse = {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  id_token?: string;
  /** Space-separated permissions this token actually has (people can untick some on Google's consent screen). */
  scope?: string;
};

export async function exchangeGoogleCode(code: string) {
  const config = await getGoogleConfig();
  const tokens = await jsonFetch<TokenResponse>("google-oauth", "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: googleRedirectUri(),
      grant_type: "authorization_code",
    }),
  });
  const profile = await jsonFetch<{ email?: string; email_verified?: boolean }>(
    "google-profile", "https://openidconnect.googleapis.com/v1/userinfo",
    { headers: { Authorization: `Bearer ${tokens.access_token}` } },
  );
  const email = profile.email?.toLowerCase();
  if (!email || !profile.email_verified || email !== config.accountEmail.toLowerCase()) {
    throw new Error(`Connect using ${config.accountEmail}. No account changes were saved.`);
  }
  const existing = await getIntegration("google");
  const refreshToken = tokens.refresh_token ?? (existing?.accountLabel === email ? existing.refreshToken : null);
  if (!refreshToken) throw new Error("Google did not return offline access. Reconnect and grant all requested permissions.");
  const granted = parseGranted(tokens.scope);
  await saveIntegration("google", {
    accessToken: tokens.access_token,
    refreshToken,
    expiresAt: new Date(Date.now() + (tokens.expires_in - 60) * 1000),
    accountLabel: email,
    data: granted ? { grantedScopes: granted, scopesCheckedAt: new Date().toISOString() } : {},
  });
  /** Permissions left unticked on Google's consent screen (empty when all granted or Google didn't say). */
  return missingGoogleScopes(granted);
}

export async function googleAccessToken(): Promise<string> {
  const config = await getGoogleConfig();
  const integ = await getIntegration("google");
  if (!integ?.refreshToken) throw new Error("Google is not connected. Connect it in Settings.");
  if (integ.accessToken && integ.expiresAt && integ.expiresAt.getTime() > Date.now()) {
    return integ.accessToken;
  }
  const tokens = await jsonFetch<TokenResponse>("google-oauth", "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: integ.refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const granted = parseGranted(tokens.scope);
  await saveIntegration("google", {
    accessToken: tokens.access_token,
    expiresAt: new Date(Date.now() + (tokens.expires_in - 60) * 1000),
    // Each refresh says which permissions the sign-in still has, so connections made before this check get one too.
    ...(granted ? { data: { ...(integ.data ?? {}), grantedScopes: granted, scopesCheckedAt: new Date().toISOString() } } : {}),
  });
  return tokens.access_token;
}

/** A Google call whose "insufficient authentication scopes" 403 is turned into the plain step to fix it. */
async function scoped<T>(service: string, call: Promise<T>): Promise<T> {
  try { return await call; }
  catch (e) {
    if (!(e instanceof ApiError && e.status === 403 && isScopeError(e.message))) throw e;
    // Plain message only (no "[service] 403:" prefix): it is shown to people as is.
    const plain = new ApiError(service, 403, ""); plain.message = scopeErrorText(service); throw plain;
  }
}

export async function gget<T>(service: string, url: string, init: RequestInit & { json?: unknown } = {}) {
  const token = await googleAccessToken();
  return scoped(service, jsonFetch<T>(service, url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...init.headers },
  }));
}

// ─── Search Console ─────────────────────────────────────
export type GscRow = { keys: string[]; clicks: number; impressions: number; ctr: number; position: number };

export async function gscListSites() {
  const res = await gget<{ siteEntry?: { siteUrl: string; permissionLevel: string }[] }>(
    "search-console",
    "https://www.googleapis.com/webmasters/v3/sites",
  );
  return res.siteEntry ?? [];
}

export async function gscQuery(
  siteUrl: string,
  body: { startDate: string; endDate: string; dimensions: string[]; rowLimit?: number; dataState?: "final" | "all"; startRow?: number; aggregationType?: "auto" | "byPage" | "byProperty"; dimensionFilterGroups?:{groupType:"and";filters:{dimension:"page"|"query"|"country"|"device"|"searchAppearance";operator:"equals"|"includingRegex"|"contains";expression:string}[]}[] },
) {
  const res = await gget<{ rows?: GscRow[] }>(
    "search-console",
    `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
    { method: "POST", json: { dataState: "final", ...body } },
  );
  return res.rows ?? [];
}

export type GscInspection = { verdict: string; coverage: string; robots: string; indexing: string; fetch: string; googleCanonical: string; userCanonical: string; lastCrawl: string };
/** URL Inspection API: how Google currently sees one page. Quota is about 2,000 inspections a day per site. */
export async function gscInspect(siteUrl: string, url: string): Promise<GscInspection> {
  const r = await gget<{ inspectionResult?: { indexStatusResult?: Record<string, string> } }>("search-console", "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect", { method: "POST", json: { inspectionUrl: url, siteUrl, languageCode: "en-US" } });
  const x = r.inspectionResult?.indexStatusResult ?? {};
  return { verdict: x.verdict ?? "", coverage: x.coverageState ?? "", robots: x.robotsTxtState ?? "", indexing: x.indexingState ?? "", fetch: x.pageFetchState ?? "", googleCanonical: x.googleCanonical ?? "", userCanonical: x.userCanonical ?? "", lastCrawl: x.lastCrawlTime ?? "" };
}
export type GscSitemap = { path: string; errors: number; warnings: number; pending: boolean; lastDownloaded: string; lastSubmitted: string; isIndex: boolean; submittedUrls: number };
export async function gscSitemaps(siteUrl: string): Promise<GscSitemap[]> {
  const r = await gget<{ sitemap?: { path: string; errors?: string; warnings?: string; isPending?: boolean; lastDownloaded?: string; lastSubmitted?: string; isSitemapsIndex?: boolean; contents?: { submitted?: string }[] }[] }>("search-console", `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/sitemaps`);
  return (r.sitemap ?? []).map((s) => ({ path: s.path, errors: Number(s.errors ?? 0), warnings: Number(s.warnings ?? 0), pending: Boolean(s.isPending), lastDownloaded: s.lastDownloaded ?? "", lastSubmitted: s.lastSubmitted ?? "", isIndex: Boolean(s.isSitemapsIndex), submittedUrls: (s.contents ?? []).reduce((n, x) => n + (Number(x.submitted) || 0), 0) }));
}
/** Needs the write scope. Accounts connected before this feature must reconnect Google once. */
export async function gscSubmitSitemap(siteUrl: string, sitemapUrl: string) {
  const token = await googleAccessToken();
  const res = await fetch(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/sitemaps/${encodeURIComponent(sitemapUrl)}`, { method: "PUT", headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(20000) });
  if (res.status === 403) throw new Error("Google needs permission to submit sitemaps. Reconnect Google in Settings > Connections once, then try again.");
  if (!res.ok) throw new Error(`Google could not submit the sitemap (${res.status}).`);
}

// ─── GA4 Data API ───────────────────────────────────────
type Ga4Response = {
  rows?: { dimensionValues: { value: string }[]; metricValues: { value: string }[] }[];
};

export async function ga4Daily(propertyId: string, startDate: string, endDate: string) {
  const id = propertyId.replace(/^properties\//, "");
  const res = await gget<Ga4Response>(
    "ga4",
    `https://analyticsdata.googleapis.com/v1beta/properties/${id}:runReport`,
    {
      method: "POST",
      json: {
        dateRanges: [{ startDate, endDate }],
        dimensions: [{ name: "date" }],
        metrics: [{ name: "sessions" }, { name: "totalUsers" }, { name: "keyEvents" }, { name: "totalRevenue" }, { name: "ecommercePurchases" }, { name: "purchaseRevenue" }],
        limit: 1000,
      },
    },
  );
  return (res.rows ?? []).map((r) => {
    const d = r.dimensionValues[0].value; // YYYYMMDD
    const [sessions, users, keyEvents, revenue, purchases, purchaseRevenue] = r.metricValues.map((m) => Number(m.value) || 0);
    return { date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, sessions, users, keyEvents, revenue, purchases, purchaseRevenue };
  });
}

/** One total for the whole period, as Google Analytics shows it. Adding up days counts a visitor once per day they came. */
export async function ga4Totals(propertyId: string, startDate: string, endDate: string) {
  const id = propertyId.replace(/^properties\//, "");
  const res = await gget<Ga4Response>("ga4", `https://analyticsdata.googleapis.com/v1beta/properties/${id}:runReport`, {
    method: "POST",
    json: { dateRanges: [{ startDate, endDate }], metrics: [{ name: "sessions" }, { name: "totalUsers" }, { name: "keyEvents" }, { name: "totalRevenue" }, { name: "ecommercePurchases" }, { name: "purchaseRevenue" }] },
  });
  const [sessions = 0, users = 0, conversions = 0, revenue = 0, purchases = 0, purchaseRevenue = 0] = (res.rows?.[0]?.metricValues ?? []).map((m) => Number(m.value) || 0);
  return { sessions, users, conversions, revenue, purchases, purchaseRevenue };
}

/** Key events per landing page (address without its query), channel and event name. Rows without a key event are left out by Google. */
export async function ga4PageEvents(propertyId: string, startDate: string, endDate: string) {
  const id = propertyId.replace(/^properties\//, "");
  const res = await gget<Ga4Response>("ga4", `https://analyticsdata.googleapis.com/v1beta/properties/${id}:runReport`, {
    method: "POST",
    json: {
      dateRanges: [{ startDate, endDate }],
      dimensions: [{ name: "landingPage" }, { name: "sessionDefaultChannelGroup" }, { name: "eventName" }],
      metrics: [{ name: "keyEvents" }],
      metricFilter: { filter: { fieldName: "keyEvents", numericFilter: { operation: "GREATER_THAN", value: { doubleValue: 0 } } } },
      orderBys: [{ metric: { metricName: "keyEvents" }, desc: true }],
      limit: 10000,
    },
  });
  return (res.rows ?? []).map((r) => {
    const [page, channel, event] = r.dimensionValues.map((d) => d.value);
    return { page, channel, event, keyEvents: Number(r.metricValues[0]?.value) || 0 };
  });
}

// ─── Google Ads ─────────────────────────────────────────
type AdsRow = {
  segments?: { date?: string };
  campaign?: { id?: string; name?: string; status?: string };
  customer?: { id?: string; descriptiveName?: string; currencyCode?: string; manager?: boolean };
  customerClient?: { id?: string; descriptiveName?: string; currencyCode?: string; manager?: boolean; level?: string };
  metrics?: {
    costMicros?: string;
    impressions?: string;
    clicks?: string;
    conversions?: number;
    conversionsValue?: number;
  };
};

export async function googleAdsSearch(customerId: string, query: string, loginCustomerId?: string): Promise<AdsRow[]> {
  const config = await getGoogleConfig();
  const cid = customerId.replace(/-/g, "");
  const token = await googleAccessToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };
  const manager = loginCustomerId ?? config.loginCustomerId;
  if (manager) headers["login-customer-id"] = manager.replace(/-/g, "");
  const rows: AdsRow[] = [];
  let pageToken: string | undefined;
  do {
    const res = await scoped("google-ads", jsonFetch<{ results?: AdsRow[]; nextPageToken?: string }>(
      "google-ads",
      `https://googleads.googleapis.com/${ADS_VERSION()}/customers/${cid}/googleAds:search`,
      { method: "POST", headers, json: { query, ...(pageToken ? { pageToken } : {}) } },
    ));
    rows.push(...(res.results ?? []));
    pageToken = res.nextPageToken;
  } while (pageToken);
  return rows;
}

export const adsMetrics = (m: AdsRow["metrics"]) => ({
  spend: Number(m?.costMicros ?? 0) / 1_000_000,
  impressions: Number(m?.impressions ?? 0),
  clicks: Number(m?.clicks ?? 0),
  conversions: Number(m?.conversions ?? 0),
  revenue: Number(m?.conversionsValue ?? 0),
});


/** Discover properties from every Analytics account accessible to this Google login. */
export async function ga4ListProperties() {
  const properties: { id: string; name: string; account: string }[] = [];
  let pageToken = "";
  do {
    const qs = new URLSearchParams({ pageSize: "200", ...(pageToken ? { pageToken } : {}) });
    const res = await gget<{
      accountSummaries?: { displayName?: string; account: string; propertySummaries?: { property: string; displayName?: string }[] }[];
      nextPageToken?: string;
    }>("ga4-admin", `https://analyticsadmin.googleapis.com/v1beta/accountSummaries?${qs}`);
    for (const account of res.accountSummaries ?? []) {
      for (const property of account.propertySummaries ?? []) {
        properties.push({ id: property.property.replace(/^properties\//, ""), name: property.displayName ?? property.property, account: account.displayName ?? account.account });
      }
    }
    pageToken = res.nextPageToken ?? "";
  } while (pageToken);
  return properties;
}

export type GoogleAdsAccount = { id: string; name: string; currency: string; manager: boolean };
export async function googleAdsListAccounts() {
  const config = await getGoogleConfig();
  const token = await googleAccessToken();
  const accessible = await scoped("google-ads", jsonFetch<{ resourceNames?: string[] }>(
    "google-ads", `https://googleads.googleapis.com/${ADS_VERSION()}/customers:listAccessibleCustomers`,
    { headers: { Authorization: `Bearer ${token}` } },
  ));
  // An MCC query includes descendants; without an MCC, inspect each directly accessible account.
  const roots = config.loginCustomerId ? [config.loginCustomerId] : (accessible.resourceNames ?? []).map(r => r.replace("customers/", ""));
  const accounts = new Map<string, GoogleAdsAccount>();
  const errors: string[] = [];
  for (const root of roots) {
    try {
      const info = await googleAdsSearch(root,
        "SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.manager FROM customer LIMIT 1", root);
      const customer = info[0]?.customer;
      if (!customer?.id) throw new Error("Account details unavailable");
      accounts.set(String(customer.id), { id: String(customer.id), name: customer.descriptiveName || String(customer.id), currency: customer.currencyCode ?? "", manager: Boolean(customer.manager) });
      if (!customer.manager) continue;
      const rows = await googleAdsSearch(root,
        "SELECT customer_client.id, customer_client.descriptive_name, customer_client.currency_code, customer_client.manager, customer_client.level FROM customer_client", root);
      for (const row of rows) {
        const a = row.customerClient;
        if (a?.id) accounts.set(String(a.id), { id: String(a.id), name: a.descriptiveName || String(a.id), currency: a.currencyCode ?? "", manager: Boolean(a.manager) });
      }
    } catch {
      errors.push(`Could not read account ${root}. Check Cloud project production access (Explorer or higher), Google Ads permissions and the manager account ID.`);
    }
  }
  return { accounts: [...accounts.values()], errors };
}

export async function discoverGoogleAssets() {
  const integration = await getIntegration("google");
  if (!integration?.refreshToken) return null;
  const [sites, properties, ads] = await Promise.allSettled([gscListSites(), ga4ListProperties(), googleAdsListAccounts()]);
  const error = (r: PromiseRejectedResult) => r.reason instanceof Error ? r.reason.message : "Could not load accounts";
  return {
    sites: sites.status === "fulfilled" ? sites.value : [],
    properties: properties.status === "fulfilled" ? properties.value : [],
    ads: ads.status === "fulfilled" ? ads.value.accounts : [],
    errors: [sites.status === "rejected" ? `Search Console: ${error(sites)}` : "",
      properties.status === "rejected" ? `GA4: ${error(properties)}` : "",
      ...(ads.status === "fulfilled" ? ads.value.errors : [`Google Ads: ${error(ads)}`])].filter(Boolean),
  };
}

/** Google Ads mutate (write) call, e.g. service "campaignCriteria". Used only by lib/ad-actions.ts after approval. */
export async function googleAdsMutate<T = { results?: { resourceName: string }[] }>(customerId: string, service: string, operations: unknown[], extra: Record<string, unknown> = {}) {
  const config = await getGoogleConfig();
  const headers: Record<string, string> = { Authorization: `Bearer ${await googleAccessToken()}`, "Content-Type": "application/json" };
  if (config.loginCustomerId) headers["login-customer-id"] = config.loginCustomerId.replace(/-/g, "");
  const cid = customerId.replace(/-/g, "");
  const r = await fetch(`https://googleads.googleapis.com/${ADS_VERSION()}/customers/${cid}/${service}:mutate`, { method: "POST", headers, body: JSON.stringify({ operations, ...extra }), cache: "no-store" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const detail = JSON.stringify(j?.error?.details ?? []).match(/"message":\s*"([^"]+)"/)?.[1];
    throw new Error(`Google Ads: ${detail ?? j?.error?.message ?? `HTTP ${r.status}`}`);
  }
  return j as T;
}

/** Keyword Planner: average monthly Google searches for up to 10,000 keywords. Read-only and free; needs Basic or Standard API access. */
export async function googleKeywordVolumes(customerId: string, keywords: string[], geoTarget: number, languageId: number): Promise<PlannerResult[]> {
  const config = await getGoogleConfig();
  const headers: Record<string, string> = { Authorization: `Bearer ${await googleAccessToken()}` };
  if (config.loginCustomerId) headers["login-customer-id"] = config.loginCustomerId.replace(/-/g, "");
  const r = await scoped("google-ads-keyword-planner", jsonFetch<{ results?: PlannerResult[] }>(
    "google-ads-keyword-planner", `https://googleads.googleapis.com/${ADS_VERSION()}/customers/${customerId.replace(/-/g, "")}:generateKeywordHistoricalMetrics`,
    { method: "POST", headers, json: { keywords, geoTargetConstants: [`geoTargetConstants/${geoTarget}`], language: `languageConstants/${languageId}`, keywordPlanNetwork: "GOOGLE_SEARCH", includeAdultKeywords: false }, signal: AbortSignal.timeout(60000) },
  ));
  return r.results ?? [];
}

/** Keyword Planner ideas from seed keywords and/or a page (free with Basic or Standard API access). Reads every page Google has: up to 10,000 ideas a page, at most 5 pages. */
export async function googleKeywordIdeas(customerId: string, seed: Record<string, unknown>, geoTarget: number, languageId: number): Promise<PlannerIdea[]> {
  const config = await getGoogleConfig();
  const headers: Record<string, string> = { Authorization: `Bearer ${await googleAccessToken()}` };
  if (config.loginCustomerId) headers["login-customer-id"] = config.loginCustomerId.replace(/-/g, "");
  const out: PlannerIdea[] = [];
  for (let page = 0, token: string | undefined; page < 5; page++) {
    if (page) await new Promise((r) => setTimeout(r, 1100));
    const r: { results?: PlannerIdea[]; nextPageToken?: string } = await scoped("google-ads-keyword-planner", jsonFetch<{ results?: PlannerIdea[]; nextPageToken?: string }>(
      "google-ads-keyword-planner", `https://googleads.googleapis.com/${ADS_VERSION()}/customers/${customerId.replace(/-/g, "")}:generateKeywordIdeas`,
      { method: "POST", headers, json: { ...seed, geoTargetConstants: [`geoTargetConstants/${geoTarget}`], language: `languageConstants/${languageId}`, keywordPlanNetwork: "GOOGLE_SEARCH", includeAdultKeywords: false, pageSize: 10000, ...(token ? { pageToken: token } : {}) }, signal: AbortSignal.timeout(90000) },
    ));
    out.push(...(r.results ?? []));
    token = r.nextPageToken;
    if (!token) break;
  }
  return out;
}

/** The Google Ads account's currency (for bid columns); empty when it can't be read. */
export async function googleAdsCurrency(customerId: string): Promise<string> {
  const rows = await googleAdsSearch(customerId, "SELECT customer.currency_code FROM customer LIMIT 1").catch(() => []);
  return String(rows[0]?.customer?.currencyCode ?? "");
}
