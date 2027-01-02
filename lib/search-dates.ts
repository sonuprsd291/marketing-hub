import "server-only";
import { and, between, eq, inArray, or, sql } from "drizzle-orm";
import { db, metricsDaily, settings } from "./db";
import { historyKey, parseHistory } from "./data-history";
import { indiaDay, type Range } from "./dates";
import { fairDates, rangeTotals, sentUntil, type FairDates, type RangeTotals } from "./seo-number-rules";

/**
 * Clicks and views from a search engine, on days that can be compared. Every screen, report and the connector take the dates from here, so a recent
 * period never looks like a drop only because its last days have not arrived, and two pages never give two answers.
 */
export type SearchSource = "gsc" | "bing";

/** Up to which day Google (or Bing) has sent figures, by client. A client without any is left out. */
export async function sentDays(ids: string[], source: SearchSource): Promise<Map<string, string>> {
  const [last, history] = await Promise.all([
    db.select({ clientId: metricsDaily.clientId, day: sql<string>`max(${metricsDaily.date})::text` }).from(metricsDaily).where(and(inArray(metricsDaily.clientId, ids), eq(metricsDaily.source, source))).groupBy(metricsDaily.clientId),
    db.select({ key: settings.key, value: settings.value }).from(settings).where(inArray(settings.key, ids.map((id) => historyKey(id, source)))),
  ]);
  const synced = new Map(history.map((h) => [h.key, parseHistory(h.value).lastSuccess]));
  return new Map(last.flatMap((r) => { const at = synced.get(historyKey(r.clientId, source)), day = sentUntil(r.day, at && indiaDay(new Date(at))); return day ? [[r.clientId, day] as const] : []; }));
}

/** The chosen dates and the ones before, cut to the same days when Google is behind. */
export async function searchDates(clientId: string, current: Range, previous: Range, source: SearchSource = "gsc"): Promise<FairDates> {
  return fairDates((await sentDays([clientId], source)).get(clientId), current, previous);
}

/** Totals by client for the chosen dates, with what can be compared. A client without figures for them is left out. */
export async function searchTotals(ids: string[], current: Range, previous: Range, source: SearchSource = "gsc"): Promise<Map<string, RangeTotals>> {
  if (!ids.length) return new Map();
  const [sent, rows] = await Promise.all([
    sentDays(ids, source),
    db.select({ clientId: metricsDaily.clientId, date: metricsDaily.date, clicks: metricsDaily.clicks, impressions: metricsDaily.impressions, positionSum: metricsDaily.positionSum }).from(metricsDaily)
      .where(and(eq(metricsDaily.source, source), inArray(metricsDaily.clientId, ids), or(between(metricsDaily.date, current.start, current.end), between(metricsDaily.date, previous.start, previous.end)))),
  ]);
  return new Map(ids.flatMap((id) => { const t = rangeTotals(rows.filter((r) => r.clientId === id), current, previous, sent.get(id)); return t ? [[id, t] as const] : []; }));
}
