import "server-only";
import { and, eq, gte, sql } from "drizzle-orm";
import { db, clients, socialMedia, type Client, type MediaFormat } from "./db";
import { metaToken, pageToken } from "./integrations/meta";
import { jsonFetch } from "./integrations/http";
import { offers } from "./client-services";

/*
 * Pulls every recent post on the client's Instagram and Facebook accounts (not only posts made in the Hub)
 * with its results, so ideas and scripts can learn from what actually worked.
 */

const V = () => process.env.META_API_VERSION || "v26.0";
const get = <T,>(path: string, params: Record<string, string>, token: string) =>
  jsonFetch<T>("meta-social", `https://graph.facebook.com/${V()}/${path}?${new URLSearchParams(params)}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null);

type Row = typeof socialMedia.$inferInsert;
type Insight = { name: string; values?: { value: unknown }[]; total_value?: { value: unknown } };
const metric = (data: Insight[] | undefined, name: string) => { const r = data?.find((x) => x.name === name); return n(r?.total_value?.value ?? r?.values?.[0]?.value); };

export function igFormat(mediaType: string, product: string | undefined): MediaFormat {
  if (product === "REELS") return "reel";
  if (product === "STORY") return "story";
  if (mediaType === "CAROUSEL_ALBUM") return "carousel";
  if (mediaType === "VIDEO") return "video";
  return "image";
}

async function instagram(c: Client, token: string): Promise<Row[]> {
  const list = await get<{ data: { id: string; caption?: string; media_type: string; media_product_type?: string; timestamp: string; permalink?: string; like_count?: number; comments_count?: number }[] }>(
    `${c.instagramAccountId}/media`, { fields: "id,caption,media_type,media_product_type,timestamp,permalink,like_count,comments_count", limit: "50" }, token);
  const rows: Row[] = [];
  for (const m of list.data ?? []) {
    const format = igFormat(m.media_type, m.media_product_type);
    let ins: Insight[] | undefined;
    // Older posts or some formats reject a metric; fall back to a smaller set rather than losing the post.
    for (const metrics of [format === "reel" ? "views,reach,saved,shares,ig_reels_avg_watch_time" : "views,reach,saved,shares", "reach,saved,shares", "reach"]) {
      try { ins = (await get<{ data: Insight[] }>(`${m.id}/insights`, { metric: metrics }, token)).data; break; } catch { /* try next */ }
    }
    rows.push({ clientId: c.id, platform: "instagram", mediaId: m.id, format, caption: (m.caption ?? "").slice(0, 2200), permalink: m.permalink ?? null, postedAt: new Date(m.timestamp),
      views: metric(ins, "views"), reach: metric(ins, "reach"), likes: m.like_count ?? 0, comments: m.comments_count ?? 0, shares: metric(ins, "shares"), saves: metric(ins, "saved"), watchTimeMs: metric(ins, "ig_reels_avg_watch_time"), fetchedAt: new Date() });
  }
  return rows;
}

async function facebook(c: Client, token: string): Promise<Row[]> {
  type FbPost = { id: string; message?: string; created_time: string; permalink_url?: string; shares?: { count?: number }; reactions?: { summary?: { total_count?: number } }; comments?: { summary?: { total_count?: number } }; attachments?: { data?: { media_type?: string; type?: string }[] } };
  const params = { fields: "id,message,created_time,permalink_url,shares,reactions.summary(true).limit(0),comments.summary(true).limit(0),attachments{media_type,type}", limit: "50" };
  // published_posts works with pages_read_engagement; /posts also needs pages_read_user_content.
  let list: { data: FbPost[] };
  try { list = await get<{ data: FbPost[] }>(`${c.facebookPageId}/published_posts`, params, token); }
  catch (e) {
    try { list = await get<{ data: FbPost[] }>(`${c.facebookPageId}/posts`, params, token); }
    catch { throw new Error(/pages_read_user_content|#10\b/.test(String(e)) ? "Facebook posts need the pages_read_user_content permission on the Meta token (Instagram results are not affected)." : e instanceof Error ? e.message : String(e)); }
  }
  const rows: Row[] = [];
  for (const p of list.data ?? []) {
    const a = p.attachments?.data?.[0], t = `${a?.media_type ?? ""} ${a?.type ?? ""}`.toLowerCase();
    const format: MediaFormat = /reel/.test(t) ? "reel" : /video/.test(t) ? "video" : /album|carousel/.test(t) ? "carousel" : /photo|image/.test(t) ? "image" : "text";
    let views: number | null = null;
    try { views = metric((await get<{ data: Insight[] }>(`${p.id}/insights`, { metric: "post_media_view" }, token)).data, "post_media_view"); } catch { /* not available for every post */ }
    rows.push({ clientId: c.id, platform: "facebook", mediaId: p.id, format, caption: (p.message ?? "").slice(0, 2200), permalink: p.permalink_url ?? null, postedAt: new Date(p.created_time),
      views, reach: null, likes: p.reactions?.summary?.total_count ?? 0, comments: p.comments?.summary?.total_count ?? 0, shares: p.shares?.count ?? 0, saves: null, watchTimeMs: null, fetchedAt: new Date() });
  }
  return rows;
}

/** Refreshes one client's last ~50 posts per platform. Returns how many posts were saved and any per-platform errors. */
export async function syncSocialMedia(c: Client) {
  const errors: string[] = [];
  let saved = 0;
  if (!offers(c, "social") || (!c.instagramAccountId && !c.facebookPageId)) return { saved, errors };
  const agency = await metaToken();
  const token = c.facebookPageId ? await pageToken(c.facebookPageId).catch(() => agency) : agency;
  for (const [name, run, on] of [["Instagram", instagram, !!c.instagramAccountId && /^\d+$/.test(c.instagramAccountId)], ["Facebook", facebook, !!c.facebookPageId && /^\d+$/.test(c.facebookPageId)]] as const) {
    if (!on) continue;
    try {
      const rows = await run(c, token);
      for (const r of rows) {
        await db.insert(socialMedia).values(r).onConflictDoUpdate({ target: [socialMedia.clientId, socialMedia.platform, socialMedia.mediaId], set: { caption: r.caption, permalink: r.permalink, format: r.format, views: r.views, reach: r.reach, likes: r.likes, comments: r.comments, shares: r.shares, saves: r.saves, watchTimeMs: r.watchTimeMs, fetchedAt: r.fetchedAt } });
        saved++;
      }
    } catch (e) { errors.push(`${name}: ${e instanceof Error ? e.message.slice(0, 160) : "failed"}`); }
  }
  return { saved, errors };
}

/** Daily: every active social client. */
export async function syncAllSocialMedia() {
  const list = await db.select().from(clients).where(eq(clients.active, true));
  const errors: string[] = [];
  let saved = 0;
  for (const c of list) { const r = await syncSocialMedia(c).catch((e) => ({ saved: 0, errors: [String(e)] })); saved += r.saved; errors.push(...r.errors.map((x) => `${c.name} ${x}`)); }
  return { saved, errors };
}

export const recentMedia = (clientId: string, days = 120) =>
  db.select().from(socialMedia).where(and(eq(socialMedia.clientId, clientId), gte(socialMedia.postedAt, sql`now() - make_interval(days => ${days})`))).orderBy(socialMedia.postedAt);
