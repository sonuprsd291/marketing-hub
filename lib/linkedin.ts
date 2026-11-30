import "server-only";
import { and, eq, gte, lte, sql } from "drizzle-orm";
import { db, linkedinDaily, type Client } from "./db";
import { getLink, markLinkSync, saveLink } from "./client-integrations";
import { linkedinDailyStats, linkedinFollowers } from "./integrations/linkedin";

/** LinkedIn company page for a client: followers and daily post results (impressions, clicks, reactions). */
export async function syncLinkedin(c: Client): Promise<string | null> {
  const link = await getLink(c.id, "linkedin");
  const org = link?.config.orgId;
  if (!link || !org) return null;
  try {
    const end = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z"), start = new Date(end.getTime() - 90 * 86400000);
    const [days, followers] = await Promise.all([linkedinDailyStats(org, start, end), linkedinFollowers(org).catch(() => null)]);
    for (const d of days) {
      const v = { impressions: d.impressions, uniqueImpressions: d.uniqueImpressions, clicks: d.clicks, likes: d.likes, comments: d.comments, shares: d.shares }, date = d.date;
      await db.insert(linkedinDaily).values({ clientId: c.id, date, ...v }).onConflictDoUpdate({ target: [linkedinDaily.clientId, linkedinDaily.date], set: v });
    }
    if (followers !== null) await saveLink(c.id, "linkedin", { ...link.config, followers: String(followers), followersAt: new Date().toISOString() });
    await markLinkSync(c.id, "linkedin", null);
    return `${days.length} days${followers !== null ? `, ${followers} followers` : ""}`;
  } catch (e) {
    await markLinkSync(c.id, "linkedin", e instanceof Error ? e.message : String(e));
    throw e;
  }
}

export async function linkedinSummary(clientId: string, range: { start: string; end: string }, prev: { start: string; end: string }) {
  const totals = (r: { start: string; end: string }) => db.select({
    impressions: sql<number>`coalesce(sum(${linkedinDaily.impressions}),0)::int`, clicks: sql<number>`coalesce(sum(${linkedinDaily.clicks}),0)::int`,
    likes: sql<number>`coalesce(sum(${linkedinDaily.likes}),0)::int`, comments: sql<number>`coalesce(sum(${linkedinDaily.comments}),0)::int`, shares: sql<number>`coalesce(sum(${linkedinDaily.shares}),0)::int`,
    days: sql<number>`count(*)::int`,
  }).from(linkedinDaily).where(and(eq(linkedinDaily.clientId, clientId), gte(linkedinDaily.date, r.start), lte(linkedinDaily.date, r.end))).then((x) => x[0]);
  const [cur, old] = await Promise.all([totals(range), totals(prev)]);
  const engagementRate = (t: typeof cur) => (t.impressions ? (t.clicks + t.likes + t.comments + t.shares) / t.impressions : null);
  return { cur, old, engagementRate: engagementRate(cur), prevEngagementRate: engagementRate(old) };
}
