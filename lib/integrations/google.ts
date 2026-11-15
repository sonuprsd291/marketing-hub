import { getIntegration, saveIntegration } from "../settings";
import { jsonFetch } from "./http";

const SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/webmasters.readonly",
  "https://www.googleapis.com/auth/analytics.readonly",
  "https://www.googleapis.com/auth/adwords",
];

const ADS_VERSION = () => process.env.GOOGLE_ADS_API_VERSION || "v26";

export function googleRedirectUri() {
  return `${process.env.APP_URL || "http://localhost:3000"}/api/google/callback`;
}

export function googleAuthUrl(state: string) {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: googleRedirectUri(),
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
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
};

export async function exchangeGoogleCode(code: string) {
  const tokens = await jsonFetch<TokenResponse>("google-oauth", "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: googleRedirectUri(),
      grant_type: "authorization_code",
    }),
  });
  let email: string | null = null;
  if (tokens.id_token) {
    try {
      email = JSON.parse(Buffer.from(tokens.id_token.split(".")[1], "base64url").toString()).email ?? null;
    } catch {}
  }
  const existing = await getIntegration("google");
  await saveIntegration("google", {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token ?? existing?.refreshToken ?? null,
    expiresAt: new Date(Date.now() + (tokens.expires_in - 60) * 1000),
    accountLabel: email,
  });
}

export async function googleAccessToken(): Promise<string> {
  const integ = await getIntegration("google");
  if (!integ?.refreshToken) throw new Error("Google is not connected. Connect it in Settings.");
  if (integ.accessToken && integ.expiresAt && integ.expiresAt.getTime() > Date.now()) {
    return integ.accessToken;
  }
  const tokens = await jsonFetch<TokenResponse>("google-oauth", "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      refresh_token: integ.refreshToken,
      grant_type: "refresh_token",
    }),
  });
  await saveIntegration("google", {
    accessToken: tokens.access_token,
    expiresAt: new Date(Date.now() + (tokens.expires_in - 60) * 1000),
  });
  return tokens.access_token;
}

async function gget<T>(service: string, url: string, init: RequestInit & { json?: unknown } = {}) {
  const token = await googleAccessToken();
  return jsonFetch<T>(service, url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...init.headers },
  });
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
  body: { startDate: string; endDate: string; dimensions: string[]; rowLimit?: number },
) {
  const res = await gget<{ rows?: GscRow[] }>(
    "search-console",
    `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
    { method: "POST", json: { dataState: "final", ...body } },
  );
  return res.rows ?? [];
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
        metrics: [{ name: "sessions" }, { name: "totalUsers" }, { name: "keyEvents" }, { name: "totalRevenue" }],
        limit: 1000,
      },
    },
  );
  return (res.rows ?? []).map((r) => {
    const d = r.dimensionValues[0].value; // YYYYMMDD
    const [sessions, users, keyEvents, revenue] = r.metricValues.map((m) => Number(m.value) || 0);
    return { date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, sessions, users, keyEvents, revenue };
  });
}

// ─── Google Ads ─────────────────────────────────────────
type AdsRow = {
  segments?: { date?: string };
  campaign?: { id?: string; name?: string; status?: string };
  metrics?: {
    costMicros?: string;
    impressions?: string;
    clicks?: string;
    conversions?: number;
    conversionsValue?: number;
  };
};

export async function googleAdsSearch(customerId: string, query: string): Promise<AdsRow[]> {
  const cid = customerId.replace(/-/g, "");
  const token = await googleAccessToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    "developer-token": process.env.GOOGLE_ADS_DEVELOPER_TOKEN || "",
  };
  if (process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID) {
    headers["login-customer-id"] = process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID.replace(/-/g, "");
  }
  const rows: AdsRow[] = [];
  let pageToken: string | undefined;
  do {
    const res = await jsonFetch<{ results?: AdsRow[]; nextPageToken?: string }>(
      "google-ads",
      `https://googleads.googleapis.com/${ADS_VERSION()}/customers/${cid}/googleAds:search`,
      { method: "POST", headers, json: { query, ...(pageToken ? { pageToken } : {}) } },
    );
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
