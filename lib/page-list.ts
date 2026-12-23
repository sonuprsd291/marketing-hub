import "server-only";
import { and, asc, eq, max } from "drizzle-orm";
import { db, indexStatus, sitemapFiles } from "./db";
import type { PageList } from "./page-address";

/** Every page the client's sitemap listed when it was last read. */
export async function pageList(clientId: string): Promise<PageList> {
  const [rows, [read]] = await Promise.all([
    db.select({ url: indexStatus.url }).from(indexStatus).where(and(eq(indexStatus.clientId, clientId), eq(indexStatus.inSitemap, true))).orderBy(asc(indexStatus.url)),
    db.select({ at: max(sitemapFiles.checkedAt) }).from(sitemapFiles).where(eq(sitemapFiles.clientId, clientId)),
  ]);
  return { pages: rows.map((r) => r.url), readAt: read?.at?.toISOString() ?? null };
}
