import "server-only";
import { and, inArray, isNull, or, sql } from "drizzle-orm";
import { contentIdeas, type Client } from "./db";
import type { Channel } from "./channel-navigation";
import { totalsFor, dailySeries } from "./metrics";
import { campaignsForRange, seoForRange } from "./range-details";
import { db, socialPosts } from "./db";
import { eq, desc } from "drizzle-orm";
import type { Range } from "./dates";
export function channelCondition(channel:Channel) {
  const tagged=sql`${contentIdeas.data}->>'channel' = ${channel}`;
  const legacy=channel==="seo"?["blog","refresh","ctr_fix"]:channel==="paid"?["ad_copy"]:[];
  return or(tagged,and(isNull(sql`${contentIdeas.data}->>'channel'`),inArray(contentIdeas.type,legacy)));
}
export async function analysisFacts(client:Client,channel:Channel,current:Range,previous:Range) {
  if(channel==="seo") {
    if(!client.gscSiteUrl)throw new Error("Connect Search Console on this client before generating search opportunities.");
    const result=await seoForRange(client,current,previous);
    if(!result?.data)throw new Error(result?.error??"Search Console data is unavailable.");
    const d=result.data;
    if(!d.keywords.length&&!d.pages.length)throw new Error("No Search Console detail data is available for these dates. Choose a covered period or sync the client.");
    return {period:current,previous,quickWins:d.quickWins,strikingDistance:d.striking,lowCtr:d.ctrFixes,declining:d.declining,topKeywords:d.keywords.slice(0,20),topPages:d.pages.slice(0,10)};
  }
  if(channel==="paid") {
    const sources=[client.metaAdAccountId&&"meta",client.googleAdsCustomerId&&"google_ads"].filter(Boolean) as ("meta"|"google_ads")[];
    if(!sources.length)throw new Error("Connect a Google Ads or Meta Ads account on this client first.");
    const [history,campaigns,platforms]=await Promise.all([dailySeries(client.id,sources,current),campaignsForRange(client,current),Promise.all(sources.map(async source=>({source,current:await totalsFor(client.id,source,current),previous:await totalsFor(client.id,source,previous)})))]);
    if(!history.length)throw new Error("No imported paid media data for this period. Sync this client or choose covered dates.");
    return {period:current,previous,businessType:client.businessType,platforms,campaigns:campaigns.rows.slice(0,20),limitations:campaigns.errors};
  }
  const platforms=[client.facebookPageId&&"facebook",client.instagramAccountId&&"instagram"].filter(Boolean);
  if(!platforms.length)throw new Error("Connect a Facebook Page or Instagram account on this client first.");
  const posts=await db.select({content:socialPosts.content,status:socialPosts.status,platforms:socialPosts.platforms,publishedAt:socialPosts.publishedAt}).from(socialPosts).where(eq(socialPosts.clientId,client.id)).orderBy(desc(socialPosts.createdAt)).limit(12);
  return {period:current,connectedPlatforms:platforms,recentContent:posts,limitations:"Live profile insights displayed in Social Overview are not included in this AI evidence set. Follower growth is not recorded. Do not invent performance figures."};
}
