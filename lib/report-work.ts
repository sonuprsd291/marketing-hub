import "server-only";
import { and, asc, between, eq, gte, inArray, isNotNull, isNull, lt, ne, sql } from "drizzle-orm";
import { db, tasks, taskLogs, seoChanges, adChanges, socialPosts, gbpReviews, contentIdeas, seoReleases, offpageLinks } from "./db";
import { localDay } from "./editorial-policy";
import { describeChange } from "./report-seo-work";
import { namelessReply } from "./reply-name-rules";
import { ACTION_LABEL } from "./paid-limits";
import { serviceLabel, taskLinks, recurrenceLabel, countLabel } from "./task-rules";
import { doneIn } from "./tasks";
import { answeredReview, outsideWork, shapeWork, shorten, type WorkItem, type AllWork } from "./report-work-rules";
import type { Range } from "./dates";

const ist = (d: string, end = false) => new Date(`${d}T${end ? "23:59:59.999" : "00:00:00"}+05:30`);
const day = (d: Date | string) => localDay(typeof d === "string" ? new Date(d) : d, "Asia/Kolkata");
const path = (u: string) => u.replace(/^https?:\/\/[^/]+/, "") || "/";
const PLATFORM: Record<string, string> = { meta: "Meta Ads", google_ads: "Google Ads", merchant: "Google Shopping", facebook: "Facebook", instagram: "Instagram" };

/**
 * Everything done for one client in the period: tasks finished and daily work logged by the team, plus what went live
 * through the Hub (website changes, title/meta fixes, ad changes, social posts, review replies) and page changes logged by hand. Each query is independent;
 * one failing source must not drop the rest. The Claude connector asks for it without `names`: who wrote a review stays in the Hub.
 */
export async function allWorkFor(clientId: string, period: Range, { names = true }: { names?: boolean } = {}): Promise<AllWork | undefined> {
  const start = ist(period.start), end = ist(period.end, true);
  const visible = and(eq(tasks.clientId, clientId), eq(tasks.clientVisible, true));
  const safe = async <T,>(p: Promise<T>, empty: T) => { try { return await p; } catch { return empty; } };
  const [done, entries, site, fixes, ads, posts, reviews, outside, links] = await Promise.all([
    safe(db.select().from(tasks).where(and(visible, doneIn(period))), []),
    safe(db.select({ task: tasks, day: taskLogs.day, note: taskLogs.note, links: taskLogs.links, doneCount: taskLogs.doneCount, target: taskLogs.target }).from(taskLogs).innerJoin(tasks, eq(taskLogs.taskId, tasks.id))
      // Skipped and blocked days are internal: the client sees only days with work done.
      .where(and(visible, eq(taskLogs.kind, "work"), sql`coalesce(${taskLogs.outcome}, 'done') in ('done','partial')`, between(taskLogs.day, period.start, period.end))), []),
    safe(db.select().from(seoChanges).where(and(eq(seoChanges.clientId, clientId), inArray(seoChanges.status, ["live", "verified"]), isNotNull(seoChanges.appliedAt), gte(seoChanges.appliedAt, start), lt(seoChanges.appliedAt, end))), []),
    safe(db.select().from(contentIdeas).where(and(eq(contentIdeas.clientId, clientId), eq(contentIdeas.type, "ctr_fix"), eq(contentIdeas.status, "done"), sql`(${contentIdeas.data}->'applied'->>'at')::timestamptz between ${start} and ${end}`, sql`${contentIdeas.data}->'applied'->>'undoneAt' is null`)), []),
    safe(db.select().from(adChanges).where(and(eq(adChanges.clientId, clientId), eq(adChanges.status, "live"), isNotNull(adChanges.appliedAt), gte(adChanges.appliedAt, start), lt(adChanges.appliedAt, end))), []),
    safe(db.select().from(socialPosts).where(and(eq(socialPosts.clientId, clientId), eq(socialPosts.status, "published"), isNotNull(socialPosts.publishedAt), gte(socialPosts.publishedAt, start), lt(socialPosts.publishedAt, end))), []),
    safe(db.select().from(gbpReviews).where(and(eq(gbpReviews.clientId, clientId), isNotNull(gbpReviews.reply), isNotNull(gbpReviews.repliedAt), gte(gbpReviews.repliedAt, start), lt(gbpReviews.repliedAt, end))), []),
    // Page changes made outside the Hub and logged by hand (Keyword Review, or the connector).
    safe(db.select({ url: seoReleases.url, changedOn: seoReleases.changedOn, note: seoReleases.note }).from(seoReleases).where(and(eq(seoReleases.clientId, clientId), eq(seoReleases.source, "outside"), between(seoReleases.changedOn, period.start, period.end))).orderBy(asc(seoReleases.url)), []),
    // Links built from the Off-page list. Those logged on a repeating task are already in that task's line; lost ones are left out.
    safe(db.select({ domain: offpageLinks.domain, day: offpageLinks.builtOn, url: offpageLinks.liveUrl, target: offpageLinks.targetUrl }).from(offpageLinks).where(and(eq(offpageLinks.clientId, clientId), eq(offpageLinks.status, "built"), ne(offpageLinks.source, "logged"), isNull(offpageLinks.taskId), sql`coalesce(${offpageLinks.state}, '') not in ('missing','gone')`, between(offpageLinks.builtOn, period.start, period.end))), []),
  ]);

  // Links logged in work entries on a finished task are part of that task's deliverables.
  const doneIds = new Set(done.map((t) => t.id));
  const entryLinks = new Map<string, WorkItem["links"]>();
  for (const e of entries) if (doneIds.has(e.task.id)) entryLinks.set(e.task.id, [...(entryLinks.get(e.task.id) ?? []), ...e.links]);
  const dedupe = (links: NonNullable<WorkItem["links"]>) => links.filter((l, i) => links.findIndex((x) => x.url === l.url) === i);

  const raw: Record<string, WorkItem[]> = {
    tasks: done.map((t) => ({ day: t.workDate ?? day(t.completedAt!), what: `${t.title} (${serviceLabel(t.service)})`, links: dedupe([...taskLinks(t), ...(entryLinks.get(t.id) ?? [])]).slice(0, 20) })),
    // Ongoing work: one line per day per repeating task, with that day's note and links.
    ongoing: entries.filter((e) => e.task.recurrence !== "none").map((e) => ({ day: e.day, what: `${e.task.title} (${serviceLabel(e.task.service)}, ${(recurrenceLabel(e.task) ?? "repeating").toLowerCase()})`, detail: [countLabel(e) && `${countLabel(e)} done`, e.note && shorten(e.note, 200)].filter(Boolean).join(" · ") || undefined, links: e.links.slice(0, 20) })),
    website: [
      ...site.map((ch) => { const d = describeChange(ch.field, ch.before, ch.after, ch.target); return { day: day(ch.appliedAt!), what: `${d.what} changed on ${path(ch.url)}`, detail: d.after ? shorten(d.after) : undefined }; }),
      ...fixes.map((f) => { const d = f.data as { page?: string; applied?: { at: string; after?: { title?: string } } }; return { day: day(d.applied!.at), what: `SEO title and description updated on ${path(d.page ?? "/")}`, detail: d.applied?.after?.title ? shorten(d.applied.after.title) : undefined }; }),
      ...outsideWork(outside),
    ],
    links: links.map((l) => ({ day: l.day!, what: `Link on ${l.domain}`, detail: l.target ? `To ${path(l.target)}` : undefined, links: l.url ? [{ url: l.url, label: "view" }] : [] })),
    ads: ads.map((a) => ({ day: day(a.appliedAt!), what: `${ACTION_LABEL[a.action] ?? a.title} · ${PLATFORM[a.platform] ?? a.platform}`, detail: shorten(a.title === ACTION_LABEL[a.action] ? a.reason : a.title, 160) || undefined })),
    social: posts.map((p) => ({ day: day(p.publishedAt!), what: `${p.platforms.map((x) => PLATFORM[x] ?? x).join(" + ")} post`, detail: shorten(p.content, 140), links: p.link ? [{ url: p.link, label: "view" }] : [] })),
    reviews: reviews.map((r) => ({ day: day(r.repliedAt!), what: answeredReview(r.rating, names ? r.reviewer : null), detail: shorten(names ? r.reply ?? "" : namelessReply(r.reply ?? "", r.reviewer), 160) })),
  };
  return shapeWork(raw);
}
