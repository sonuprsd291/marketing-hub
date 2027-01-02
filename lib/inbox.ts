import { and, count, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { waitingReports } from "@/lib/report-queue";
import { ideaOnly, recentIdea } from "@/lib/idea-queue";
import { TOP_IDEAS } from "@/lib/idea-queue-rules";
import { db, socialPosts, contentIdeas, seoChanges, adChanges, gbpReviews, gbpChanges, gbpItems, creatorCollabs, creatorMessages } from "@/lib/db";
import { linkedItem, linkedLocation, linkedReview } from "@/lib/gbp-scope";
import { channelCondition } from "@/lib/channel-data";
import { OPEN_MESSAGES } from "@/lib/creator-collab-rules";
import { pendingApprovals } from "@/lib/seo-autopilot";

import { type InboxTab, type InboxSection, INBOX_SECTIONS, sectionOffered, approvalGroups } from "@/lib/inbox-sections";
export { type InboxTab, type InboxSection, INBOX_SECTIONS, sectionOffered, approvalGroups };

type Row = { clientId: string; n: number };
const add = (m: Map<string, number>, rows: Row[]) => { for (const r of rows) m.set(r.clientId, (m.get(r.clientId) ?? 0) + Number(r.n)); return m; };
const total = (m: Map<string, number>, ids: string[] | null) => [...m].reduce((n, [id, v]) => n + (!ids || ids.includes(id) ? v : 0), 0);

/** Counts per inbox tab (and per client, for the menu badge). `ids` null = every client. */
export async function inboxCounts(ids: string[] | null) {
  const scope = ids ? (ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]) : null;
  const [approvals, drafts, adWaiting, rep, seoIdeas, paidIdeas, socialIdeas, posts, replies, creatorMsgs, profile, gbpPosts] = await Promise.all([
    pendingApprovals().then((rows) => rows.map((r) => ({ clientId: r.clientId, n: 1, google: r.kind === "gmb" }))).catch(() => [] as (Row & { google: boolean })[]),
    db.select({ clientId: seoChanges.clientId, n: count() }).from(seoChanges).where(and(or(inArray(seoChanges.status, ["draft", "failed"]), and(eq(seoChanges.status, "approved"), sql`${seoChanges.applied} ? 'held'`)), (scope ? inArray(seoChanges.clientId, scope) : undefined))).groupBy(seoChanges.clientId).catch(() => [] as Row[]),
    db.select({ clientId: adChanges.clientId, n: count() }).from(adChanges).where(and(inArray(adChanges.status, ["draft", "approved"]), (scope ? inArray(adChanges.clientId, scope) : undefined))).groupBy(adChanges.clientId).catch(() => [] as Row[]),
    waitingReports(scope).then((rows) => rows.map((r) => ({ clientId: r.clientId, n: 1 }))),
    db.select({ clientId: contentIdeas.clientId, n: count() }).from(contentIdeas).where(and(channelCondition("seo"), ideaOnly(), recentIdea(), eq(contentIdeas.status, "new"), (scope ? inArray(contentIdeas.clientId, scope) : undefined))).groupBy(contentIdeas.clientId),
    db.select({ clientId: contentIdeas.clientId, n: count() }).from(contentIdeas).where(and(channelCondition("paid"), ideaOnly(), recentIdea(), eq(contentIdeas.status, "new"), (scope ? inArray(contentIdeas.clientId, scope) : undefined))).groupBy(contentIdeas.clientId),
    db.select({ clientId: contentIdeas.clientId, n: count() }).from(contentIdeas).where(and(channelCondition("social"), ideaOnly(), recentIdea(), eq(contentIdeas.status, "new"), (scope ? inArray(contentIdeas.clientId, scope) : undefined))).groupBy(contentIdeas.clientId),
    db.select({ clientId: socialPosts.clientId, n: count() }).from(socialPosts).where(and(eq(socialPosts.status, "draft"), (scope ? inArray(socialPosts.clientId, scope) : undefined))).groupBy(socialPosts.clientId),
    db.select({ clientId: gbpReviews.clientId, n: count() }).from(gbpReviews).where(and(isNotNull(gbpReviews.draft), isNull(gbpReviews.reply), linkedReview, (scope ? inArray(gbpReviews.clientId, scope) : undefined))).groupBy(gbpReviews.clientId).catch(() => [] as Row[]),
    db.select({ clientId: creatorCollabs.clientId, n: count() }).from(creatorMessages).innerJoin(creatorCollabs, eq(creatorMessages.collabId, creatorCollabs.id)).where(and(inArray(creatorMessages.status, OPEN_MESSAGES), (scope ? inArray(creatorCollabs.clientId, scope) : undefined))).groupBy(creatorCollabs.clientId).catch(() => [] as Row[]),
    db.select({ clientId: gbpChanges.clientId, n: count() }).from(gbpChanges).where(and(eq(gbpChanges.status, "draft"), linkedLocation, (scope ? inArray(gbpChanges.clientId, scope) : undefined))).groupBy(gbpChanges.clientId).catch(() => [] as Row[]),
    db.select({ clientId: gbpItems.clientId, kind: gbpItems.kind, n: count() }).from(gbpItems).where(and(eq(gbpItems.status, "draft"), linkedItem, (scope ? inArray(gbpItems.clientId, scope) : undefined))).groupBy(gbpItems.clientId, gbpItems.kind).catch(() => [] as (Row & { kind: string })[]),
  ]);
  // A list opens on its top ideas, so that is what the badge counts.
  const top = (rows: Row[]) => rows.map((r) => ({ ...r, n: Math.min(Number(r.n), TOP_IDEAS) }));
  const maps: Record<InboxTab, Map<string, number>> = {
    website: add(add(new Map(), approvals.filter((r) => !r.google)), drafts),
    "paid-changes": add(new Map(), adWaiting),
    reports: add(new Map(), rep),
    reviews: add(new Map(), replies),
    // Posts the autopilot wrote for the Google profile sit with the profile, not the website.
    profile: add(add(add(new Map(), profile), gbpPosts), approvals.filter((r) => r.google)),
    "seo-ideas": add(new Map(), top(seoIdeas)),
    "paid-ideas": add(new Map(), top(paidIdeas)),
    social: add(add(new Map(), top(socialIdeas)), posts),
    creators: add(new Map(), creatorMsgs),
  };
  const counts = Object.fromEntries(Object.entries(maps).map(([k, m]) => [k, total(m, ids)])) as Record<InboxTab, number>;
  // Approvals badge: only what goes live or gets sent once someone says yes. Ideas are counted on their own.
  const postsOnly = add(new Map(), posts), ideasOnly = add(new Map(), top(socialIdeas));
  const sum = (list: Map<string, number>[]) => { const m = new Map<string, number>(); for (const x of list) for (const [id, n] of x) m.set(id, (m.get(id) ?? 0) + n); return [...m].map(([clientId, n]) => ({ clientId, n })); };
  const perClient = sum([maps.website, maps["paid-changes"], maps.reports, maps.reviews, maps.profile, postsOnly, maps.creators]);
  const ideasPerClient = sum([maps["seo-ideas"], maps["paid-ideas"], ideasOnly]);
  const rows = (m: Map<string, number>) => [...m].map(([clientId, n]) => ({ clientId, n }));
  const ideasByChannel = { seo: rows(maps["seo-ideas"]), paid: rows(maps["paid-ideas"]), social: rows(ideasOnly) };
  const byTab = { website: rows(maps.website), "paid-changes": rows(maps["paid-changes"]), reports: rows(maps.reports), reviews: rows(maps.reviews), profile: rows(maps.profile), social: rows(postsOnly), creators: rows(maps.creators) };
  const plain = (r: Row[]) => r.map((x) => ({ clientId: x.clientId, n: Number(x.n) }));
  /** Google profile drafts by the Local page that shows them. */
  const byLocalPage = { profile: plain(profile), photos: plain(gbpPosts.filter((r) => r.kind === "photo")), posts: plain(gbpPosts.filter((r) => r.kind === "post")) };
  return { counts, perClient, byLocalPage, ideasPerClient, ideasByChannel, byTab, websitePerClient: maps.website, socialPosts: total(postsOnly, ids), socialIdeas: total(ideasOnly, ids) };
}
