import "server-only";
import { and, eq, inArray, ne, or, sql } from "drizzle-orm";
import { db, contentIdeas, indexStatus, pageStats, seoPages, seoReleases, type Client } from "./db";
import { channelCondition } from "./channel-data";
import { today } from "./dates";
import { urlKey, DAILY_SITE, type CrawlFacts } from "./crawl-math";
import { acceptCopy, changeLines, finishes, partsText, withSavedCopy, type PageChange, type PageCopy } from "./page-change-rules";
import { pageKeyOf } from "./seo-safe-rules";
import { ideaArea, pagePath } from "./seo-queue-rules";
import { logOutsideChange } from "./seo-safe";

/** Has the Hub a change of this page on record since that day? (Made through the Hub, or logged by hand.) */
export async function knownChanges(clientId: string): Promise<(url: string) => (since: string) => boolean> {
  const rows = await db.select({ key: seoReleases.key, on: sql<string>`max(${seoReleases.changedOn})::text` }).from(seoReleases).where(eq(seoReleases.clientId, clientId)).groupBy(seoReleases.key);
  const last = new Map(rows.map((r) => [r.key, r.on]));
  return (url) => { const on = last.get(pageKeyOf(url)); return (since) => !!on && on >= since; };
}
/** Which working pages are read every day: the whole site, or on a large site the pages in the Keyword Review and the ones people find. */
export async function dailyPages(clientId: string, siteSize: number): Promise<(url: string) => boolean> {
  if (siteSize <= DAILY_SITE) return () => true;
  const [a, b] = await Promise.all([
    db.select({ url: seoPages.url }).from(seoPages).where(eq(seoPages.clientId, clientId)),
    db.select({ url: pageStats.page }).from(pageStats).where(eq(pageStats.clientId, clientId)).orderBy(sql`${pageStats.impressions} desc`).limit(DAILY_SITE),
  ]);
  const keys = new Set([...a, ...b].flatMap((r) => (r.url ? [urlKey(r.url)] : [])));
  return (url) => keys.has(urlKey(url));
}
/** Saves today's page check and compares it with the saved copy. */
export async function saveCrawl(row: { id: string; url: string; crawl: CrawlFacts | null; crawledAt: Date | null }, crawl: CrawlFacts, known: (url: string) => (since: string) => boolean) {
  await db.update(indexStatus).set({ crawl: withSavedCopy(row.crawl, row.crawledAt?.toISOString().slice(0, 10) ?? null, crawl, today(), known(row.url)), crawledAt: new Date() }).where(eq(indexStatus.id, row.id));
}

export type ChangedPage = { id: string; clientId: string; url: string; on: string; what: string; lines: ReturnType<typeof changeLines> };
type Full = CrawlFacts & { saved: PageCopy; changed: PageChange };
const rowsOf = (where: ReturnType<typeof and>) => db.select({ id: indexStatus.id, clientId: indexStatus.clientId, url: indexStatus.url, crawl: indexStatus.crawl }).from(indexStatus)
  .where(and(where, sql`${indexStatus.crawl} ? 'changed'`, or(eq(indexStatus.inSitemap, true), ne(indexStatus.origin, "sitemap"))));
/** Live pages that no longer look like their saved copy, without a change on record that explains it. Newest first. */
export async function changedPages(clientIds: string[]): Promise<ChangedPage[]> {
  if (!clientIds.length) return [];
  const rows = await rowsOf(and(inArray(indexStatus.clientId, clientIds)));
  const known = new Map(await Promise.all([...new Set(rows.map((r) => r.clientId))].map(async (id) => [id, await knownChanges(id)] as const)));
  return rows.flatMap((r) => {
    const c = r.crawl as Full | null;
    return !c?.changed || !c.saved || known.get(r.clientId)!(r.url)(c.saved.seen) ? [] : [{ id: r.id, clientId: r.clientId, url: r.url, on: c.changed.on, what: partsText(c.changed.parts), lines: changeLines(c.saved, c, c.changed.parts) }];
  }).sort((a, b) => b.on.localeCompare(a.on) || a.url.localeCompare(b.url));
}

/**
 * A person says what the change was. Done: it is logged like any work outside the Hub (numbers from before, a four-week
 * freeze, then the comparison) and open work it finishes is closed. Otherwise the new version is simply saved.
 */
export async function settleChanges(c: Client, ids: string[], done: boolean, by: string): Promise<number> {
  if (!ids.length) throw new Error("Tick at least one page.");
  const rows = (await rowsOf(and(eq(indexStatus.clientId, c.id), inArray(indexStatus.id, ids)))).filter((r) => r.crawl?.changed);
  if (!rows.length) throw new Error("These pages are already marked.");
  const ideas = done ? await db.select().from(contentIdeas).where(and(eq(contentIdeas.clientId, c.id), channelCondition("seo"), eq(contentIdeas.status, "approved"))) : [];
  const one = async (r: (typeof rows)[number]) => {
    const { on, parts } = r.crawl!.changed!;
    if (done) {
      await logOutsideChange(c, { urls: [r.url], changedOn: on, reason: `Changed on the website: ${partsText(parts)}. Noticed by the daily page check.`, by });
      const closes = finishes(parts), now = new Date().toISOString();
      for (const i of ideas) {
        const page = typeof i.data.page === "string" ? i.data.page : typeof i.data.sourceUrl === "string" ? i.data.sourceUrl : null, area = ideaArea({ type: i.type, tool: typeof i.data.tool === "string" ? i.data.tool : null });
        if (!page || i.data.tool === "links" || pagePath(page) !== pagePath(r.url) || !((area === "title" && closes.title) || (area === "content" && closes.content))) continue;
        await db.update(contentIdeas).set({ status: "done", data: { ...i.data, appliedAt: i.data.appliedAt ?? now, doneAt: now, liveVia: "outside" } }).where(eq(contentIdeas.id, i.id));
      }
    }
    await db.update(indexStatus).set({ crawl: acceptCopy(r.crawl!, today()) }).where(eq(indexStatus.id, r.id));
  };
  // A few pages at a time: a group can hold hundreds. One that fails stays on the list, the others are saved.
  let saved = 0, failed: unknown = null;
  for (let i = 0; i < rows.length; i += 5) for (const x of await Promise.allSettled(rows.slice(i, i + 5).map(one))) { if (x.status === "fulfilled") saved++; else failed ??= x.reason; }
  if (failed && !saved) throw failed;
  return saved;
}
