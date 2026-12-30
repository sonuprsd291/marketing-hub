import "server-only";
import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db, rankKeywords, seoKeywords, seoPages } from "./db";
import { isArticle } from "./seo-safe-rules";
import { trackedNow } from "./tracked-keywords";
import type { Owner } from "./internal-links-math";

const SELLS = new Set(["service", "product", "category", "location"]);
/** Phrases that have their own page: the approved keyword map first (main keywords, then supporting ones), then pages set in Rankings. */
export async function phraseOwners(clientId: string): Promise<{ owners: Owner[]; mapped: boolean }> {
  const pages = await db.select({ id: seoPages.id, url: seoPages.url, type: seoPages.pageType, main: seoPages.primaryKeyword, action: seoPages.action, into: seoPages.mergeInto }).from(seoPages).where(and(eq(seoPages.clientId, clientId), isNotNull(seoPages.approvedAt))).orderBy(asc(seoPages.sort), asc(seoPages.id));
  // A page being merged away hands its keywords to the page it goes into.
  const at = new Map(pages.flatMap((p) => { const url = p.action === "merge" ? p.into : p.url; return url && /^https?:/i.test(url) ? [[p.id, { ...p, url, sells: SELLS.has(p.type) && !isArticle(url), merged: p.action === "merge" }] as const] : []; }));
  const [kws, set] = await Promise.all([
    at.size ? db.select({ keyword: seoKeywords.keyword, pageId: seoKeywords.pageId }).from(seoKeywords).where(and(eq(seoKeywords.clientId, clientId), inArray(seoKeywords.pageId, [...at.keys()]), sql`(${seoKeywords.verdict} <> 'exclude' or 'page' = any(${seoKeywords.locked}))`)).orderBy(sql`coalesce(${seoKeywords.searches}, 0) desc`, asc(seoKeywords.keyword)) : [],
    db.select({ keyword: rankKeywords.keyword, url: rankKeywords.targetUrl }).from(rankKeywords).where(and(eq(rankKeywords.clientId, clientId), trackedNow, isNotNull(rankKeywords.targetUrl))),
  ]);
  const owners: Owner[] = [
    ...[...at.values()].filter((p) => p.main).map((p) => ({ phrase: p.main!, page: p.url, main: !p.merged, by: "map" as const, sells: p.sells })),
    ...kws.map((k) => { const p = at.get(k.pageId!)!; return { phrase: k.keyword, page: p.url, main: false, by: "map" as const, sells: p.sells }; }),
    ...set.filter((r) => /^https?:/i.test(r.url!)).map((r) => ({ phrase: r.keyword, page: r.url!, main: false, by: "rankings" as const, sells: !isArticle(r.url!) })),
  ];
  return { owners, mapped: at.size > 0 };
}
