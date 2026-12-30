import "server-only";
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { db, indexStatus, seoChanges, seoReleases } from "./db";
import { newestDay } from "./page-advice-rules";
import { pageKeyOf } from "./seo-safe-rules";
import { urlKey } from "./crawl-math";

const day = (d: Date | null | undefined) => (d ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d) : null);
/** When the Hub last saw this page change, and Google's last recorded visit. */
export async function pageDates(clientId: string, page: string): Promise<{ changed: string | null; lastVisit: Date | null }> {
  const [releases, changes, [index]] = await Promise.all([
    db.select({ on: seoReleases.changedOn }).from(seoReleases).where(and(eq(seoReleases.clientId, clientId), eq(seoReleases.key, pageKeyOf(page)))).orderBy(desc(seoReleases.changedOn)).limit(1),
    db.select({ url: seoChanges.url, at: seoChanges.appliedAt }).from(seoChanges).where(and(eq(seoChanges.clientId, clientId), inArray(seoChanges.status, ["live", "verified"]), isNotNull(seoChanges.appliedAt))).orderBy(desc(seoChanges.appliedAt)).limit(500),
    db.select({ crawl: indexStatus.crawl, lastVisit: indexStatus.lastCrawl }).from(indexStatus).where(and(eq(indexStatus.clientId, clientId), eq(indexStatus.url, page))).limit(1),
  ]);
  return { changed: newestDay([releases[0]?.on, day(changes.find((c) => urlKey(c.url) === urlKey(page))?.at), index?.crawl?.changed?.on]), lastVisit: index?.lastVisit ?? null };
}
