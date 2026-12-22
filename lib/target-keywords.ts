import "server-only";
import { and, asc, gte, inArray, lte, sql } from "drizzle-orm";
import { db, rankKeywords, rankHistory, serpRanks } from "./db";
import { trackedNow } from "./tracked-keywords";
import { targetReportRows, targetStatus, type TargetKeyword, type TargetReportRow } from "./target-keywords-math";

/**
 * The client's target keywords (tracked in Rankings), main ones first, each with the page that ranked for it most recently
 * (live check or Search Console, last 30 days). Empty when nothing is tracked.
 */
export async function targetKeywordsFor(clientIds: string[]): Promise<Map<string, TargetKeyword[]>> {
  const out = new Map<string, TargetKeyword[]>();
  if (!clientIds.length) return out;
  const kws = await db.select().from(rankKeywords).where(and(inArray(rankKeywords.clientId, clientIds), trackedNow)).orderBy(asc(rankKeywords.keyword));
  if (!kws.length) return out;
  const ids = kws.map((k) => k.id), since = sql`current_date - 30`;
  const [live, gsc] = await Promise.all([
    db.select({ id: serpRanks.keywordId, date: serpRanks.date, page: serpRanks.url, position: serpRanks.position }).from(serpRanks).where(and(inArray(serpRanks.keywordId, ids), gte(serpRanks.date, since))),
    db.select({ id: rankHistory.keywordId, date: rankHistory.date, page: rankHistory.page, position: rankHistory.position, impressions: rankHistory.impressions }).from(rankHistory).where(and(inArray(rankHistory.keywordId, ids), gte(rankHistory.date, since))),
  ]);
  // Latest day wins; on the same day the live check (a real results page) wins.
  const pageOf = new Map<string, { date: string; page: string }>();
  for (const r of [...gsc, ...live]) { const d = String(r.date), cur = pageOf.get(r.id); if (r.page && (!cur || d >= cur.date)) pageOf.set(r.id, { date: d, page: r.page }); }
  const group = <T extends { id: string }>(rows: T[]) => { const m = new Map<string, T[]>(); for (const r of rows) m.set(r.id, [...(m.get(r.id) ?? []), r]); return m; };
  const liveBy = group(live), gscBy = group(gsc), today = new Date().toISOString().slice(0, 10);
  for (const k of kws) {
    const st = targetStatus((liveBy.get(k.id) ?? []).map((r) => ({ date: String(r.date), position: r.position })), (gscBy.get(k.id) ?? []).map((r) => ({ date: String(r.date), position: r.position, impressions: r.impressions })), today);
    out.set(k.clientId, [...(out.get(k.clientId) ?? []), { keyword: k.keyword, main: k.main, group: k.groupName, page: pageOf.get(k.id)?.page ?? null, ...st }]);
  }
  for (const [id, list] of out) out.set(id, list.sort((a, b) => Number(b.main) - Number(a.main)));
  return out;
}

export async function targetKeywords(clientId: string): Promise<TargetKeyword[]> {
  return (await targetKeywordsFor([clientId])).get(clientId) ?? [];
}

/** Marks keywords as main (or not). */
export async function setMainKeywords(clientId: string, ids: string[], main: boolean) {
  if (!ids.length) return 0;
  return (await db.update(rankKeywords).set({ main }).where(and(sql`${rankKeywords.clientId} = ${clientId}`, inArray(rankKeywords.id, ids))).returning({ id: rankKeywords.id })).length;
}
export const mainKeywordCount = async (clientId: string) => (await db.select({ id: rankKeywords.id }).from(rankKeywords).where(sql`${rankKeywords.clientId} = ${clientId} and ${rankKeywords.main}`)).length;

/** Target keyword positions (Search Console, impression-weighted) for a report period vs the one before. Empty when nothing is tracked. */
export async function reportTargets(clientId: string, cur: { start: string; end: string }, prev: { start: string; end: string }): Promise<TargetReportRow[]> {
  const kws = await db.select().from(rankKeywords).where(and(sql`${rankKeywords.clientId} = ${clientId}`, trackedNow));
  if (!kws.length) return [];
  const from = prev.start < cur.start ? prev.start : cur.start, to = prev.end > cur.end ? prev.end : cur.end;
  const rows = await db.select({ id: rankHistory.keywordId, date: rankHistory.date, position: rankHistory.position, impressions: rankHistory.impressions }).from(rankHistory)
    .where(and(inArray(rankHistory.keywordId, kws.map((k) => k.id)), gte(rankHistory.date, from), lte(rankHistory.date, to)));
  const by = new Map<string, { date: string; position: number; impressions: number }[]>();
  for (const r of rows) by.set(r.id, [...(by.get(r.id) ?? []), { date: String(r.date), position: r.position, impressions: r.impressions }]);
  return targetReportRows(kws.map((k) => ({ keyword: k.keyword, main: k.main, points: by.get(k.id) ?? [] })), cur, prev);
}
