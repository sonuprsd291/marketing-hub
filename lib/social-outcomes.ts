import "server-only";
import { and, eq, isNotNull } from "drizzle-orm";
import { db, clients, socialPosts, type SocialPost } from "./db";
import { metaPostEngagement, type PostEngagement } from "./integrations/meta";
import { bestHour } from "./social-check";

export type PostOutcome = { at: string } & Partial<PostEngagement> & { note?: string };
type Results = Record<string, unknown> & { outcome3?: Record<string, PostOutcome>; outcome14?: Record<string, PostOutcome> };

export const engagementScore = (o: Partial<PostEngagement>) => (o.likes ?? 0) + 2 * (o.comments ?? 0) + 3 * (o.shares ?? 0);

/** Which checkpoints are due: 3 and 14 days after publishing, only once each. */
export function dueCheckpoints(publishedAt: Date, results: Results, now = new Date()): (3 | 14)[] {
  const days = (now.getTime() - publishedAt.getTime()) / 86400000;
  const out: (3 | 14)[] = [];
  if (days >= 3 && !results.outcome3) out.push(3);
  if (days >= 14 && !results.outcome14) out.push(14);
  return out;
}

/** Records likes, comments and reach for published posts at day 3 and day 14. Missing permissions are recorded, not fatal. */
export async function measureSocialOutcomes(now = new Date()) {
  const rows = await db.select({ post: socialPosts, c: clients }).from(socialPosts).innerJoin(clients, eq(clients.id, socialPosts.clientId))
    .where(and(eq(socialPosts.status, "published"), isNotNull(socialPosts.publishedAt), eq(clients.active, true)));
  let measured = 0;
  for (const { post, c } of rows) {
    const results = (post.results ?? {}) as Results;
    const due = dueCheckpoints(post.publishedAt!, results, now);
    if (!due.length) continue;
    const next: Results = { ...results };
    for (const cp of due) {
      const bucket: Record<string, PostOutcome> = {};
      for (const platform of post.platforms as ("facebook" | "instagram")[]) {
        if (platform !== "facebook" && platform !== "instagram") continue; // LinkedIn results come from the page's daily totals
        const id = (results[platform] as { id?: string } | undefined)?.id;
        if (!id) continue;
        try { bucket[platform] = { at: now.toISOString(), ...(await metaPostEngagement(platform, id, c.facebookPageId)) }; }
        catch (e) { bucket[platform] = { at: now.toISOString(), note: e instanceof Error ? e.message.slice(0, 160) : "Could not read results" }; }
      }
      if (Object.keys(bucket).length) { next[cp === 3 ? "outcome3" : "outcome14"] = bucket; measured++; }
    }
    await db.update(socialPosts).set({ results: next }).where(eq(socialPosts.id, post.id));
  }
  return measured;
}

/** Best posting hour for a client from its own published posts, or null when there is too little data. */
export async function clientBestHour(clientId: string): Promise<number | null> {
  const rows = await db.select().from(socialPosts).where(and(eq(socialPosts.clientId, clientId), eq(socialPosts.status, "published")));
  const samples = rows.flatMap((p: SocialPost) => {
    const o = ((p.results ?? {}) as Results).outcome3;
    if (!o || !p.publishedAt) return [];
    const score = Object.values(o).reduce((a, x) => a + engagementScore(x), 0);
    return [{ at: p.publishedAt, score }];
  });
  return bestHour(samples, 330); // agency works in IST
}
