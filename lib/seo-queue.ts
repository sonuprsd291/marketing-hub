import "server-only";
import { ideaProblems, loadAdvice } from "@/lib/advice";
import { targetKeywordsFor } from "./target-keywords";
import { and, asc, count, eq, gte, inArray, isNull } from "drizzle-orm";
import { db, pageStats, keywordStats, seoIssues, seoChanges, contentIdeas, indexStatus, editorialEntries, seoReleases, type Client } from "@/lib/db";
import { channelCondition } from "@/lib/channel-data";
import { canPropose } from "@/lib/onpage/proposals";
import { siteCtrCurve, type QueryRow } from "@/lib/ctr-benchmark";
import { clientBrandTerms, isBranded } from "@/lib/seo-insights-math";
import { today } from "@/lib/dates";
import { localDay, monday } from "@/lib/editorial-policy";
import { buildQueue, ideaArea, type Busy, type QueueItem } from "@/lib/seo-queue-rules";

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

/** The SEO to-do list for these clients, biggest impact first. */
export async function seoQueue(clients: Client[]): Promise<{ items: (QueueItem & { clientName: string })[]; onTheWay: number; /** Pages left out because they changed recently. */ frozen: { clientId: string; url: string; freezeUntil: string }[] }> {
  const ids = clients.map((c) => c.id);
  if (!ids.length) return { items: [], onTheWay: 0, frozen: [] };
  const [pages, issues, ideas, changes, started, unindexed, articles, queries, frozen] = await Promise.all([
    db.select().from(pageStats).where(inArray(pageStats.clientId, ids)),
    db.select({ id: seoIssues.id, clientId: seoIssues.clientId, url: seoIssues.url, kind: seoIssues.kind, source: seoIssues.source, severity: seoIssues.severity, title: seoIssues.title, detail: seoIssues.detail }).from(seoIssues).where(and(inArray(seoIssues.clientId, ids), eq(seoIssues.status, "open"))),
    db.select({ id: contentIdeas.id, clientId: contentIdeas.clientId, type: contentIdeas.type, title: contentIdeas.title, brief: contentIdeas.brief, keywords: contentIdeas.keywords, data: contentIdeas.data }).from(contentIdeas).where(and(inArray(contentIdeas.clientId, ids), channelCondition("seo"), eq(contentIdeas.status, "new"))).limit(500),
    db.select({ clientId: seoChanges.clientId, url: seoChanges.url, field: seoChanges.field, source: seoChanges.source, status: seoChanges.status }).from(seoChanges).where(and(inArray(seoChanges.clientId, ids), inArray(seoChanges.status, ["draft", "approved", "queued", "live", "manual", "failed"]))),
    db.select({ clientId: contentIdeas.clientId, type: contentIdeas.type, data: contentIdeas.data }).from(contentIdeas).where(and(inArray(contentIdeas.clientId, ids), channelCondition("seo"), eq(contentIdeas.status, "approved"))).limit(500),
    db.select({ clientId: indexStatus.clientId, n: count() }).from(indexStatus).where(and(inArray(indexStatus.clientId, ids), eq(indexStatus.state, "not_indexed"), eq(indexStatus.inSitemap, true))).groupBy(indexStatus.clientId).catch(() => []),
    articlesThisWeek(ids),
    db.select({ clientId: keywordStats.clientId, query: keywordStats.query, clicks: keywordStats.clicks, impressions: keywordStats.impressions, position: keywordStats.position }).from(keywordStats).where(inArray(keywordStats.clientId, ids)),
    db.select({ clientId: seoReleases.clientId, url: seoReleases.url, freezeUntil: seoReleases.freezeUntil }).from(seoReleases).where(and(inArray(seoReleases.clientId, ids), isNull(seoReleases.endedAt), gte(seoReleases.freezeUntil, today()))).orderBy(asc(seoReleases.freezeUntil)),
  ]);
  const [targetMap, advice, broken] = await Promise.all([targetKeywordsFor(ids), loadAdvice(ids), ideaProblems(ideas)]);
  const pageOf = (d: Record<string, unknown>) => (typeof d.page === "string" ? d.page : typeof d.sourceUrl === "string" ? d.sourceUrl : null);
  const toolOf = (d: Record<string, unknown>) => (typeof d.tool === "string" ? d.tool : null);
  const items = clients.flatMap((c) => {
    const busy: Busy[] = [
      ...changes.filter((x) => x.clientId === c.id).map((x): Busy => ({ page: x.url, area: x.source === "refresh" ? "content" : TITLE_FIELDS.includes(x.field) ? "title" : "problem" })),
      ...started.filter((x) => x.clientId === c.id && pageOf(x.data)).map((x): Busy => { const a = ideaArea({ type: x.type, tool: toolOf(x.data) }); return { page: pageOf(x.data)!, area: a === "title" || a === "content" ? a : "problem" }; }),
    ];
    return buildQueue({
      clientId: c.id, searchConsole: Boolean(c.gscSiteUrl), ctrCurve: curveFor(c, queries.filter((k) => k.clientId === c.id)),
      pages: pages.filter((p) => p.clientId === c.id),
      issues: issues.filter((i) => i.clientId === c.id).map((i) => ({ ...i, proposable: canPropose(i) })),
      ideas: ideas.filter((i) => i.clientId === c.id && !broken.has(i.id)).map((i) => ({ id: i.id, type: i.type, title: i.title, brief: i.brief, page: pageOf(i.data), tool: toolOf(i.data) })),
      busy, frozen: frozen.filter((f) => f.clientId === c.id), notIndexed: Number(unindexed.find((u) => u.clientId === c.id)?.n ?? 0), articlesThisWeek: articles.get(c.id) ?? 0,
      // Rankings data first (live check or Search Console per keyword); the search-terms snapshot only fills a keyword with no ranking data yet.
      targets: (targetMap.get(c.id) ?? []).filter((t) => !advice.get(c.id)?.keyword(t.keyword)).map((t) => { if (t.checked) return t; const k = queries.find((x) => x.clientId === c.id && x.query.toLowerCase() === t.keyword); return k ? { ...t, position: k.position, impressions: k.impressions, checked: true } : t; }),
    }).map((i) => { const own = advice.get(c.id)?.remind(i.target?.keyword ?? i.title) ?? []; return { ...i, why: own.length ? `${i.why} Client rule: ${own.join(" ")}` : i.why, clientName: c.name }; });
  }).sort((a, b) => (a.target?.level === "main" ? 0 : a.target ? 1 : 2) - (b.target?.level === "main" ? 0 : b.target ? 1 : 2) || b.gain - a.gain);
  // "On the way": drafted, approved or queued, not yet live.
  return { items, onTheWay: changes.filter((x) => ["draft", "approved", "queued"].includes(x.status)).length + started.length, frozen };
}
