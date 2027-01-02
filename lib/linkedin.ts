import "server-only";
import { and, eq, gte, lte, max, min, sql } from "drizzle-orm";
import { db, linkedinDaily, type Client, type ClientIntegration } from "./db";
import { getLink, markLinkSync, updateLinkConfig } from "./client-integrations";
import { linkedinDailyStats, linkedinFollowers } from "./integrations/linkedin";
import { BACK_DAYS, linkDays, linkStart } from "./read-days-rules";

/** The first and last day stored for this page, from when it was linked before. */
async function storedDays(clientId: string, orgId: string) {
  const [{ from, to }] = await db.select({ from: min(linkedinDaily.date), to: max(linkedinDaily.date) }).from(linkedinDaily).where(and(eq(linkedinDaily.clientId, clientId), eq(linkedinDaily.orgId, orgId)));
  return from && to ? { from, to } : null;
}

/** LinkedIn company page for a client: followers and daily post results (impressions, clicks, reactions). */
export async function syncLinkedin(c: Client): Promise<string | null> {
  const link = await getLink(c.id, "linkedin");
  const org = link?.config.orgId;
  if (!link || !org) return null;
  try {
    const end = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z"), start = new Date(end.getTime() - BACK_DAYS * 86400000);
    const [days, followers] = await Promise.all([linkedinDailyStats(org, start, end), linkedinFollowers(org).catch(() => null)]);
    const had = linkDays(link) ?? await storedDays(c.id, org);
    for (const d of days) {
      const v = { impressions: d.impressions, uniqueImpressions: d.uniqueImpressions, clicks: d.clicks, likes: d.likes, comments: d.comments, shares: d.shares }, date = d.date;
      await db.insert(linkedinDaily).values({ clientId: c.id, orgId: org, date, ...v }).onConflictDoUpdate({ target: [linkedinDaily.clientId, linkedinDaily.orgId, linkedinDaily.date], set: v });
    }
    // Another page can be linked by now: then these are not its followers.
    if (followers !== null) await updateLinkConfig(c.id, "linkedin", (now) => (now.orgId === org ? { ...now, followers: String(followers), followersAt: new Date().toISOString() } : now));
    await markLinkSync(c.id, "linkedin", null, link, linkStart(had));
    return `${days.length} days${followers !== null ? `, ${followers} followers` : ""}`;
  } catch (e) {
    await markLinkSync(c.id, "linkedin", e instanceof Error ? e.message : String(e), link);
    throw e;
  }
}

/** What the linked page sent on the days it was read for (linkDays), so nothing before its first good read. */
export async function linkedinSummary(link: ClientIntegration, range: { start: string; end: string }, prev: { start: string; end: string }) {
  const read = linkDays(link), own = and(eq(linkedinDaily.clientId, link.clientId), eq(linkedinDaily.orgId, link.config.orgId), read ? gte(linkedinDaily.date, read.from) : sql`false`);
  const totals = (r: { start: string; end: string }) => db.select({
    impressions: sql<number>`coalesce(sum(${linkedinDaily.impressions}),0)::int`, clicks: sql<number>`coalesce(sum(${linkedinDaily.clicks}),0)::int`,
    likes: sql<number>`coalesce(sum(${linkedinDaily.likes}),0)::int`, comments: sql<number>`coalesce(sum(${linkedinDaily.comments}),0)::int`, shares: sql<number>`coalesce(sum(${linkedinDaily.shares}),0)::int`,
    days: sql<number>`count(*)::int`,
  }).from(linkedinDaily).where(and(own, gte(linkedinDaily.date, r.start), lte(linkedinDaily.date, r.end))).then((x) => x[0]);
  const [cur, old] = await Promise.all([totals(range), totals(prev)]);
  const engagementRate = (t: typeof cur) => (t.impressions ? (t.clicks + t.likes + t.comments + t.shares) / t.impressions : null);
  return { cur, old, engagementRate: engagementRate(cur), prevEngagementRate: engagementRate(old) };
}
