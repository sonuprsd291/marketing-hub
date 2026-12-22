import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { db, rankKeywords, seoKeywords } from "./db";

/**
 * Excluded in the keyword sheet = tracking is paused: no checks, no rankings row, no to-do item, not in reports. The saved
 * positions stay, so tracking carries on where it stopped if the keyword is kept again. A main keyword stays tracked when
 * only the Hub excluded it (its note starts with "Auto: "): a person decides about those.
 */
const excluded = sql`exists (select 1 from ${seoKeywords} where ${seoKeywords.clientId} = ${rankKeywords.clientId} and ${seoKeywords.keyword} = ${rankKeywords.keyword} and ${seoKeywords.verdict} = 'exclude' and not (${rankKeywords.main} and coalesce(${seoKeywords.note}, '') like 'Auto: %'))`;
/** For the where of any query on rank_keywords that checks, lists or reports positions. */
export const trackedNow = sql`not ${excluded}`;

export const pausedKeywords = async (clientId: string) =>
  (await db.select({ keyword: rankKeywords.keyword }).from(rankKeywords).where(and(eq(rankKeywords.clientId, clientId), excluded)).orderBy(asc(rankKeywords.keyword))).map((k) => k.keyword);
