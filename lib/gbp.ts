import "server-only";
import { and, countDistinct, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { db, gbpDaily, gbpReviews, type Client, type GbpReview } from "./db";
import { getLink, markLinkSync, updateLinkConfig } from "./client-integrations";
import { linkedReview } from "./gbp-scope";
import { configOf, lifetimeRating, locationId, placeLabels, placesOf, reviewLocation, type GbpPlace } from "./gbp-locations-rules";
import { gbpDailyMetrics, gbpLocationMeta, gbpReviews as fetchReviews, gbpReply } from "./integrations/google-business";
import { syncGbpCheck, tidyGbpChecks } from "./gbp-check";
import { tidyProfileChanges } from "./gbp-profile";
import { reviewFlow, reviewLink } from "./review-rules";
import { getSetting } from "./settings";
import { aiJson, brandContext } from "./ai";
import { isRecent, noteNew } from "./notify-settings";

/** Google Business Profile for a client: daily views/calls/directions and reviews (replies only after a person clicks Post). */

const day = (d: Date) => d.toISOString().slice(0, 10);

/** "[google-business] 403: This profile is suspended." → "This profile is suspended." */
const plain = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^\[[\w-]+\]\s*(\d+:\s*)?/, "").slice(0, 300);

/** One location's numbers and reviews. What loads is saved even when the other half fails. */
async function syncPlace(c: Client, p: GbpPlace, known: Set<string>): Promise<{ days: number; reviews: number; fresh: number; facts: Partial<GbpPlace> }> {
  const id = locationId(p.location);
  // Google publishes these figures with a few days' delay.
  const end = new Date(Date.now() - 2 * 86400000), start = new Date(end.getTime() - 89 * 86400000);
  const [m, r, meta] = await Promise.allSettled([gbpDailyMetrics(id, day(start), day(end)), fetchReviews(p.location, 300), gbpLocationMeta(id)]);
  const metrics = m.status === "fulfilled" ? m.value : [], reviews = r.status === "fulfilled" ? r.value : null;
  for (const x of metrics) {
    await db.insert(gbpDaily).values({ clientId: c.id, location: id, ...x }).onConflictDoUpdate({ target: [gbpDaily.clientId, gbpDaily.location, gbpDaily.date], set: { views: x.views, searchViews: x.searchViews, mapsViews: x.mapsViews, calls: x.calls, websiteClicks: x.websiteClicks, directions: x.directions, bookings: x.bookings } });
  }
  for (const x of reviews?.reviews ?? []) {
    const row = {
      clientId: c.id, reviewer: x.reviewer?.isAnonymous ? null : x.reviewer?.displayName?.slice(0, 120) ?? null, rating: x.rating, comment: x.comment?.slice(0, 5000) ?? null,
      createdAt: new Date(x.createTime), updatedAt: x.updateTime ? new Date(x.updateTime) : null,
      reply: x.reviewReply?.comment ?? null, repliedAt: x.reviewReply?.updateTime ? new Date(x.reviewReply.updateTime) : null,
    };
    await db.insert(gbpReviews).values({ name: x.name, ...row }).onConflictDoUpdate({ target: gbpReviews.name, set: row });
  }
  const failed = [m, r].filter((x) => x.status === "rejected").map((x) => plain(x.reason));
  const v = meta.status === "fulfilled" ? meta.value : null;
  return {
    days: metrics.length, reviews: reviews?.reviews.length ?? 0, fresh: (reviews?.reviews ?? []).filter((x) => !known.has(x.name) && isRecent(new Date(x.createTime))).length,
    // Google's lifetime rating and count (the synced rows are only the latest 300), and the review link.
    facts: {
      error: failed.length ? [...new Set(failed)].join(" · ").slice(0, 300) : undefined,
      ...(reviews && reviews.average !== null ? { rating: reviews.average.toFixed(2) } : {}), ...(reviews && reviews.total !== null ? { reviewCount: String(reviews.total) } : {}),
      ...(v?.placeId ? { placeId: v.placeId } : {}), ...(v?.newReviewUri ? { newReviewUri: v.newReviewUri } : {}), ...(v?.mapsUri ? { mapsUri: v.mapsUri } : {}),
    },
  };
}

/** Syncs every linked location. One branch failing doesn't stop the others; it only counts as a failed sync when none loaded fully. */
export async function syncGbp(c: Client): Promise<string | null> {
  const places = placesOf((await getLink(c.id, "gbp"))?.config);
  // The profile check is an extra: it keeps its own errors and never fails the sync.
  await tidyGbpChecks(c.id, places.map((p) => locationId(p.location))).catch(() => undefined);
  await tidyProfileChanges().catch(() => undefined);
  await import("./gbp-items").then((m) => m.tidyItems()).catch(() => undefined);
  await import("./local-growth").then((m) => m.tidyInsights()).catch(() => undefined);
  if (!places.length) return null;
  try {
    const known = new Set((await db.select({ name: gbpReviews.name }).from(gbpReviews).where(eq(gbpReviews.clientId, c.id))).map((r) => r.name));
    const facts = new Map<string, Partial<GbpPlace>>();
    let days = 0, reviews = 0, fresh = 0;
    for (let i = 0; i < places.length; i += 4) {
      await Promise.all(places.slice(i, i + 4).map(async (p) => {
        const r = await syncPlace(c, p, known).catch((e) => ({ days: 0, reviews: 0, fresh: 0, facts: { error: plain(e) } as Partial<GbpPlace> }));
        await syncGbpCheck(c.id, p).catch(() => undefined);
        facts.set(p.location, r.facts); days = Math.max(days, r.days); reviews += r.reviews; fresh += r.fresh;
      }));
    }
    await noteNew(c.id, "review", fresh);
    // Applied to the link as it is now, so a branch added or removed during the sync isn't undone.
    const now = await updateLinkConfig(c.id, "gbp", (config) => configOf(placesOf(config).map((p) => ({ ...p, ...facts.get(p.location) }))));
    const failed = places.filter((p) => facts.get(p.location)?.error), labels = placeLabels(places);
    if (failed.length === places.length) throw new Error(facts.get(places[0].location)!.error);
    await markLinkSync(c.id, "gbp", null);
    const rating = lifetimeRating(placesOf(now));
    return `${places.length > 1 ? `${places.length} locations, ` : ""}${days} days, ${reviews} reviews${rating ? ` (${rating.avg.toFixed(1)}★)` : ""}${failed.length ? `. Not fully loaded: ${failed.map((p) => labels.get(p.location)).join("; ")}` : ""}`;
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

/** With several branches: each one's own review link, so a customer rates the branch they visited. Empty for a single location. */
export async function branchReviewLinks(clientId: string): Promise<{ id: string; label: string; link: string }[]> {
  const places = placesOf((await getLink(clientId, "gbp"))?.config), labels = placeLabels(places);
  if (places.length < 2) return [];
  return places.flatMap((p) => { const link = reviewLink({ newReviewUri: p.newReviewUri, placeId: p.placeId }); return link ? [{ id: locationId(p.location), label: labels.get(p.location)!, link }] : []; });
}

/** Review flow from synced reviews (last two years is plenty for 90-day windows and 12 months). */
export async function gbpReviewFlow(clientId: string, now = new Date()) {
  const rows = await db.select({ at: gbpReviews.createdAt }).from(gbpReviews).where(and(eq(gbpReviews.clientId, clientId), linkedReview, gte(gbpReviews.createdAt, new Date(now.getTime() - 730 * 86400000))));
  return reviewFlow(rows.map((r) => r.at), now);
}

/** Reviews without a reply, lowest rating first, named by branch when there are several. */
export async function gbpWaiting(clientId: string) {
  const places = placesOf((await getLink(clientId, "gbp"))?.config), labels = placeLabels(places);
  const rows = await db.select().from(gbpReviews).where(and(eq(gbpReviews.clientId, clientId), linkedReview, isNull(gbpReviews.reply))).orderBy(gbpReviews.rating, desc(gbpReviews.createdAt)).limit(10);
  return rows.map((w) => ({ ...w, branch: places.length > 1 ? labels.get(reviewLocation(w.name)) ?? null : null }));
}

export async function gbpSummary(clientId: string, range: { start: string; end: string }, prev: { start: string; end: string }) {
  const places = placesOf((await getLink(clientId, "gbp"))?.config), labels = placeLabels(places), ids = places.map((p) => locationId(p.location));
  const sums = {
    views: sql<number>`coalesce(sum(${gbpDaily.views}),0)::int`, searchViews: sql<number>`coalesce(sum(${gbpDaily.searchViews}),0)::int`, mapsViews: sql<number>`coalesce(sum(${gbpDaily.mapsViews}),0)::int`,
    calls: sql<number>`coalesce(sum(${gbpDaily.calls}),0)::int`, websiteClicks: sql<number>`coalesce(sum(${gbpDaily.websiteClicks}),0)::int`, directions: sql<number>`coalesce(sum(${gbpDaily.directions}),0)::int`,
    days: countDistinct(gbpDaily.date),
  };
  const inRange = (r: { start: string; end: string }) => and(eq(gbpDaily.clientId, clientId), inArray(gbpDaily.location, ids), gte(gbpDaily.date, r.start), lte(gbpDaily.date, r.end));
  const totals = (r: { start: string; end: string }) => db.select(sums).from(gbpDaily).where(inRange(r)).then((x) => x[0]);
  const perPlace = (r: { start: string; end: string }) => places.length > 1 ? db.select({ location: gbpDaily.location, ...sums }).from(gbpDaily).where(inRange(r)).groupBy(gbpDaily.location) : [];
  const [cur, old, curBy, oldBy, rating, waiting, recent, flow] = await Promise.all([
    totals(range), totals(prev), perPlace(range), perPlace(prev),
    db.select({ avg: sql<number | null>`avg(${gbpReviews.rating})::float`, n: sql<number>`count(*)::int`, low: sql<number>`count(*) filter (where ${gbpReviews.rating} <= 3)::int` }).from(gbpReviews).where(and(eq(gbpReviews.clientId, clientId), linkedReview)).then((x) => x[0]),
    gbpWaiting(clientId),
    db.select().from(gbpReviews).where(and(eq(gbpReviews.clientId, clientId), linkedReview, gte(gbpReviews.createdAt, new Date(`${range.start}T00:00:00Z`)), lte(gbpReviews.createdAt, new Date(`${range.end}T23:59:59Z`)))),
    gbpReviewFlow(clientId),
  ]);
  // Google's lifetime figures when synced; the average of the synced rows only as a fallback.
  const google = lifetimeRating(places);
  const lifetime = google ? { ...google, fromGoogle: true } : { avg: rating.avg, n: rating.n, fromGoogle: false };
  // Each branch, when there is more than one (main first).
  const none = { views: 0, searchViews: 0, mapsViews: 0, calls: 0, websiteClicks: 0, directions: 0, days: 0 };
  const branches = places.length > 1 ? places.map((p) => {
    const id = locationId(p.location), own = lifetimeRating([p]);
    return { location: p.location, label: labels.get(p.location)!, address: p.address, mapsUri: p.mapsUri ?? null, error: p.error ?? null, rating: own?.avg ?? null, reviews: own?.n ?? 0, cur: curBy.find((x) => x.location === id) ?? none, old: oldBy.find((x) => x.location === id) ?? none };
  }) : [];
  return { cur, old, branches, rating, lifetime, flow, waiting, newReviews: recent.length, newAverage: recent.length ? recent.reduce((s, r) => s + r.rating, 0) / recent.length : null };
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
