import "server-only";
import { and, desc, eq, gt } from "drizzle-orm";
import { db, keywordStats, type Client } from "./db";
import { getSetting, setSetting } from "./settings";
import { metaToken, pageToken } from "./integrations/meta";
import { jsonFetch } from "./integrations/http";
import { getYoutubeKey } from "./service-config";
import { recentMedia } from "./social-media-sync";
import { whatWorksText, median } from "./social-insights-math";
import { parseIcs, upcomingDays, risingQueries, parseRss } from "./social-trends-math";

/*
 * Signals for weekly social ideas: the client's own best posts, competitor accounts that beat their usual results,
 * rising YouTube videos and Google searches, upcoming Indian festivals and days, and recent industry news.
 * Every source is optional; a failing source is reported, not fatal.
 */

export type SocialTrendSettings = { competitors: string[]; keywords: string[]; weekly: boolean; perWeek: number };
const key = (id: string) => `social_trends:${id}`;
export async function getTrendSettings(clientId: string): Promise<SocialTrendSettings> {
  try { const v = JSON.parse((await getSetting(key(clientId))) ?? "{}"); return { competitors: Array.isArray(v.competitors) ? v.competitors : [], keywords: Array.isArray(v.keywords) ? v.keywords : [], weekly: v.weekly === true, perWeek: Number(v.perWeek) || 6 }; }
  catch { return { competitors: [], keywords: [], weekly: false, perWeek: 6 }; }
}
export const saveTrendSettings = (clientId: string, s: SocialTrendSettings) => setSetting(key(clientId), JSON.stringify(s));

const V = () => process.env.META_API_VERSION || "v26.0";
const timeout = (ms: number) => AbortSignal.timeout(ms);

/** Competitor posts that did at least twice their own account's usual engagement in the last 45 days. */
async function competitors(c: Client, handles: string[]) {
  if (!handles.length) return "";
  if (!c.instagramAccountId) return "(Competitors need the client's Instagram account linked.)";
  const token = c.facebookPageId ? await pageToken(c.facebookPageId).catch(() => metaToken()) : await metaToken();
  const since = Date.now() - 45 * 86400000, out: string[] = [];
  for (const h of handles.slice(0, 10)) {
    try {
      const r = await jsonFetch<{ business_discovery?: { username: string; followers_count?: number; media?: { data: { caption?: string; like_count?: number; comments_count?: number; media_product_type?: string; media_type?: string; timestamp: string; permalink?: string }[] } } }>("meta-social",
        `https://graph.facebook.com/${V()}/${c.instagramAccountId}?${new URLSearchParams({ fields: `business_discovery.username(${h}){username,followers_count,media.limit(30){caption,like_count,comments_count,media_product_type,media_type,timestamp,permalink}}` })}`,
        { headers: { Authorization: `Bearer ${token}` }, signal: timeout(15000) });
      const media = r.business_discovery?.media?.data ?? [];
      const eng = (m: (typeof media)[number]) => (m.like_count ?? 0) + 2 * (m.comments_count ?? 0);
      const med = median(media.map(eng)) || 1;
      const hits = media.filter((m) => Date.parse(m.timestamp) >= since && eng(m) >= 2 * med).sort((a, b) => eng(b) - eng(a)).slice(0, 3);
      for (const m of hits) out.push(`- @${h} ${m.media_product_type === "REELS" ? "Reel" : m.media_type === "CAROUSEL_ALBUM" ? "Carousel" : "Post"}, ${Math.round(eng(m) / med * 10) / 10}× their usual: “${(m.caption ?? "").split("\n")[0].slice(0, 140)}”`);
    } catch (e) { out.push(`- @${h}: could not read (${e instanceof Error ? e.message.slice(0, 80) : "error"}). It must be a public Business or Creator account.`); }
  }
  return out.join("\n");
}

/** Most-viewed YouTube videos in India from the last 14 days for the niche keywords. */
async function youtube(keywords: string[]) {
  const apiKey = await getYoutubeKey();
  if (!apiKey || !keywords.length) return "";
  const after = new Date(Date.now() - 14 * 86400000).toISOString(), out: string[] = [];
  for (const k of keywords.slice(0, 3)) {
    try {
      const s = await jsonFetch<{ items?: { id: { videoId: string }; snippet: { title: string; channelTitle: string } }[] }>("youtube", `https://www.googleapis.com/youtube/v3/search?${new URLSearchParams({ part: "snippet", q: k, type: "video", order: "viewCount", regionCode: "IN", relevanceLanguage: "en", publishedAfter: after, maxResults: "5", key: apiKey })}`, { signal: timeout(12000) });
      const ids = (s.items ?? []).map((i) => i.id.videoId).join(",");
      if (!ids) continue;
      const v = await jsonFetch<{ items?: { id: string; snippet: { title: string; channelTitle: string }; statistics?: { viewCount?: string } }[] }>("youtube", `https://www.googleapis.com/youtube/v3/videos?${new URLSearchParams({ part: "snippet,statistics", id: ids, key: apiKey })}`, { signal: timeout(12000) });
      for (const i of v.items ?? []) out.push(`- “${i.snippet.title}” (${i.snippet.channelTitle}, ${Number(i.statistics?.viewCount ?? 0).toLocaleString("en-IN")} views) [${k}]`);
    } catch (e) { out.push(`- YouTube “${k}”: ${e instanceof Error ? e.message.replace(/key=[^&\s]+/g, "key=***").slice(0, 100) : "failed"}`); }
  }
  return out.join("\n");
}

/** Indian holidays (Google's public calendar) plus fixed awareness days in the next 45 days. */
async function festivals(now = new Date()) {
  let ics = "";
  try {
    const res = await fetch("https://calendar.google.com/calendar/ical/en.indian%23holiday%40group.v.calendar.google.com/public/basic.ics", { signal: timeout(12000) });
    if (res.ok) ics = await res.text();
  } catch { /* fixed days still work */ }
  return upcomingDays(parseIcs(ics), now, 45).map((d) => `- ${d.date}: ${d.name}`).join("\n");
}

/** Google News headlines (India, English) from the last 3 days for the niche keywords. */
async function news(keywords: string[]) {
  const out: string[] = [];
  for (const k of keywords.slice(0, 3)) {
    try {
      const res = await fetch(`https://news.google.com/rss/search?${new URLSearchParams({ q: `${k} when:3d`, hl: "en-IN", gl: "IN", ceid: "IN:en" })}`, { signal: timeout(12000) });
      if (!res.ok) continue;
      for (const it of parseRss(await res.text()).slice(0, 4)) out.push(`- ${it.title} (${it.source || "news"}) [${k}]`);
    } catch { /* skip */ }
  }
  return out.join("\n");
}

/** Client's own rising and question-style Google searches from Search Console. */
async function searches(c: Client) {
  if (!c.gscSiteUrl) return "";
  const rows = await db.select().from(keywordStats).where(and(eq(keywordStats.clientId, c.id), gt(keywordStats.impressions, 20))).orderBy(desc(keywordStats.impressions)).limit(400);
  const r = risingQueries(rows);
  return [...r.rising.map((q) => `- rising: “${q.query}” (${q.prevClicks}→${q.clicks} clicks)`), ...r.questions.map((q) => `- question people search: “${q.query}” (${q.impressions} impressions)`)].join("\n");
}

export type TrendSignals = { own: string; competitors: string; youtube: string; searches: string; festivals: string; news: string };
export async function gatherSignals(c: Client, s: SocialTrendSettings): Promise<TrendSignals> {
  const keywords = s.keywords.length ? s.keywords : [c.industry, c.businessProfile?.offerings?.split(/\n|;|,/)[0]?.trim()].filter((x): x is string => !!x).slice(0, 2);
  const [own, comp, yt, sc, fest, nw] = await Promise.all([
    recentMedia(c.id).then((m) => whatWorksText(m)).catch(() => ""),
    competitors(c, s.competitors).catch(() => ""), youtube(keywords).catch(() => ""), searches(c).catch(() => ""), festivals().catch(() => ""), news(keywords).catch(() => ""),
  ]);
  return { own, competitors: comp, youtube: yt, searches: sc, festivals: fest, news: nw };
}
