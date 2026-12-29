import { getIntegration } from "../settings";
import { jsonFetch } from "./http";
import type { MetaApi } from "../meta-publish";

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
  date_stop?: string;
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

const AWARENESS = new Set(["OUTCOME_AWARENESS", "BRAND_AWARENESS", "REACH"]);
/** Daily numbers of the campaigns that only buy views. They are not meant to bring clicks or leads, so alerts don't judge them on either. */
export async function metaAwarenessDaily(adAccountId: string, since: string, until: string) {
  const ids = (await mgetAll<{ id: string; objective?: string }>(`${actId(adAccountId)}/campaigns`, { fields: "id,objective", limit: "500" })).filter((c) => AWARENESS.has(c.objective ?? "")).map((c) => c.id);
  if (!ids.length) return [];
  const rows = await mgetAll<InsightRow>(`${actId(adAccountId)}/insights`, {
    level: "campaign", fields: `campaign_id,${FIELDS}`, time_range: JSON.stringify({ since, until }), time_increment: "1", limit: "500",
    filtering: JSON.stringify([{ field: "campaign.id", operator: "IN", value: ids }]),
  });
  return rows.map((r) => ({ date: r.date_start, ...normalize(r) }));
}

/** Which campaign each ad set and ad belongs to, so an order tagged with an ad or ad set id finds its campaign. */
export async function metaCampaignOfAds(adAccountId: string): Promise<Record<string, string>> {
  type Row = { id: string; campaign_id: string };
  const p = { fields: "id,campaign_id", limit: "500" };
  const [sets, ads] = await Promise.all([mgetAll<Row>(`${actId(adAccountId)}/adsets`, p), mgetAll<Row>(`${actId(adAccountId)}/ads`, p)]);
  return Object.fromEntries([...sets, ...ads].map((r) => [r.id, r.campaign_id]));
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

/** Calls for posting as one Page and its Instagram account (steps: lib/meta-publish.ts). The token goes in a header, never in an address. */
export async function metaPostingApi(pageId: string | null): Promise<MetaApi> {
  const token = pageId ? await pageToken(pageId) : await metaToken();
  const auth = { Authorization: `Bearer ${token}` };
  return {
    get: (path, params = {}) => jsonFetch("meta", `${graph()}/${path}?${new URLSearchParams(params)}`, { headers: auth, signal: AbortSignal.timeout(30000) }),
    post: (path, params) => jsonFetch("meta", `${graph()}/${path}`, { method: "POST", headers: auth, body: new URLSearchParams(params), signal: AbortSignal.timeout(90000) }),
    upload: (uploadUrl, fileUrl) => jsonFetch("meta", uploadUrl, { method: "POST", headers: { Authorization: `OAuth ${token}`, file_url: fileUrl }, signal: AbortSignal.timeout(240000) }),
    thumbnail: (videoId, picture) => {
      const body = new FormData();
      body.set("is_preferred", "true");
      body.set("source", new Blob([new Uint8Array(picture)], { type: "image/jpeg" }), "cover.jpg");
      return jsonFetch("meta", `${graph()}/${videoId}/thumbnails`, { method: "POST", headers: auth, body, signal: AbortSignal.timeout(60000) });
    },
  };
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

const FORM_LEADS = ["onsite_conversion.lead_grouped"], SITE_LEADS = ["offsite_conversion.fb_pixel_lead"];
const PAGE_VIEWS = ["omni_landing_page_view", "landing_page_view"];
const CARTS = ["omni_add_to_cart", "add_to_cart", "offsite_conversion.fb_pixel_add_to_cart"];
const CHECKOUTS = ["omni_initiated_checkout", "initiate_checkout", "offsite_conversion.fb_pixel_initiate_checkout"];
const LEVEL_FIELDS = `${FIELDS},reach,outbound_clicks,video_thruplay_watched_actions,video_p50_watched_actions,video_p100_watched_actions,video_avg_time_watched_actions`;
type LevelInsight = InsightRow & {
  ad_id?: string; ad_name?: string; adset_id?: string; adset_name?: string; reach?: string; outbound_clicks?: Action[];
  video_thruplay_watched_actions?: Action[]; video_p50_watched_actions?: Action[]; video_p100_watched_actions?: Action[]; video_avg_time_watched_actions?: Action[];
  quality_ranking?: string; engagement_rate_ranking?: string; conversion_rate_ranking?: string;
};
/** Full-funnel results for the account, or by campaign, ad set or ad, for exact dates. `every` splits them into periods of that many days; `date` is each period's last day. */
export async function metaLevelInsights(adAccountId: string, level: "account" | "campaign" | "adset" | "ad", since: string, until: string, every?: number) {
  const names = { account: "", campaign: "campaign_id,campaign_name,", adset: "campaign_id,campaign_name,adset_id,adset_name,", ad: "campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name," }[level];
  const load = (extra = "") => mgetAll<LevelInsight>(`${actId(adAccountId)}/insights`, { level, fields: `${names}${LEVEL_FIELDS}${extra}`, time_range: JSON.stringify({ since, until }), limit: every ? "500" : "200", ...(every ? { time_increment: String(every) } : {}) });
  // Meta's rankings are a bonus: without them the numbers still load.
  const rows = level === "ad" && !every ? await load(",quality_ranking,engagement_rate_ranking,conversion_rate_ranking").catch(() => load()) : await load();
  const first = (a?: Action[]) => Number(a?.[0]?.value ?? 0) || 0;
  return rows.map((r) => {
    const id = { account: "account", campaign: r.campaign_id, adset: r.adset_id, ad: r.ad_id }[level] ?? "";
    const videoPlays = pick(r.actions, ["video_view"]);
    return {
      id, name: { account: "Account", campaign: r.campaign_name, adset: r.adset_name, ad: r.ad_name }[level] ?? id, date: r.date_stop ?? r.date_start ?? until, campaignId: r.campaign_id ?? "", campaign: r.campaign_name ?? "", adsetId: r.adset_id ?? "", adset: r.adset_name ?? "",
      ...normalize(r), clicks: Number(r.inline_link_clicks ?? 0), reach: r.reach === undefined ? null : Number(r.reach), outbound: first(r.outbound_clicks), lpv: pick(r.actions, PAGE_VIEWS),
      videoPlays, videoImpressions: 0, thruplays: first(r.video_thruplay_watched_actions), p50: first(r.video_p50_watched_actions), p100: first(r.video_p100_watched_actions), watchSeconds: first(r.video_avg_time_watched_actions) * videoPlays,
      formLeads: pick(r.actions, FORM_LEADS), siteLeads: pick(r.actions, SITE_LEADS),
      carts: pick(r.actions, CARTS), cartValue: pick(r.action_values, CARTS), checkouts: pick(r.actions, CHECKOUTS), checkoutValue: pick(r.action_values, CHECKOUTS), crmLeads: 0, qualified: 0, won: 0, wonValue: 0, // filled in from the CRM (lib/lead-quality.ts)
      rankings: { quality: r.quality_ranking, engagement: r.engagement_rate_ranking, conversion: r.conversion_rate_ranking },
    };
  });
}

/**
 * Reads several objects by id. Uses batch requests (50 per call), because Graph v26 removed `?ids=`. Every object gets its own answer, so one
 * Meta won't share does not affect the rest. Objects that fail are tried again with the next, simpler `fields`. If batching itself is refused,
 * the first 50 are read one by one. `problem` is Meta's reason for the first failure.
 */
export async function metaObjects<T>(ids: string[], ...fields: string[]): Promise<{ found: Record<string, T>; problem: string | null }> {
  const found: Record<string, T> = {};
  let problem: string | null = null;
  if (!ids.length) return { found, problem };
  const token = await metaToken();
  const note = (m?: string) => { problem ??= (m || "Meta did not answer in time").replace(/^\[meta\] \d+: /, "").replace(/EAA\w+/g, "[hidden]").slice(0, 200); };
  const why = (e: unknown) => note(e instanceof Error ? e.message : undefined);
  const readGroup = async (group: string[], f: string) => {
    const res = await mpost<({ code: number; body?: string } | null)[]>("", { include_headers: "false", batch: JSON.stringify(group.map((id) => ({ method: "GET", relative_url: `${id}?fields=${encodeURIComponent(f)}` }))) }, token);
    if (!Array.isArray(res)) throw new Error("Batch request refused");
    group.forEach((id, i) => {
      let body: (T & { error?: { message?: string } }) | null = null;
      try { body = JSON.parse(res[i]?.body ?? "null"); } catch { /* counted as missing */ }
      if (res[i]?.code === 200 && body && !body.error) found[id] = body; else note(body?.error?.message);
    });
  };
  const readOne = async (id: string) => { for (const f of fields) { try { found[id] = await mget<T>(id, { fields: f }, token); return true; } catch (e) { why(e); } } return false; };
  try {
    for (const f of fields) {
      const left = ids.filter((id) => !found[id]), groups: string[][] = [];
      for (let i = 0; i < left.length; i += 50) groups.push(left.slice(i, i + 50));
      await Promise.all(groups.map((g) => readGroup(g, f)));
    }
  } catch (e) {
    why(e);
    // The first one shows whether single reads work at all, so a full refusal does not cost 50 more calls.
    const [first, ...rest] = ids.filter((id) => !found[id]).slice(0, 50);
    if (first && await readOne(first)) for (let i = 0; i < rest.length; i += 10) await Promise.all(rest.slice(i, i + 10).map(readOne));
  }
  return { found, problem };
}

/** Raw Graph calls for the paid write actions (lib/ad-actions.ts). Every change there is logged and can be undone. */
export const metaGet = <T,>(path: string, params: Record<string, string> = {}) => mget<T>(path, params);
export const metaPost = async <T,>(path: string, params: Record<string, string>) => mpost<T>(path, params, await metaToken());
