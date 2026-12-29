import "server-only";
import { and, eq, isNotNull } from "drizzle-orm";
import { db, seoPages } from "./db";
import { pageKeywordLookup } from "./page-keyword-rules";
import { targetKeywords } from "./target-keywords";
import type { Advice } from "./advice-rules";

/** Each page's main (or suggested) keyword for one client. Keywords the client's rules exclude are never suggested. */
export async function pageKeywords(clientId: string, advice?: Advice) {
  const [rows, tracked] = await Promise.all([db.select({ url: seoPages.url, keyword: seoPages.primaryKeyword, approvedAt: seoPages.approvedAt }).from(seoPages).where(and(eq(seoPages.clientId, clientId), isNotNull(seoPages.url), isNotNull(seoPages.primaryKeyword))), targetKeywords(clientId)]);
  return pageKeywordLookup(rows.map((r) => ({ url: r.url!, keyword: r.keyword!, approved: !!r.approvedAt })), tracked.filter((t) => !advice?.keyword(t.keyword)));
}
