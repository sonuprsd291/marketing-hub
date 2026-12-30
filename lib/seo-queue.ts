import "server-only";
import { staleIdeas } from "./idea-queue";
import { plannedPages } from "./planned-removals";
import { removedOnPurpose } from "./planned-removals-rules";
import { ideaProblems, loadAdvice } from "@/lib/advice";
import { targetKeywordsFor } from "./target-keywords";
import { and, asc, count, eq, gte, inArray, isNotNull, isNull, sql, desc } from "drizzle-orm";
import { requestList, type RequestMarks } from "./index-request-rules";
import { db, pageStats, keywordStats, seoIssues, seoChanges, contentIdeas, indexStatus, editorialEntries, seoReleases, seoPages, type Client } from "@/lib/db";
import { channelCondition } from "@/lib/channel-data";
import { canPropose } from "@/lib/onpage/proposals";
import { siteCtrCurve, type QueryRow } from "@/lib/ctr-benchmark";
import { clientBrandTerms, isBranded } from "@/lib/seo-insights-math";
import { today } from "@/lib/dates";
import { localDay, monday } from "@/lib/editorial-policy";
import { newPages } from "@/lib/new-page-rules";
import { crawlVerdict, type CrawlFacts } from "@/lib/crawl-math";
import { pageKeyOf } from "@/lib/seo-safe-rules";
import { buildQueue, ideaArea, queueOrder, type Busy, type QueueItem } from "@/lib/seo-queue-rules";

const TITLE_FIELDS = ["title", "meta", "og_title", "og_description"];
const thisMonday = () => monday(localDay(new Date(), "Asia/Kolkata"));

/** Articles written (past the topic stage) this week, per client. */
export async function articlesThisWeek(ids: string[]): Promise<Map<string, number>> {
  if (!ids.length) return new Map();
  const rows = await db.select({ clientId: editorialEntries.clientId, n: count() }).from(editorialEntries)
    .where(and(inArray(editorialEntries.clientId, ids), eq(editorialEntries.weekStart, thisMonday()), inArray(editorialEntries.status, ["planned", "scheduled", "writing", "review", "needs_review", "delivering", "delivered"])))
    .groupBy(editorialEntries.clientId).catch(() => []);
  return new Map(rows.map((r) => [r.clientId, Number(r.n)]));
}

/** This client's non-brand CTR by position, from the stored Search Console queries. */
const curveFor = (c: Client, rows: QueryRow[]) => { const terms = clientBrandTerms(c); return rows.length ? siteCtrCurve(rows, (q) => terms.length > 0 && isBranded(q, terms)) : null; };

/** The SEO to-do list for these clients, one item per page, high priority first. */
export async function seoQueue(clients: Client[]): Promise<{ items: (QueueItem & { clientName: string })[]; onTheWay: number; /** Pages left out because they changed recently. */ frozen: { clientId: string; url: string; freezeUntil: string }[] }> {
  const ids = clients.map((c) => c.id);
  if (!ids.length) return { items: [], onTheWay: 0, frozen: [] };
  const [pages, issues, ideas, changes, started, site, map, articles, queries, frozen] = await Promise.all([
    db.select().from(pageStats).where(inArray(pageStats.clientId, ids)),
    db.select({ id: seoIssues.id, clientId: seoIssues.clientId, url: seoIssues.url, kind: seoIssues.kind, source: seoIssues.source, severity: seoIssues.severity, title: seoIssues.title, detail: seoIssues.detail }).from(seoIssues).where(and(inArray(seoIssues.clientId, ids), eq(seoIssues.status, "open"))),
    db.select({ id: contentIdeas.id, clientId: contentIdeas.clientId, type: contentIdeas.type, title: contentIdeas.title, brief: contentIdeas.brief, keywords: contentIdeas.keywords, data: contentIdeas.data, createdAt: contentIdeas.createdAt, lastOpenedAt: contentIdeas.lastOpenedAt }).from(contentIdeas).where(and(inArray(contentIdeas.clientId, ids), channelCondition("seo"), eq(contentIdeas.status, "new"))).orderBy(desc(contentIdeas.createdAt)).limit(500),
    db.select({ clientId: seoChanges.clientId, url: seoChanges.url, field: seoChanges.field, source: seoChanges.source, status: seoChanges.status }).from(seoChanges).where(and(inArray(seoChanges.clientId, ids), inArray(seoChanges.status, ["draft", "approved", "queued", "live", "manual", "failed"]))),
    db.select({ clientId: contentIdeas.clientId, type: contentIdeas.type, data: contentIdeas.data }).from(contentIdeas).where(and(inArray(contentIdeas.clientId, ids), channelCondition("seo"), eq(contentIdeas.status, "approved"))).limit(500),
    db.select({ clientId: indexStatus.clientId, url: indexStatus.url, state: indexStatus.state, crawl: sql<CrawlFacts | null>`case when ${indexStatus.firstSeen} > now() - interval '30 days' then ${indexStatus.crawl} end`, firstSeen: indexStatus.firstSeen }).from(indexStatus).where(and(inArray(indexStatus.clientId, ids), eq(indexStatus.inSitemap, true))).catch(() => []),
    db.select({ clientId: seoPages.clientId, url: seoPages.url, keyword: seoPages.primaryKeyword, action: seoPages.action, approvedAt: seoPages.approvedAt, indexing: seoPages.indexing }).from(seoPages).where(and(inArray(seoPages.clientId, ids), isNotNull(seoPages.url))),
    articlesThisWeek(ids),
    db.select({ clientId: keywordStats.clientId, query: keywordStats.query, clicks: keywordStats.clicks, impressions: keywordStats.impressions, position: keywordStats.position }).from(keywordStats).where(inArray(keywordStats.clientId, ids)),
    db.select({ clientId: seoReleases.clientId, url: seoReleases.url, freezeUntil: seoReleases.freezeUntil }).from(seoReleases).where(and(inArray(seoReleases.clientId, ids), isNull(seoReleases.endedAt), gte(seoReleases.freezeUntil, today()))).orderBy(asc(seoReleases.freezeUntil)),
  ]);
  const [targetMap, advice, broken, stale, planned] = await Promise.all([targetKeywordsFor(ids), loadAdvice(ids), ideaProblems(ideas), staleIdeas(ideas), Promise.all(ids.map(async (id) => [id, await plannedPages(id)] as const)).then((x) => new Map(x))]);
  const pageOf = (d: Record<string, unknown>) => (typeof d.page === "string" ? d.page : typeof d.sourceUrl === "string" ? d.sourceUrl : null);
  const toolOf = (d: Record<string, unknown>) => (typeof d.tool === "string" ? d.tool : null);
  const items = clients.flatMap((c) => {
    const busy: Busy[] = [
      ...changes.filter((x) => x.clientId === c.id).map((x): Busy => ({ page: x.url, area: x.source === "refresh" ? "content" : TITLE_FIELDS.includes(x.field) ? "title" : "problem" })),
      ...started.filter((x) => x.clientId === c.id && pageOf(x.data)).map((x): Busy => { const a = ideaArea({ type: x.type, tool: toolOf(x.data) }); return { page: pageOf(x.data)!, area: a === "title" || a === "content" ? a : "problem" }; }),
    ];
    const mine = site.filter((r) => r.clientId === c.id), rows = map.filter((r) => r.clientId === c.id), ownPages = pages.filter((p) => p.clientId === c.id);
    const fresh = newPages({
      index: mine.map((r) => ({ url: r.url, state: r.state, firstSeen: r.firstSeen, ok: ["ok", null].includes(crawlVerdict(r.url, r.crawl)) })),
      made: rows.flatMap((r) => (r.action === "new" && typeof r.indexing.publishedAt === "string" ? [{ url: r.url!, on: r.indexing.publishedAt }] : [])),
      shown: ownPages.filter((p) => p.impressions > 0).map((p) => p.page), today: today(),
    }), waiting = new Set(fresh.map((f) => pageKeyOf(f.url)));
    return buildQueue({
      clientId: c.id, searchConsole: Boolean(c.gscSiteUrl), ctrCurve: curveFor(c, queries.filter((k) => k.clientId === c.id)),
      pages: ownPages, fresh, mainKeywords: rows.flatMap((r) => (r.keyword ? [{ url: r.url!, keyword: r.keyword, approved: !!r.approvedAt }] : [])),
      issues: issues.filter((i) => i.clientId === c.id && !((i.kind === "http_error" || i.kind === "bing_crawl_issue") && removedOnPurpose(i, planned.get(c.id)!))).map((i) => ({ ...i, proposable: canPropose(i) })),
      ideas: ideas.filter((i) => i.clientId === c.id && !broken.has(i.id) && !stale.has(i.id)).map((i) => ({ id: i.id, type: i.type, title: i.title, brief: i.brief, page: pageOf(i.data), tool: toolOf(i.data) })),
      busy, frozen: frozen.filter((f) => f.clientId === c.id), askAgain: rows.filter((r) => requestList(r.indexing as RequestMarks, today()) === "today").length, notIndexed: mine.filter((r) => r.state === "not_indexed" && !waiting.has(pageKeyOf(r.url))).length, articlesThisWeek: articles.get(c.id) ?? 0,
      // Rankings data first (live check or Search Console per keyword); the search-terms snapshot only fills a keyword with no ranking data yet.
      targets: (targetMap.get(c.id) ?? []).filter((t) => !advice.get(c.id)?.keyword(t.keyword)).map((t) => { if (t.checked) return t; const k = queries.find((x) => x.clientId === c.id && x.query.toLowerCase() === t.keyword); return k ? { ...t, position: k.position, impressions: k.impressions, checked: true } : t; }),
    }).map((i) => {
      // Rules about wording belong beside work that writes words, not beside a missing image or a broken page.
      const own = (i.jobs ?? [i]).every((j) => j.kind === "problem" || j.kind === "index") ? [] : advice.get(c.id)?.remind(i.mainKeyword ?? i.suggestedKeyword ?? i.target?.keyword ?? i.title) ?? [];
      return { ...i, ...(own.length ? { rules: own } : {}), clientName: c.name }; });
  }).sort(queueOrder);
  // "On the way": drafted, approved or queued, not yet live.
  return { items, onTheWay: changes.filter((x) => ["draft", "approved", "queued"].includes(x.status)).length + started.length, frozen };
}
