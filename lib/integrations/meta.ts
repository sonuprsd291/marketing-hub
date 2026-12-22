import { getIntegration } from "../settings";
import { jsonFetch } from "./http";

const graph = () => `https://graph.facebook.com/${process.env.META_API_VERSION || "v26.0"}`;

export async function metaToken(): Promise<string> {
  const integ = await getIntegration("meta");
  const token = integ?.accessToken || process.env.META_ACCESS_TOKEN;
  if (!token) throw new Error("Meta is not connected. Add a system user token in Settings.");
  return token;
}

async function mget<T>(path: string, params: Record<string, string> = {}, token?: string) {
  const qs = new URLSearchParams({ ...params, access_token: token ?? (await metaToken()) });
  return jsonFetch<T>("meta", `${graph()}/${path}?${qs}`);
}

async function mpost<T>(path: string, params: Record<string, string>, token: string) {
  return jsonFetch<T>("meta", `${graph()}/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ...params, access_token: token }),
  });
}

/** Follow Graph API cursor pagination. */
async function mgetAll<T>(path: string, params: Record<string, string>): Promise<T[]> {
  const out: T[] = [];
  let res = await mget<{ data: T[]; paging?: { next?: string } }>(path, params);
  out.push(...res.data);
  while (res.paging?.next) {
    res = await jsonFetch("meta", res.paging.next);
    out.push(...res.data);
  }
  return out;
}

export const actId = (id: string) => (id.startsWith("act_") ? id : `act_${id}`);

type Action = { action_type: string; value: string };
type InsightRow = {
  date_start: string;
  spend?: string;
  impressions?: string;
  clicks?: string;
  inline_link_clicks?: string;
  actions?: Action[];
  action_values?: Action[];
  campaign_id?: string;
  campaign_name?: string;
};

// First match wins so the same lead is not counted twice.
const LEAD_TYPES = ["lead", "onsite_conversion.lead_grouped", "offsite_conversion.fb_pixel_lead", "onsite_web_lead"];
const PURCHASE_TYPES = ["omni_purchase", "purchase", "offsite_conversion.fb_pixel_purchase"];

function pick(actions: Action[] | undefined, types: string[]) {
  if (!actions) return 0;
  for (const t of types) {
    const a = actions.find((x) => x.action_type === t);
    if (a) return Number(a.value) || 0;
  }
  return 0;
}

function normalize(r: InsightRow) {
  return {
    spend: Number(r.spend ?? 0),
    impressions: Number(r.impressions ?? 0),
    clicks: Number(r.inline_link_clicks ?? r.clicks ?? 0),
    leads: pick(r.actions, LEAD_TYPES),
    purchases: pick(r.actions, PURCHASE_TYPES),
    revenue: pick(r.action_values, PURCHASE_TYPES),
  };
}

const FIELDS = "spend,impressions,clicks,inline_link_clicks,actions,action_values";

export async function metaDailyInsights(adAccountId: string, since: string, until: string) {
  const rows = await mgetAll<InsightRow>(`${actId(adAccountId)}/insights`, {
    level: "account",
    fields: FIELDS,
    time_range: JSON.stringify({ since, until }),
    time_increment: "1",
    limit: "500",
  });
  return rows.map((r) => ({ date: r.date_start, ...normalize(r) }));
}

export async function metaCampaignInsights(adAccountId: string, since: string, until: string) {
  const [rows, campaigns] = await Promise.all([
    mgetAll<InsightRow>(`${actId(adAccountId)}/insights`, {
      level: "campaign",
      fields: `campaign_id,campaign_name,${FIELDS}`,
      time_range: JSON.stringify({ since, until }),
      limit: "500",
    }),
    mgetAll<{ id: string; effective_status: string }>(`${actId(adAccountId)}/campaigns`, {
      fields: "id,effective_status",
      limit: "500",
    }),
  ]);
  const status = new Map(campaigns.map((c) => [c.id, c.effective_status]));
  return rows.map((r) => ({
    campaignId: r.campaign_id!,
    name: r.campaign_name ?? r.campaign_id!,
    status: status.get(r.campaign_id!) ?? null,
    ...normalize(r),
  }));
}

// ─── Asset discovery (Settings helper) ──────────────────
export async function metaListAdAccounts() {
  return mgetAll<{ id: string; account_id: string; name: string; currency: string }>("me/adaccounts", {
    fields: "id,account_id,name,currency",
    limit: "200",
  });
}

export async function metaListPages() {
  return mgetAll<{ id: string; name: string; instagram_business_account?: { id: string; username?: string } }>(
    "me/accounts",
    { fields: "id,name,instagram_business_account{id,username}", limit: "200" },
  );
}

export async function metaMe() {
  return mget<{ id: string; name: string }>("me", { fields: "id,name" });
}

// ─── Publishing ─────────────────────────────────────────
export async function pageToken(pageId: string) {
  const res = await mget<{ access_token?: string }>(pageId, { fields: "access_token" });
  return res.access_token ?? (await metaToken());
}

export async function publishToFacebook(pageId: string, post: { message: string; link?: string | null; imageUrl?: string | null }) {
  const token = await pageToken(pageId);
  if (post.imageUrl) {
    const caption = post.link ? `${post.message}\n\n${post.link}` : post.message;
    const res = await mpost<{ id: string; post_id?: string }>(`${pageId}/photos`, { url: post.imageUrl, caption }, token);
    return res.post_id ?? res.id;
  }
  const params: Record<string, string> = { message: post.message };
  if (post.link) params.link = post.link;
  const res = await mpost<{ id: string }>(`${pageId}/feed`, params, token);
  return res.id;
}

export async function publishToInstagram(
  igUserId: string,
  pageId: string | null,
  post: { caption: string; imageUrl: string },
) {
  const token = pageId ? await pageToken(pageId) : await metaToken();
  const container = await mpost<{ id: string }>(
    `${igUserId}/media`,
    { image_url: post.imageUrl, caption: post.caption },
    token,
  );
  // Image containers are usually ready immediately; poll briefly just in case.
  for (let i = 0; i < 10; i++) {
    const s = await mget<{ status_code?: string }>(container.id, { fields: "status_code" }, token);
    if (!s.status_code || s.status_code === "FINISHED") break;
    if (s.status_code === "ERROR") throw new Error("Instagram rejected the media (check image URL/format)");
    await new Promise((r) => setTimeout(r, 2000));
  }
  const res = await mpost<{ id: string }>(`${igUserId}/media_publish`, { creation_id: container.id }, token);
  return res.id;
}

// ─── Post engagement ────────────────────────────────────
export type PostEngagement = { reach: number | null; likes: number; comments: number; shares: number };

/** Likes, comments and (when the token allows) reach for one published post. Reach is null without read_insights. */
export async function metaPostEngagement(platform: "facebook" | "instagram", postId: string, pageId: string | null): Promise<PostEngagement> {
  const token = pageId ? await pageToken(pageId) : await metaToken();
  const tryReach = async (path: string, metric: string) => {
    try {
      const r = await mget<{ data?: { values?: { value: number }[] }[] }>(`${path}/insights`, { metric }, token);
      return r.data?.[0]?.values?.[0]?.value ?? null;
    } catch { return null; }
  };
  if (platform === "facebook") {
    const r = await mget<{ likes?: { summary?: { total_count?: number } }; comments?: { summary?: { total_count?: number } }; shares?: { count?: number } }>(
      postId, { fields: "likes.summary(true).limit(0),comments.summary(true).limit(0),shares" }, token);
    return { likes: r.likes?.summary?.total_count ?? 0, comments: r.comments?.summary?.total_count ?? 0, shares: r.shares?.count ?? 0, reach: await tryReach(postId, "post_impressions_unique") };
  }
  const r = await mget<{ like_count?: number; comments_count?: number }>(postId, { fields: "like_count,comments_count" }, token);
  return { likes: r.like_count ?? 0, comments: r.comments_count ?? 0, shares: 0, reach: await tryReach(postId, "reach") };
}

/** Ad-level delivery for spotting tired ads (frequency and click-through by ad). */
export async function metaAdInsights(adAccountId: string, since: string, until: string) {
  const rows = await mgetAll<InsightRow & { ad_id?: string; ad_name?: string; adset_id?: string; frequency?: string }>(`${actId(adAccountId)}/insights`, {
    level: "ad", fields: `ad_id,ad_name,adset_id,campaign_name,frequency,${FIELDS}`, time_range: JSON.stringify({ since, until }), limit: "500",
  });
  return rows.map((r) => ({ id: r.ad_id ?? "", name: r.ad_name ?? r.ad_id ?? "Ad", adsetId: r.adset_id ?? "", campaign: r.campaign_name ?? "", frequency: Number(r.frequency ?? 0), ...normalize(r) }));
}

/** Results by ad set or by ad for exact dates. videoPlays = plays of 3 seconds or more. */
export async function metaLevelInsights(adAccountId: string, level: "adset" | "ad", since: string, until: string) {
  const rows = await mgetAll<InsightRow & { ad_id?: string; ad_name?: string; adset_id?: string; adset_name?: string; frequency?: string }>(`${actId(adAccountId)}/insights`, {
    level, fields: `${level === "ad" ? "ad_id,ad_name," : ""}adset_id,adset_name,campaign_id,campaign_name,frequency,${FIELDS}`, time_range: JSON.stringify({ since, until }), limit: "500",
  });
  return rows.map((r) => {
    const id = (level === "ad" ? r.ad_id : r.adset_id) ?? "";
    return { id, name: (level === "ad" ? r.ad_name : r.adset_name) ?? id, campaignId: r.campaign_id ?? "", campaign: r.campaign_name ?? "", adsetId: r.adset_id ?? "", adset: r.adset_name ?? "", frequency: Number(r.frequency ?? 0), videoPlays: pick(r.actions, ["video_view"]), ...normalize(r) };
  });
}

/** Reads several objects by id (Meta allows 50 per request). */
export async function metaObjects<T>(ids: string[], fields: string): Promise<Record<string, T>> {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 50) chunks.push(ids.slice(i, i + 50));
  return Object.assign({}, ...(await Promise.all(chunks.map((c) => mget<Record<string, T>>("", { ids: c.join(","), fields })))));
}

/** Raw Graph calls for the paid write actions (lib/ad-actions.ts). Every change there is logged and can be undone. */
export const metaGet = <T,>(path: string, params: Record<string, string> = {}) => mget<T>(path, params);
export const metaPost = async <T,>(path: string, params: Record<string, string>) => mpost<T>(path, params, await metaToken());
