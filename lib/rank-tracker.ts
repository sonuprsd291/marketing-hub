import "server-only";
import { wholePage } from "./gsc-page-sql";
import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { db, clients, rankKeywords, rankHistory, keywordStats, alerts, gscFacts, pageStats, serpResults, type Client } from "./db";
import { siteRates } from "./ctr-benchmark";
import { gscQuery } from "./integrations/google";
import { adviceOf } from "./advice";
import { daysAgo, today } from "./dates";
import { trackedNow } from "./tracked-keywords";
import { liveHistory } from "./keyword-data";
import { liveDrop } from "./keyword-data-math";
import { dailyRanks, keywordRegexes, normKeyword, summarise, isBigDrop, bucketOf, type RankSummary, type GroupedKeyword } from "./rank-math";
import { ownPages, serpCompetitors, RANK_WINDOW_DAYS, type OwnPage, type Competitor } from "./rank-insight-math";
import { fight, siteTopics } from "./page-topic-rules";
import { countryName } from "./gsc-store-math";
import { NOT_SHOWING } from "./seo-number-rules";
import { emptyChecked } from "./alert-recheck-rules";
import { latestAlerts, saveCheck } from "./alert-store";
import { rankDropCheck } from "./rank-drop-rules";
import { rankBasis, rankPoints, type RankBasis } from "./rank-points";

export const MAX_KEYWORDS = 500;
/** How often this site's pages are clicked for their position, from the last 28 days. */
export const clickRates = async (clientId: string) => siteRates(await db.select({ page: pageStats.page, clicks: pageStats.clicks, impressions: pageStats.impressions, position: pageStats.position }).from(pageStats).where(eq(pageStats.clientId, clientId)));

/** Pulls daily Google positions for this client's tracked keywords from Search Console and stores them. */
export async function syncRanks(c: Pick<Client, "id" | "gscSiteUrl">, days = 10, only?: string[]) {
  if (!c.gscSiteUrl) return null;
  const list = only ?? (await db.select({ keyword: rankKeywords.keyword }).from(rankKeywords).where(and(eq(rankKeywords.clientId, c.id), trackedNow))).map((k) => k.keyword);
  if (!list.length) return "0 keywords";
  const ids = new Map((await db.select().from(rankKeywords).where(and(eq(rankKeywords.clientId, c.id), inArray(rankKeywords.keyword, list)))).map((k) => [k.keyword, k.id]));
  const range = { startDate: daysAgo(days + 2), endDate: daysAgo(2) };
  let saved = 0;
  for (const expression of keywordRegexes(list)) {
    const q = (dimensions: string[]) => gscQuery(c.gscSiteUrl!, { ...range, dimensions, rowLimit: 25000, dimensionFilterGroups: [{ groupType: "and", filters: [{ dimension: "query", operator: "includingRegex", expression }] }] });
    const [rows, queryRows, deviceRows] = await Promise.all([q(["date", "query", "page"]), q(["date", "query"]), q(["date", "query", "device"])]);
    const values = dailyRanks(rows, queryRows, deviceRows).flatMap((r) => { const keywordId = ids.get(normKeyword(r.query)); return keywordId ? [{ keywordId, date: r.date, position: r.position, clicks: r.clicks, impressions: r.impressions, page: r.page, mobilePosition: r.mobile ?? null, desktopPosition: r.desktop ?? null }] : []; });
    for (let i = 0; i < values.length; i += 500) {
      await db.insert(rankHistory).values(values.slice(i, i + 500)).onConflictDoUpdate({
        target: [rankHistory.keywordId, rankHistory.date],
        set: { position: sql`excluded.position`, clicks: sql`excluded.clicks`, impressions: sql`excluded.impressions`, page: sql`excluded.page`, mobilePosition: sql`excluded.mobile_position`, desktopPosition: sql`excluded.desktop_position` },
      });
    }
    saved += values.length;
  }
  return `${list.length} keywords, ${saved} daily positions`;
}

/**
 * Adds keywords (already cleaned) and loads their last 90 days so the chart starts full.
 * A keyword that is already tracked is moved to the given group instead (when one is given).
 */
export async function addKeywords(c: Client, items: GroupedKeyword[], main = false) {
  const existing = new Map((await db.select({ id: rankKeywords.id, keyword: rankKeywords.keyword, groupName: rankKeywords.groupName }).from(rankKeywords).where(eq(rankKeywords.clientId, c.id))).map((k) => [k.keyword, k]));
  const moves = items.filter((i) => i.group && existing.has(i.keyword) && existing.get(i.keyword)!.groupName !== i.group);
  for (const g of new Set(moves.map((m) => m.group!))) await setKeywordGroup(c.id, moves.filter((m) => m.group === g).map((m) => existing.get(m.keyword)!.id), g);
  // Excluded keywords are paused, so they don't use up the limit.
  const used = await db.$count(rankKeywords, and(eq(rankKeywords.clientId, c.id), trackedNow));
  const fresh = items.filter((i) => !existing.has(i.keyword)).slice(0, Math.max(0, MAX_KEYWORDS - used));
  const rows = fresh.length ? await db.insert(rankKeywords).values(fresh.map((i) => ({ clientId: c.id, keyword: i.keyword, groupName: i.group, main }))).onConflictDoNothing().returning() : [];
  // Ticking "main" when adding also promotes keywords that were already tracked.
  if (main) { const again = items.filter((i) => existing.has(i.keyword)).map((i) => existing.get(i.keyword)!.id); if (again.length) await db.update(rankKeywords).set({ main: true }).where(and(eq(rankKeywords.clientId, c.id), inArray(rankKeywords.id, again))); }
  // Keywords stay saved even if Search Console can't be read right now; the daily sync fills them in.
  const syncError: string | null = rows.length && c.gscSiteUrl ? await syncRanks(c, 90, rows.map((r) => r.keyword)).then(() => null, (e: unknown) => (e instanceof Error ? e.message : String(e))) : null;
  return { added: rows.length, moved: moves.length, skipped: items.length - rows.length - moves.length, syncError };
}

/** Sets the page meant to rank for these keywords (null clears it). */
export async function setKeywordTarget(clientId: string, ids: string[], url: string | null) {
  if (!ids.length) return 0;
  return (await db.update(rankKeywords).set({ targetUrl: url }).where(and(eq(rankKeywords.clientId, clientId), inArray(rankKeywords.id, ids))).returning({ id: rankKeywords.id })).length;
}

/** Puts keywords in a group (null = ungrouped). */
export async function setKeywordGroup(clientId: string, ids: string[], group: string | null) {
  if (!ids.length) return 0;
  return (await db.update(rankKeywords).set({ groupName: group }).where(and(eq(rankKeywords.clientId, clientId), inArray(rankKeywords.id, ids))).returning({ id: rankKeywords.id })).length;
}

/** Renames a group, or merges it into another one with that name; null ungroups its keywords. */
export async function renameKeywordGroup(clientId: string, from: string, to: string | null) {
  return (await db.update(rankKeywords).set({ groupName: to }).where(and(eq(rankKeywords.clientId, clientId), eq(rankKeywords.groupName, from))).returning({ id: rankKeywords.id })).length;
}

export const removeKeyword = (clientId: string, id: string) => db.delete(rankKeywords).where(and(eq(rankKeywords.clientId, clientId), eq(rankKeywords.id, id)));
export const removeKeywords = async (clientId: string, ids: string[]) => ids.length ? (await db.delete(rankKeywords).where(and(eq(rankKeywords.clientId, clientId), inArray(rankKeywords.id, ids))).returning({ id: rankKeywords.id })).length : 0;

export type TrackedKeyword = { id: string; keyword: string; group: string | null; main: boolean; target: string | null; createdAt: Date } & RankSummary;

/**
 * Every tracked keyword (excluded ones are paused and left out) with its current position, change and 90-day history.
 * Positions are the main ones: the client's main market, the site's best page (see rankBasis).
 */
export async function rankTable(clientId: string, given?: RankBasis): Promise<TrackedKeyword[]> {
  const kws = await db.select().from(rankKeywords).where(and(eq(rankKeywords.clientId, clientId), trackedNow)).orderBy(asc(rankKeywords.keyword));
  if (!kws.length) return [];
  const basis = given ?? await rankBasis(clientId), by = await rankPoints(clientId, kws, daysAgo(95), basis);
  return kws.map((k) => ({ id: k.id, keyword: k.keyword, group: k.groupName, main: k.main, target: k.targetUrl, createdAt: k.createdAt, ...summarise(by.get(k.id) ?? [], basis.end) }));
}

/** Keywords worth tracking that aren't tracked yet: page 2 (easy wins) first, then high-impression page-1 terms. */
export async function suggestKeywords(clientId: string, limit = 15) {
  const tracked = new Set((await db.select({ k: rankKeywords.keyword }).from(rankKeywords).where(eq(rankKeywords.clientId, clientId))).map((r) => r.k));
  const rows = await db.select().from(keywordStats).where(and(eq(keywordStats.clientId, clientId), gte(keywordStats.impressions, 30))).orderBy(desc(keywordStats.impressions)).limit(400);
  const advice = await adviceOf(clientId), fresh = rows.filter((r) => !tracked.has(normKeyword(r.query)) && r.query.length <= 120 && !advice.keyword(r.query));
  const striking = fresh.filter((r) => r.position > 10 && r.position <= 20);
  const page1 = fresh.filter((r) => r.position > 3 && r.position <= 10);
  return [...striking, ...page1].slice(0, limit).map((r) => ({ keyword: normKeyword(r.query), position: Math.round(r.position * 10) / 10, impressions: r.impressions, clicks: r.clicks, easy: r.position > 10 }));
}

/** Daily: refresh positions, then test the ranking drops. */
export async function dailyRankCheck(c: Client) {
  const msg = await syncRanks(c);
  if (msg !== null) await checkRankDrops(c);
  return msg;
}
/** One alert per client that names the keywords that dropped (shows in Alerts and the daily email). */
export async function checkRankDrops(c: Client) {
  const basis = await rankBasis(c.id), table = await rankTable(c.id, basis);
  // Live checks (when on) are the more exact source: a keyword with a clear live drop is reported from those.
  const live = c.serpTracking ? await liveHistory(table.map((k) => k.id), daysAgo(21)) : new Map();
  const liveDrops = table.flatMap((k) => { const h = live.get(k.id); const d = h ? liveDrop(h, h.at(-1)!.depth) : null; return d ? [{ keyword: k.keyword, ...d, live: true }] : []; });
  const seen = new Set(liveDrops.map((d) => d.keyword));
  const drops = [...liveDrops, ...table.filter((k) => !seen.has(k.keyword) && !live.has(k.id) && isBigDrop(k)).map((k) => ({ keyword: k.keyword, previous: k.previous!, current: k.current, live: false }))];
  // One alert that follows the keywords: kept up to date while they are down, closed when they are back.
  const rows = await latestAlerts(c.id, ["rank_drop"]), res = emptyChecked(), at = (k: (typeof table)[number]) => { const h = live.get(k.id)?.at(-1); return h ? { current: h.position ?? null, known: true } : { current: k.current, known: k.current !== null || k.impressions === 0 }; };
  const r = rankDropCheck(rows.get("rank_drop") ?? null, drops, table.map((k) => ({ keyword: k.keyword, ...at(k) })), basis.market ? ` in ${basis.label}` : "", today());
  if (r.finding) res.found.push(r.finding);
  if (r.still) { res.still.add("rank_drop"); res.items.set("rank_drop", { items: r.still.items, ours: rows.get("rank_drop")?.evidence?.ours ?? [], message: r.still.message }); }
  if (r.gone) res.gone.set("rank_drop", r.gone);
  await saveCheck(c.id, today(), rows, res);
}

export async function clientForRanks(id: string) {
  return db.query.clients.findFirst({ where: eq(clients.id, id) });
}

export type RankExtra = { pages: OwnPage[]; competing: boolean; countries: { country: string; name: string; clicks: number; impressions: number; position: number }[]; serp: Competitor[]; serpDate: string | null };
/**
 * For each tracked keyword, from the stored Search Console data (last 28 final days) and the latest live check:
 * every page of the site that showed, position per country, and who else ranks.
 */
export async function rankExtras(c: Pick<Client, "id" | "website">, kws: { id: string; keyword: string }[]): Promise<Map<string, RankExtra>> {
  const out = new Map<string, RankExtra>();
  if (!kws.length) return out;
  const start = daysAgo(RANK_WINDOW_DAYS + 2), end = daysAgo(3), words = kws.map((k) => k.keyword), ids = kws.map((k) => k.id);
  const sums = { clicks: sql<number>`sum(${gscFacts.clicks})::int`, impressions: sql<number>`sum(${gscFacts.impressions})::int`, positionSum: sql<number>`sum(${gscFacts.positionSum})::float` };
  const inRange = and(eq(gscFacts.clientId, c.id), gte(gscFacts.date, start), sql`${gscFacts.date} <= ${end}`, inArray(gscFacts.query, words));
  const [pageRows, countryRows, serpRows] = await Promise.all([
    db.select({ query: gscFacts.query, page: wholePage(gscFacts.page), ...sums }).from(gscFacts).where(and(inRange, sql`${gscFacts.page} <> ''`)).groupBy(gscFacts.query, wholePage(gscFacts.page)),
    db.select({ query: gscFacts.query, country: gscFacts.country, ...sums }).from(gscFacts).where(and(inRange, eq(gscFacts.page, ""))).groupBy(gscFacts.query, gscFacts.country),
    db.select().from(serpResults).where(and(inArray(serpResults.keywordId, ids), sql`(${serpResults.keywordId}, ${serpResults.date}) in (select keyword_id, max(date) from serp_results where keyword_id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)}) group by keyword_id)`)),
  ]);
  const site = siteTopics(pageRows.map((r) => r.page));
  for (const k of kws) {
    const own = ownPages(pageRows.filter((r) => r.query === k.keyword), (a, b) => fight(k.keyword, a, b, site));
    const countries = countryRows.filter((r) => r.query === k.keyword && r.impressions > 0).sort((a, b) => b.impressions - a.impressions).slice(0, 5)
      .map((r) => ({ country: r.country, name: countryName(r.country), clicks: r.clicks, impressions: r.impressions, position: Math.round((r.positionSum / r.impressions) * 10) / 10 }));
    const serp = serpRows.filter((r) => r.keywordId === k.id);
    out.set(k.id, { ...own, countries, serp: serpCompetitors(serp, c.website, 10), serpDate: serp[0]?.date ?? null });
  }
  return out;
}
