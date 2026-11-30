import "server-only";
import { getLinkedinConfig, saveLinkedinConfig } from "../service-config";
import { safeFetch } from "../safe-fetch";

/*
 * LinkedIn company pages through the Community Management API (the agency's LinkedIn app + one admin sign-in).
 * Needs the app's "Community Management API" product approved by LinkedIn.
 */
const VERSION = () => process.env.LINKEDIN_API_VERSION || "202606";
export const LINKEDIN_SCOPES = ["r_organization_admin", "rw_organization_admin", "w_organization_social", "r_organization_social"];

export const linkedinRedirectUri = () => `${process.env.APP_URL || "http://localhost:3000"}/api/linkedin/callback`;

export async function linkedinAuthUrl(state: string) {
  const c = await getLinkedinConfig();
  if (!c.clientId || !c.clientSecret) throw new Error("Save the LinkedIn app's Client ID and Client Secret first.");
  const q = new URLSearchParams({ response_type: "code", client_id: c.clientId, redirect_uri: linkedinRedirectUri(), state, scope: LINKEDIN_SCOPES.join(" ") });
  return `https://www.linkedin.com/oauth/v2/authorization?${q}`;
}

type Token = { access_token: string; expires_in: number; refresh_token?: string; refresh_token_expires_in?: number };
async function tokenCall(body: Record<string, string>): Promise<Token> {
  const c = await getLinkedinConfig();
  const r = await fetch("https://www.linkedin.com/oauth/v2/accessToken", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ ...body, client_id: c.clientId ?? "", client_secret: c.clientSecret ?? "" }), cache: "no-store" });
  const j = (await r.json().catch(() => ({}))) as Token & { error_description?: string; error?: string };
  if (!r.ok || !j.access_token) throw new Error(`LinkedIn: ${j.error_description || j.error || r.status}`);
  return j;
}
const later = (sec?: number) => (sec ? new Date(Date.now() + (sec - 120) * 1000).toISOString() : undefined);

export async function exchangeLinkedinCode(code: string) {
  const t = await tokenCall({ grant_type: "authorization_code", code, redirect_uri: linkedinRedirectUri() });
  await saveLinkedinConfig({ accessToken: t.access_token, expiresAt: later(t.expires_in), refreshToken: t.refresh_token, refreshExpiresAt: later(t.refresh_token_expires_in) });
  const orgs = await linkedinOrganizations().catch(() => []);
  await saveLinkedinConfig({ name: orgs.length ? `${orgs.length} page${orgs.length === 1 ? "" : "s"}` : "signed in" });
}

async function accessToken(): Promise<string> {
  const c = await getLinkedinConfig();
  if (!c.accessToken) throw new Error("LinkedIn is not connected. Connect it in Settings → Connections.");
  if (!c.expiresAt || Date.parse(c.expiresAt) > Date.now()) return c.accessToken;
  if (!c.refreshToken || (c.refreshExpiresAt && Date.parse(c.refreshExpiresAt) < Date.now())) throw new Error("The LinkedIn sign-in expired. Reconnect LinkedIn in Settings → Connections.");
  const t = await tokenCall({ grant_type: "refresh_token", refresh_token: c.refreshToken });
  await saveLinkedinConfig({ accessToken: t.access_token, expiresAt: later(t.expires_in), ...(t.refresh_token ? { refreshToken: t.refresh_token, refreshExpiresAt: later(t.refresh_token_expires_in) } : {}) });
  return t.access_token;
}

async function li<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<{ data: T; headers: Headers }> {
  const { json, headers, ...rest } = init;
  const r = await fetch(`https://api.linkedin.com/rest/${path}`, {
    ...rest, cache: "no-store",
    headers: { Authorization: `Bearer ${await accessToken()}`, "Linkedin-Version": VERSION(), "X-Restli-Protocol-Version": "2.0.0", ...(json !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  const text = await r.text();
  let data: unknown = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!r.ok) {
    const msg = (data as { message?: string } | null)?.message ?? String(text).slice(0, 200);
    throw new Error(`LinkedIn ${r.status}: ${msg}${r.status === 403 ? " (check that the app has the Community Management API and you are an admin of the page)" : ""}`);
  }
  return { data: data as T, headers: r.headers };
}

export type LinkedinOrg = { id: string; name: string; vanity: string | null };
/** Company pages the signed-in member administers. */
export async function linkedinOrganizations(): Promise<LinkedinOrg[]> {
  const { data } = await li<{ elements?: { organization?: string }[] }>("organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED&count=100");
  const ids = [...new Set((data.elements ?? []).map((e) => e.organization?.split(":").pop()).filter((x): x is string => !!x))];
  const out: LinkedinOrg[] = [];
  for (const id of ids) {
    try { const { data: o } = await li<{ localizedName?: string; vanityName?: string }>(`organizations/${id}`); out.push({ id, name: o.localizedName ?? id, vanity: o.vanityName ?? null }); }
    catch { out.push({ id, name: `Page ${id}`, vanity: null }); }
  }
  return out;
}

export async function linkedinFollowers(orgId: string): Promise<number | null> {
  const { data } = await li<{ firstDegreeSize?: number }>(`networkSizes/${encodeURIComponent(`urn:li:organization:${orgId}`)}?edgeType=COMPANY_FOLLOWED_BY_MEMBER`);
  return typeof data.firstDegreeSize === "number" ? data.firstDegreeSize : null;
}

/** Daily totals for the page's posts (LinkedIn keeps the last 12 months). */
export async function linkedinDailyStats(orgId: string, start: Date, end: Date) {
  const urn = encodeURIComponent(`urn:li:organization:${orgId}`);
  const { data } = await li<{ elements?: { timeRange?: { start: number }; totalShareStatistics?: Record<string, number> }[] }>(
    `organizationalEntityShareStatistics?q=organizationalEntity&organizationalEntity=${urn}&timeIntervals=(timeRange:(start:${start.getTime()},end:${end.getTime()}),timeGranularityType:DAY)`);
  return (data.elements ?? []).filter((e) => e.timeRange?.start).map((e) => {
    const s = e.totalShareStatistics ?? {};
    return { date: new Date(e.timeRange!.start).toISOString().slice(0, 10), impressions: s.impressionCount ?? 0, uniqueImpressions: s.uniqueImpressionsCount ?? 0, clicks: s.clickCount ?? 0, likes: s.likeCount ?? 0, comments: s.commentCount ?? 0, shares: s.shareCount ?? 0, engagement: s.engagement ?? 0 };
  });
}

/** Little Text Format: escape reserved characters; #word becomes a real hashtag. */
export function linkedinText(text: string): string {
  const esc = (t: string) => t.replace(/[\\|{}@[\]()<>*_~#]/g, (m) => `\\${m}`);
  let out = "", last = 0;
  for (const m of text.matchAll(/#([\p{L}\p{N}_]+)/gu)) {
    out += esc(text.slice(last, m.index)) + `{hashtag|\\#|${m[1]}}`;
    last = m.index + m[0].length;
  }
  return out + esc(text.slice(last));
}

/** Publishes a company-page post (text, plus a link card or one image). Returns the post URN. */
export async function publishToLinkedin(orgId: string, post: { text: string; link?: string | null; imageUrl?: string | null; title?: string | null }): Promise<string> {
  const author = `urn:li:organization:${orgId}`;
  let content: Record<string, unknown> | undefined;
  if (post.imageUrl) {
    const { data } = await li<{ value: { uploadUrl: string; image: string } }>("images?action=initializeUpload", { method: "POST", json: { initializeUploadRequest: { owner: author } } });
    const img = await safeFetch(post.imageUrl, { cache: "no-store" });
    if (!img.ok) throw new Error(`Could not download the image (${img.status}).`);
    const bytes = Buffer.from(await img.arrayBuffer());
    if (bytes.length > 20 * 1024 * 1024) throw new Error("Image is over 20 MB.");
    const up = await fetch(data.value.uploadUrl, { method: "PUT", headers: { Authorization: `Bearer ${await accessToken()}` }, body: bytes });
    if (!up.ok) throw new Error(`LinkedIn image upload failed (${up.status}).`);
    content = { media: { id: data.value.image } };
  } else if (post.link) {
    content = { article: { source: post.link, title: (post.title || post.link.replace(/^https?:\/\//, "")).slice(0, 200) } };
  }
  const { headers } = await li<unknown>("posts", { method: "POST", json: {
    author, commentary: linkedinText(post.text).slice(0, 3000), visibility: "PUBLIC",
    distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
    lifecycleState: "PUBLISHED", isReshareDisabledByAuthor: false, ...(content ? { content } : {}),
  } });
  return headers.get("x-restli-id") ?? headers.get("x-linkedin-id") ?? "posted";
}
