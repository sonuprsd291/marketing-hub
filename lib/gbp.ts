import "server-only";
import { and, desc, eq, gte, isNull, lte, sql } from "drizzle-orm";
import { db, gbpDaily, gbpReviews, type Client, type GbpReview } from "./db";
import { getLink, markLinkSync, mergeLinkConfig } from "./client-integrations";
import { gbpDailyMetrics, gbpLocationMeta, gbpReviews as fetchReviews, gbpReply } from "./integrations/google-business";
import { reviewFlow, reviewLink } from "./review-rules";
import { getSetting } from "./settings";
import { aiJson, brandContext } from "./ai";
import { isRecent, noteNew } from "./notify-settings";

/** Google Business Profile for a client: daily views/calls/directions and reviews (replies only after a person clicks Post). */

const day = (d: Date) => d.toISOString().slice(0, 10);

export async function syncGbp(c: Client): Promise<string | null> {
  const link = await getLink(c.id, "gbp");
  const location = link?.config.location; // accounts/{a}/locations/{l}
  if (!link || !location) return null;
  try {
    const locationId = location.split("/locations/")[1];
    // Google publishes these figures with a few days' delay.
    const end = new Date(Date.now() - 2 * 86400000), start = new Date(end.getTime() - 89 * 86400000);
    const [metrics, reviews] = await Promise.all([gbpDailyMetrics(locationId, day(start), day(end)), fetchReviews(location, 300)]);
    for (const m of metrics) {
      await db.insert(gbpDaily).values({ clientId: c.id, ...m }).onConflictDoUpdate({ target: [gbpDaily.clientId, gbpDaily.date], set: { views: m.views, searchViews: m.searchViews, mapsViews: m.mapsViews, calls: m.calls, websiteClicks: m.websiteClicks, directions: m.directions, bookings: m.bookings } });
    }
    const known = new Set((await db.select({ name: gbpReviews.name }).from(gbpReviews).where(eq(gbpReviews.clientId, c.id))).map((r) => r.name));
    for (const r of reviews.reviews) {
      const row = {
        clientId: c.id, reviewer: r.reviewer?.isAnonymous ? null : r.reviewer?.displayName?.slice(0, 120) ?? null, rating: r.rating, comment: r.comment?.slice(0, 5000) ?? null,
        createdAt: new Date(r.createTime), updatedAt: r.updateTime ? new Date(r.updateTime) : null,
        reply: r.reviewReply?.comment ?? null, repliedAt: r.reviewReply?.updateTime ? new Date(r.reviewReply.updateTime) : null,
      };
      await db.insert(gbpReviews).values({ name: r.name, ...row }).onConflictDoUpdate({ target: gbpReviews.name, set: row });
    }
    await noteNew(c.id, "review", reviews.reviews.filter((r) => !known.has(r.name) && isRecent(new Date(r.createTime))).length);
    // Google's lifetime rating and count (the synced rows are only the latest 300), and the review link.
    const meta = await gbpLocationMeta(locationId).catch(() => null);
    await mergeLinkConfig(c.id, "gbp", {
      ...(reviews.average !== null ? { rating: reviews.average.toFixed(2) } : {}), ...(reviews.total !== null ? { reviewCount: String(reviews.total) } : {}),
      ...(meta?.placeId ? { placeId: meta.placeId } : {}), ...(meta?.newReviewUri ? { newReviewUri: meta.newReviewUri } : {}), ...(meta?.mapsUri ? { mapsUri: meta.mapsUri } : {}),
    });
    await markLinkSync(c.id, "gbp", null);
    return `${metrics.length} days, ${reviews.reviews.length} reviews${reviews.average ? ` (${reviews.average.toFixed(1)}★)` : ""}`;
  } catch (e) {
    await markLinkSync(c.id, "gbp", e instanceof Error ? e.message : String(e));
    throw e;
  }
}

/** The review link for a client (one pasted in the local profile, else Google's own from the linked profile) and the public business name. */
export async function clientReviewLink(c: Client): Promise<{ link: string | null; business: string }> {
  let p: { reviewUrl?: string; name?: string } = {};
  try { p = JSON.parse((await getSetting(`gmb_profile:${c.id}`)) ?? "{}"); } catch {}
  const link = await getLink(c.id, "gbp");
  return { link: reviewLink({ reviewUrl: p.reviewUrl, newReviewUri: link?.config.newReviewUri, placeId: link?.config.placeId }), business: link?.config.title || p.name || c.name };
}

/** Review flow from synced reviews (last two years is plenty for 90-day windows and 12 months). */
export async function gbpReviewFlow(clientId: string, now = new Date()) {
  const rows = await db.select({ at: gbpReviews.createdAt }).from(gbpReviews).where(and(eq(gbpReviews.clientId, clientId), gte(gbpReviews.createdAt, new Date(now.getTime() - 730 * 86400000))));
  return reviewFlow(rows.map((r) => r.at), now);
}

export async function gbpSummary(clientId: string, range: { start: string; end: string }, prev: { start: string; end: string }) {
  const totals = (r: { start: string; end: string }) => db.select({
    views: sql<number>`coalesce(sum(${gbpDaily.views}),0)::int`, searchViews: sql<number>`coalesce(sum(${gbpDaily.searchViews}),0)::int`, mapsViews: sql<number>`coalesce(sum(${gbpDaily.mapsViews}),0)::int`,
    calls: sql<number>`coalesce(sum(${gbpDaily.calls}),0)::int`, websiteClicks: sql<number>`coalesce(sum(${gbpDaily.websiteClicks}),0)::int`, directions: sql<number>`coalesce(sum(${gbpDaily.directions}),0)::int`,
    days: sql<number>`count(*)::int`,
  }).from(gbpDaily).where(and(eq(gbpDaily.clientId, clientId), gte(gbpDaily.date, r.start), lte(gbpDaily.date, r.end))).then((x) => x[0]);
  const [cur, old, rating, waiting, recent, flow, link] = await Promise.all([
    totals(range), totals(prev),
    db.select({ avg: sql<number | null>`avg(${gbpReviews.rating})::float`, n: sql<number>`count(*)::int`, low: sql<number>`count(*) filter (where ${gbpReviews.rating} <= 3)::int` }).from(gbpReviews).where(eq(gbpReviews.clientId, clientId)).then((x) => x[0]),
    db.select().from(gbpReviews).where(and(eq(gbpReviews.clientId, clientId), isNull(gbpReviews.reply))).orderBy(gbpReviews.rating, desc(gbpReviews.createdAt)).limit(10),
    db.select().from(gbpReviews).where(and(eq(gbpReviews.clientId, clientId), gte(gbpReviews.createdAt, new Date(`${range.start}T00:00:00Z`)), lte(gbpReviews.createdAt, new Date(`${range.end}T23:59:59Z`)))),
    gbpReviewFlow(clientId), getLink(clientId, "gbp"),
  ]);
  // Google's lifetime figures when synced; the average of the synced rows only as a fallback.
  const gAvg = Number(link?.config.rating), gN = Number(link?.config.reviewCount);
  const lifetime = gN > 0 && gAvg > 0 ? { avg: gAvg, n: gN, fromGoogle: true } : { avg: rating.avg, n: rating.n, fromGoogle: false };
  return { cur, old, rating, lifetime, flow, waiting, newReviews: recent.length, newAverage: recent.length ? recent.reduce((s, r) => s + r.rating, 0) / recent.length : null };
}

/** AI draft of a reply in the brand's voice. Saved as a draft; nothing is posted. */
export async function draftReviewReply(c: Client, review: GbpReview): Promise<string> {
  const res = await aiJson<{ reply: string }>(
    `You reply to Google reviews for a business. ${brandContext(c, { compact: true })}
Rules: thank the reviewer by first name if given; mention one specific thing they said; 2–4 short sentences; no hashtags or emojis;
never admit legal fault, promise refunds or share private details. For 1–3 stars: apologise once, take it offline (invite them to call or message), no excuses.
Write in the same language as the review. Return {"reply": "..."}.`,
    `Rating: ${review.rating}/5\nReviewer: ${review.reviewer ?? "(anonymous)"}\nReview: ${review.comment || "(no text, rating only)"}`, 400, { light: true, feature: "Google Business" });
  const text = String(res.reply ?? "").trim().slice(0, 4000);
  if (!text) throw new Error("The AI returned an empty reply. Try again.");
  await db.update(gbpReviews).set({ draft: text, draftedBy: "ai" }).where(eq(gbpReviews.name, review.name));
  return text;
}

/** Posts the reply on Google. Called only from a person's click. */
export async function postReviewReply(review: GbpReview, text: string) {
  const clean = text.trim().slice(0, 4000);
  if (!clean) throw new Error("Write a reply first.");
  const r = await gbpReply(review.name, clean);
  await db.update(gbpReviews).set({ reply: r.comment ?? clean, repliedAt: r.updateTime ? new Date(r.updateTime) : new Date(), draft: null }).where(eq(gbpReviews.name, review.name));
}
