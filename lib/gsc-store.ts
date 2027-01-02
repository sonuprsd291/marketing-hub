import "server-only";
import { and, asc, desc, eq, gte, ilike, inArray, lt, lte, ne, sql, type SQL } from "drizzle-orm";
import { db, clients, gscFacts, gscFactDays, gscPageDays, gscAppearance, metricsDaily, rankKeywords, keywordVolumes, type Client } from "./db";
import { gscQuery } from "./integrations/google";
import { foldSections, hiddenShare, pageThrough } from "./gsc-sync-math";
import { onPage, wholePage } from "./gsc-page-sql";
import { daysAgo } from "./dates";
import { protectMerges } from "./seo-safe";
import { clientBrandTerms, cannibalization, intentOf, productVocab } from "./seo-insights-math";
import {
  GSC_STORE, daysToLoad, toFacts, finish, withMissing, competingPages, appearanceName, rangeCoverage, notCompared, shiftDay, toPageDays, totalRanges, richDaysToFill, storedTwice, wantsPageTotals,
  type ApiRow, type FactRow, type Group, type ExplorerRow, type ExplorerSort,
} from "./gsc-store-math";
import { shareSeen } from "./keyword-volume-import";

/*
 * Full Search Console store: every query × page × country × device per day for 16 months, loaded a day at a time
 * (Google returns up to ~50,000 rows per day per request series, far more than one request over a long range).
 */

type Tx = Pick<typeof db, "insert">;
async function insertChunks(table: typeof gscFacts | typeof gscAppearance | typeof gscPageDays, rows: Record<string, unknown>[], tx: Tx) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  for (let i = 0; i < rows.length; i += 500) await tx.insert(table).values(rows.slice(i, i + 500) as any);
}

const ROW_CAP = 100000;

/** Rich results (search appearances) of one day, ready to store: Google's total per type and the pages that showed with it. Throws when Google refuses any part, so no rows always means "none" and never "not read". */
async function richRows(c: Client, date: string) {
  const site = c.gscSiteUrl!, range = { startDate: date, endDate: date };
  const rows: Record<string, unknown>[] = [];
  const types = await gscQuery(site, { ...range, dimensions: ["searchAppearance"], rowLimit: 100 });
  for (const t of types) {
    const code = t.keys[0];
    const pages = await gscQuery(site, { ...range, dimensions: ["page"], rowLimit: 25000, dimensionFilterGroups: [{ groupType: "and", filters: [{ dimension: "searchAppearance", operator: "equals", expression: code }] }] });
    rows.push({ clientId: c.id, date, appearance: code, page: "", clicks: t.clicks, impressions: t.impressions, positionSum: t.position * t.impressions });
    for (const p of foldSections(pages, 0)) rows.push({ clientId: c.id, date, appearance: code, page: p.keys[0], clicks: p.clicks, impressions: p.impressions, positionSum: p.position * p.impressions });
  }
  return rows;
}

/** Loads one day (query rows, page rows, search appearances). Returns null when Google has no final data for it yet, or nothing at all for a day that is already `stored`. */
export async function loadGscDay(c: Client, date: string, stored = false): Promise<{ queryRows: number; pageRows: number } | null> {
  const site = c.gscSiteUrl!;
  const range = { startDate: date, endDate: date };
  const all = (dimensions: string[]) => pageThrough((startRow, rowLimit) => gscQuery(site, { ...range, dimensions, rowLimit, startRow }), ROW_CAP);
  const [qRows, pRows, totals] = await Promise.all([all(["query", "country", "device"]), all(["query", "page", "country", "device"]).then((r) => foldSections(r, 1)), all(["date", "page"]).then((r) => foldSections(r, 1))]);
  // Not final yet (Google returns nothing for days it is still counting): try again on a later run. An empty answer never wipes a stored day.
  if (!qRows.length && !pRows.length && (stored || date >= daysAgo(6))) return null;

  // Google can refuse only this part: the rest of the day is kept, and fillRichResults asks for it again later.
  const rich = await richRows(c, date).catch(() => null);

  const facts = [...toFacts(date, qRows as ApiRow[], false), ...toFacts(date, pRows as ApiRow[], true)].map((f: FactRow) => ({ clientId: c.id, ...f }));
  const capped = qRows.length >= GSC_STORE.dayRowLimit || pRows.length >= GSC_STORE.dayRowLimit;
  await db.transaction(async (tx) => {
    // The day itself first: it stays locked until its rows are in, so the daily sync and the 15-minute job can't both add them.
    const day = { queryRows: qRows.length, pageRows: pRows.length, capped, appearance: rich !== null, pageTotals: true, loadedAt: new Date() };
    await tx.insert(gscFactDays).values({ clientId: c.id, date, ...day }).onConflictDoUpdate({ target: [gscFactDays.clientId, gscFactDays.date], set: day });
    await tx.delete(gscFacts).where(and(eq(gscFacts.clientId, c.id), eq(gscFacts.date, date)));
    await tx.delete(gscAppearance).where(and(eq(gscAppearance.clientId, c.id), eq(gscAppearance.date, date)));
    await insertChunks(gscFacts, facts, tx);
    await tx.delete(gscPageDays).where(and(eq(gscPageDays.clientId, c.id), eq(gscPageDays.date, date)));
    await insertChunks(gscPageDays, toPageDays(totals as ApiRow[]).map((p) => ({ clientId: c.id, ...p })), tx);
    await insertChunks(gscAppearance, rich ?? [], tx);
  });
  return { queryRows: qRows.length, pageRows: pRows.length };
}

export async function loadedDays(clientId: string): Promise<Set<string>> {
  const rows = await db.select({ date: gscFactDays.date }).from(gscFactDays).where(eq(gscFactDays.clientId, clientId));
  return new Set(rows.map((r) => r.date));
}

/** Days loaded before page totals were kept: fetches Google's own page totals for them, about a month per request. */
export async function fillPageTotals(c: Client, budgetMs: number) {
  if (!c.gscSiteUrl) return 0;
  const started = Date.now();
  const todo = (await db.select({ date: gscFactDays.date }).from(gscFactDays).where(and(eq(gscFactDays.clientId, c.id), eq(gscFactDays.pageTotals, false), gte(gscFactDays.date, daysAgo(GSC_STORE.keepDays))))).map((r) => r.date);
  let done = 0;
  for (const r of totalRanges(todo)) {
    if (Date.now() - started > budgetMs) break;
    const rows = await pageThrough((startRow, rowLimit) => gscQuery(c.gscSiteUrl!, { startDate: r.start, endDate: r.end, dimensions: ["date", "page"], rowLimit, startRow }), ROW_CAP * 10);
    const days = new Set(r.days), keep = toPageDays(foldSections(rows, 1) as ApiRow[]).filter((p) => days.has(p.date));
    await db.transaction(async (tx) => {
      // The days themselves first, for the same reason as in loadGscDay.
      await tx.update(gscFactDays).set({ pageTotals: true }).where(and(eq(gscFactDays.clientId, c.id), inArray(gscFactDays.date, r.days)));
      await tx.delete(gscPageDays).where(and(eq(gscPageDays.clientId, c.id), inArray(gscPageDays.date, r.days)));
      await insertChunks(gscPageDays, keep.map((p) => ({ clientId: c.id, ...p })), tx);
    });
    done += r.days.length;
  }
  return done;
}

/** Days stored while Google refused their rich results: asks for that part again, a few days per run. Stops at the first refusal, so a site that always refuses costs one request per run, not one per day. */
export async function fillRichResults(c: Client, budgetMs: number) {
  if (!c.gscSiteUrl) return 0;
  const started = Date.now();
  const unread = (await db.select({ date: gscFactDays.date }).from(gscFactDays).where(and(eq(gscFactDays.clientId, c.id), eq(gscFactDays.appearance, false)))).map((r) => r.date);
  let done = 0;
  for (const date of richDaysToFill(daysAgo(0), unread)) {
    if (Date.now() - started > budgetMs) break;
    const rows = await richRows(c, date).catch(() => null);
    if (!rows) break;
    await db.transaction(async (tx) => {
      // The day itself first: it stays locked until its rows are in, so the daily sync and the 15-minute job can't both add them.
      await tx.update(gscFactDays).set({ appearance: true }).where(and(eq(gscFactDays.clientId, c.id), eq(gscFactDays.date, date)));
      await tx.delete(gscAppearance).where(and(eq(gscAppearance.clientId, c.id), eq(gscAppearance.date, date)));
      await insertChunks(gscAppearance, rows, tx);
    });
    done++;
  }
  return done;
}

/** Days that two jobs stored twice, from before a day was locked while it is saved. */
async function doubledDays(clientId: string) {
  const rows = sql<number>`count(*)::int`;
  const [days, facts, totals] = await Promise.all([
    db.select({ date: gscFactDays.date, queryRows: gscFactDays.queryRows, pageRows: gscFactDays.pageRows }).from(gscFactDays).where(eq(gscFactDays.clientId, clientId)),
    db.select({ date: gscFacts.date, rows }).from(gscFacts).where(eq(gscFacts.clientId, clientId)).groupBy(gscFacts.date),
    db.select({ date: gscPageDays.date, rows, pages: sql<number>`count(distinct ${gscPageDays.page})::int` }).from(gscPageDays).where(eq(gscPageDays.clientId, clientId)).groupBy(gscPageDays.date),
  ]);
  return storedTwice(days, facts, totals);
}

/** Loads the newest missing days for one client within a time budget. `recheck` (the daily sync) counts a day that is stored twice as missing, so it is loaded again and its rows replaced. */
export async function fillGsc(c: Client, maxDays: number, budgetMs: number, recheck = false) {
  if (!c.gscSiteUrl) return 0;
  const started = Date.now();
  const loaded = await loadedDays(c.id), twice = recheck ? await doubledDays(c.id) : [];
  for (const d of twice) loaded.delete(d);
  const todo = daysToLoad(daysAgo(0), loaded, maxDays);
  let done = 0;
  await fillPageTotals(c, budgetMs / 3);
  for (const d of todo) {
    if (Date.now() - started > budgetMs) break;
    if (await loadGscDay(c, d, twice.includes(d))) done++;
  }
  // Last, and with a third of the time at most, so new days come first: this client's, and those of the clients after it.
  await fillRichResults(c, Math.min(budgetMs / 3, budgetMs - (Date.now() - started)));
  return done;
}

/** Runs from the 15-minute job: a slice of the 16-month backfill for each client, and drops days past Google's window. */
export async function backfillGsc(budgetMs = 90000) {
  // Clients with the least stored history go first and load more days per run, so a new client is useful within hours.
  const counts = new Map((await db.select({ id: gscFactDays.clientId, n: sql<number>`count(*)::int` }).from(gscFactDays).groupBy(gscFactDays.clientId)).map((r) => [r.id, r.n]));
  const list = (await db.select().from(clients).where(ne(clients.gscSiteUrl, ""))).sort((a, b) => (counts.get(a.id) ?? 0) - (counts.get(b.id) ?? 0));
  const started = Date.now(), errors: string[] = [];
  let days = 0;
  const per = Math.max(10000, Math.floor(budgetMs / Math.max(1, list.length)));
  for (const c of list) {
    if (!c.gscSiteUrl || Date.now() - started > budgetMs) continue;
    try { days += await fillGsc(c, (counts.get(c.id) ?? 0) < 90 ? 60 : 20, Math.min((counts.get(c.id) ?? 0) < 90 ? per * 2 : per, budgetMs - (Date.now() - started))); }
    catch (e) { errors.push(`${c.name}: ${e instanceof Error ? e.message : String(e)}`); }
  }
  const edge = daysAgo(GSC_STORE.keepDays + 30);
  await db.delete(gscFacts).where(lt(gscFacts.date, edge)).catch(() => {});
  await db.delete(gscAppearance).where(lt(gscAppearance.date, edge)).catch(() => {});
  await db.delete(gscPageDays).where(lt(gscPageDays.date, edge)).catch(() => {});
  return { days, errors };
}

// ─── Explorer ───────────────────────────────────────────

const COL: Record<Group, SQL> = {
  query: sql`${gscFacts.query}`, page: wholePage(gscFacts.page), date: sql`${gscFacts.date}::text`, country: sql`${gscFacts.country}`, device: sql`${gscFacts.device}`,
};
const like = (s: string) => `%${s.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;

export type ExploreOptions = {
  start: string; end: string; groupBy: Group[];
  queries?: string[]; queryContains?: string; page?: string; pageContains?: string; country?: string | null; device?: string | null; appearance?: string;
  minImpressions?: number; sort?: ExplorerSort; order?: "asc" | "desc"; limit?: number; offset?: number; compare?: boolean;
};

function filters(clientId: string, o: ExploreOptions, start: string, end: string, pageLevel: boolean) {
  const w: SQL[] = [eq(gscFacts.clientId, clientId), gte(gscFacts.date, start), lte(gscFacts.date, end), pageLevel ? ne(gscFacts.page, "") : eq(gscFacts.page, "")];
  if (o.queries?.length) w.push(inArray(gscFacts.query, o.queries));
  if (o.queryContains) w.push(ilike(gscFacts.query, like(o.queryContains)));
  if (o.page) w.push(onPage(gscFacts.page, o.page));
  if (o.pageContains) w.push(ilike(gscFacts.page, like(o.pageContains)));
  if (o.country) w.push(eq(gscFacts.country, o.country));
  if (o.device) w.push(eq(gscFacts.device, o.device));
  if (o.appearance) w.push(sql`${gscFacts.page} in (select distinct ${gscAppearance.page} from ${gscAppearance} where ${gscAppearance.clientId} = ${clientId} and ${gscAppearance.date} between ${start} and ${end} and ${gscAppearance.appearance} = ${o.appearance} and ${gscAppearance.page} <> '')`);
  return and(...w)!;
}

async function grouped(clientId: string, o: ExploreOptions, start: string, end: string, limit: number, offset: number) {
  const pageLevel = o.groupBy.includes("page") || !!o.page || !!o.pageContains || !!o.appearance;
  const groupBy: Group[] = o.groupBy.length ? o.groupBy : ["query"];
  const fields: Record<string, SQL> = {};
  for (const g of groupBy) fields[g] = COL[g];
  const clicks = sql<number>`sum(${gscFacts.clicks})::int`, impressions = sql<number>`sum(${gscFacts.impressions})::int`, positionSum = sql<number>`sum(${gscFacts.positionSum})::float`;
  // Monthly searches for each search row (stored volumes: Keyword Planner, DataForSEO or an uploaded file).
  const byQuery = groupBy.includes("query");
  const volume = sql<number | null>`(select ${keywordVolumes.searches} from ${keywordVolumes} where ${keywordVolumes.clientId} = ${clientId} and ${keywordVolumes.keyword} = ${gscFacts.query})`;
  if (byQuery) fields.volume = volume;
  const sortKey = o.sort === "volume" && !byQuery ? "clicks" : o.sort ?? "clicks";
  const asc_ = (o.order ?? (sortKey === "position" ? "asc" : "desc")) === "asc";
  const order = sortKey === "volume" ? (asc_ ? sql`${volume} asc nulls last` : sql`${volume} desc nulls last`)
    : (asc_ ? asc : desc)({ clicks, impressions, ctr: sql`sum(${gscFacts.clicks})::float / nullif(sum(${gscFacts.impressions}), 0)`, position: sql`sum(${gscFacts.positionSum}) / nullif(sum(${gscFacts.impressions}), 0)` }[sortKey]);
  const rows = await db.select({ ...fields, clicks, impressions, positionSum, total: sql<number>`count(*) over()::int`, allClicks: sql<number>`(sum(sum(${gscFacts.clicks})) over())::int`, allImpressions: sql<number>`(sum(sum(${gscFacts.impressions})) over())::int` }).from(gscFacts)
    .where(filters(clientId, o, start, end, pageLevel))
    .groupBy(...groupBy.map((g) => COL[g]))
    .having(sql`sum(${gscFacts.impressions}) >= ${o.minImpressions ?? 1}`)
    .orderBy(order, desc(impressions), ...groupBy.map((g) => asc(COL[g])))
    .limit(limit).offset(offset);
  return { pageLevel, total: rows[0]?.total ?? 0, sums: { clicks: rows[0]?.allClicks ?? 0, impressions: rows[0]?.allImpressions ?? 0 }, rows: rows.map((r) => { const { total, allClicks, allImpressions, ...rest } = r; void [total, allClicks, allImpressions]; return finish(rest as Parameters<typeof finish>[0]); }) };
}

/** Google's own totals per page (or page and day), hidden searches included. */
async function pageTotals(clientId: string, o: ExploreOptions, start: string, end: string, limit: number, offset: number) {
  const byDate = o.groupBy.includes("date"), t = gscPageDays;
  const clicks = sql<number>`sum(${t.clicks})::int`, impressions = sql<number>`sum(${t.impressions})::int`, positionSum = sql<number>`sum(${t.positionSum})::float`;
  const w: SQL[] = [eq(t.clientId, clientId), gte(t.date, start), lte(t.date, end)];
  if (o.page) w.push(onPage(t.page, o.page));
  if (o.pageContains) w.push(ilike(t.page, like(o.pageContains)));
  if (o.appearance) w.push(sql`${t.page} in (select distinct ${gscAppearance.page} from ${gscAppearance} where ${gscAppearance.clientId} = ${clientId} and ${gscAppearance.date} between ${start} and ${end} and ${gscAppearance.appearance} = ${o.appearance} and ${gscAppearance.page} <> '')`);
  const key = o.sort === "volume" ? "clicks" : o.sort ?? "clicks", up = (o.order ?? (key === "position" ? "asc" : "desc")) === "asc";
  const sort = { clicks, impressions, ctr: sql`sum(${t.clicks})::float / nullif(sum(${t.impressions}), 0)`, position: sql`sum(${t.positionSum}) / nullif(sum(${t.impressions}), 0)` }[key];
  const cols: Record<string, SQL> = { page: wholePage(t.page), ...(byDate ? { date: sql`${t.date}::text` } : {}) };
  const rows = await db.select({ ...cols, clicks, impressions, positionSum, total: sql<number>`count(*) over()::int`, allClicks: sql<number>`(sum(sum(${t.clicks})) over())::int`, allImpressions: sql<number>`(sum(sum(${t.impressions})) over())::int` }).from(t).where(and(...w))
    .groupBy(cols.page, ...(byDate ? [t.date] : [])).having(sql`sum(${t.impressions}) >= ${o.minImpressions ?? 1}`)
    .orderBy((up ? asc : desc)(sort), desc(impressions), asc(cols.page), ...(byDate ? [asc(t.date)] : [])).limit(limit).offset(offset);
  return { pageLevel: true, total: rows[0]?.total ?? 0, sums: { clicks: rows[0]?.allClicks ?? 0, impressions: rows[0]?.allImpressions ?? 0 }, rows: rows.map((r) => { const { total, allClicks, allImpressions, ...rest } = r; void [total, allClicks, allImpressions]; return finish(rest as Parameters<typeof finish>[0]); }) };
}
/** Stored days in the range that don't have Google's page totals yet. */
async function daysWithoutTotals(clientId: string, start: string, end: string) {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(gscFactDays).where(and(eq(gscFactDays.clientId, clientId), eq(gscFactDays.pageTotals, false), gte(gscFactDays.date, start), lte(gscFactDays.date, end)));
  return r?.n ?? 0;
}
/** Share of clicks and impressions Google hides from the list of searches: for the whole site, or for one page. Null when it can't be worked out. */
export async function hiddenFrom(clientId: string, start: string, end: string, page?: string) {
  const sums = { clicks: sql<number>`coalesce(sum(${gscFacts.clicks}), 0)::int`, impressions: sql<number>`coalesce(sum(${gscFacts.impressions}), 0)::int` };
  // Only days whose searches are stored, so a day still loading is never counted as hidden.
  const stored = db.select({ d: gscFactDays.date }).from(gscFactDays).where(and(eq(gscFactDays.clientId, clientId), gte(gscFactDays.date, start), lte(gscFactDays.date, end)));
  const [[seen], [all]] = await Promise.all([
    db.select(sums).from(gscFacts).where(and(eq(gscFacts.clientId, clientId), page ? onPage(gscFacts.page, page) : eq(gscFacts.page, ""), gte(gscFacts.date, start), lte(gscFacts.date, end))),
    page
      ? db.select({ clicks: sql<number>`coalesce(sum(${gscPageDays.clicks}), 0)::int`, impressions: sql<number>`coalesce(sum(${gscPageDays.impressions}), 0)::int` }).from(gscPageDays).where(and(eq(gscPageDays.clientId, clientId), onPage(gscPageDays.page, page), inArray(gscPageDays.date, stored)))
      : db.select({ clicks: sql<number>`coalesce(sum(${metricsDaily.clicks}), 0)::int`, impressions: sql<number>`coalesce(sum(${metricsDaily.impressions}), 0)::int` }).from(metricsDaily).where(and(eq(metricsDaily.clientId, clientId), eq(metricsDaily.source, "gsc"), inArray(metricsDaily.date, stored))),
  ]);
  if (!all?.impressions || (page && (await daysWithoutTotals(clientId, start, end)))) return null;
  return { ...hiddenShare(all, [seen]), total: all, seen };
}

type LabelClient = Pick<Client, "id" | "name" | "website" | "brandSearch" | "businessProfile">;
/** Labels each search with its intent (brand, local, buy, compare, learn, product, other), using the same rules as Keyword insights. */
async function intentLabeller(c: LabelClient, end: string) {
  const [tracked, pages] = await Promise.all([
    db.select({ k: rankKeywords.keyword }).from(rankKeywords).where(eq(rankKeywords.clientId, c.id)),
    db.select({ page: gscFacts.page }).from(gscFacts).where(and(eq(gscFacts.clientId, c.id), ne(gscFacts.page, ""), gte(gscFacts.date, shiftDay(end, -90)), lte(gscFacts.date, end))).groupBy(gscFacts.page).orderBy(desc(sql`sum(${gscFacts.impressions})`)).limit(500),
  ]);
  const brand = clientBrandTerms(c);
  const vocab = productVocab([c.businessProfile?.offerings, c.businessProfile?.keywords, ...tracked.map((t) => t.k)], pages.map((p) => p.page), brand);
  return (q: string) => intentOf(q, brand, vocab);
}

/** Any slice of the stored data: any date range, any grouping, keyword list, page, country, device or rich result. */
export async function exploreGsc(c: LabelClient, o: ExploreOptions) {
  const limit = Math.min(Math.max(1, o.limit ?? 100), GSC_STORE.maxLimit), offset = Math.max(0, o.offset ?? 0);
  const compared = o.compare && !o.groupBy.includes("date") ? { start: shiftDay(o.start, -Math.round((Date.parse(o.end) - Date.parse(o.start)) / 86400000) - 1), end: shiftDay(o.start, -1) } : null;
  // Whole pages use Google's own totals once every stored day has them, so both periods are counted the same way.
  const whole = wantsPageTotals(o), missing = whole ? await daysWithoutTotals(c.id, compared?.start ?? o.start, o.end) : 0, useTotals = whole && !missing;
  const read = useTotals ? pageTotals : grouped;
  const plain = o.groupBy.includes("query") && !o.queries?.length && !o.queryContains && !o.pageContains && !o.country && !o.device && !o.appearance;
  const [cur, loaded, hidden] = await Promise.all([read(c.id, o, o.start, o.end, limit, offset), loadedDays(c.id), plain ? hiddenFrom(c.id, o.start, o.end, o.page) : null]);
  let rows: (ExplorerRow & { found?: boolean; previous?: ExplorerRow | null; intent?: string })[] = o.queries?.length && o.groupBy.includes("query") && !offset ? withMissing(o.queries, cur.rows) : cur.rows;
  let previous: { start: string; end: string } | null = null;
  if (compared) {
    previous = compared;
    const prev = await read(c.id, { ...o, minImpressions: 1 }, previous.start, previous.end, 50000, 0);
    const key = (r: ExplorerRow) => o.groupBy.map((g) => r[g] ?? "").join("\u0001");
    const map = new Map(prev.rows.map((r) => [key(r), r]));
    rows = rows.map((r) => ({ ...r, previous: map.get(key(r)) ?? null }));
  }
  // Keywords from a pasted list that never showed still get their monthly searches.
  const noVolume = [...new Set(rows.filter((r) => r.query && r.volume === undefined).map((r) => r.query!))];
  if (noVolume.length) {
    const vols = new Map((await db.select({ k: keywordVolumes.keyword, v: keywordVolumes.searches }).from(keywordVolumes).where(and(eq(keywordVolumes.clientId, c.id), inArray(keywordVolumes.keyword, noVolume)))).map((x) => [x.k, x.v]));
    rows = rows.map((r) => (r.query && r.volume === undefined ? { ...r, volume: vols.get(r.query) ?? null } : r));
  }
  if (o.groupBy.includes("query") && rows.length) {
    const label = await intentLabeller(c, o.end);
    rows = rows.map((r) => (r.query ? { ...r, intent: label(r.query) } : r));
  }
  const coverage = rangeCoverage(o.start, o.end, loaded);
  return {
    range: { start: o.start, end: o.end }, previous, notCompared: previous && notCompared(rangeCoverage(previous.start, previous.end, loaded)), level: cur.pageLevel ? "page" as const : "query" as const, total: cur.total, sums: cur.sums, offset, limit, rows, coverage, hidden,
    note: useTotals ? "Google's own totals per page, including searches it hides for privacy."
      : whole ? `Added up from the searches Google lists, so hidden searches are missing and totals are too low. Google's own page totals are still loading for ${missing} day${missing === 1 ? "" : "s"}.`
      : cur.pageLevel
      ? "Page rows: Google counts impressions per page, so a search that showed two of your pages counts twice."
      : "Search rows: Google's own per-search figures (position of your best page). Searches Google hides for privacy are not listed.",
  };
}

/**
 * Stored search volumes joined to the site's Search Console figures for the range: which searches have demand,
 * how often the site showed for them, and which it never showed for at all.
 */
export async function volumeView(c: Pick<Client, "id">, o: { start: string; end: string; q?: string; unseen?: boolean; limit?: number; offset?: number }) {
  const limit = Math.min(Math.max(1, o.limit ?? 100), GSC_STORE.maxLimit), offset = Math.max(0, o.offset ?? 0);
  const days = Math.round((Date.parse(o.end) - Date.parse(o.start)) / 86400000) + 1;
  const g = db.select({ query: gscFacts.query, clicks: sql<number>`sum(${gscFacts.clicks})::int`.as("g_clicks"), impressions: sql<number>`sum(${gscFacts.impressions})::int`.as("g_impressions"), ps: sql<number>`sum(${gscFacts.positionSum})::float`.as("g_ps") })
    .from(gscFacts).where(and(eq(gscFacts.clientId, c.id), eq(gscFacts.page, ""), gte(gscFacts.date, o.start), lte(gscFacts.date, o.end))).groupBy(gscFacts.query).as("g");
  const seen = sql`coalesce(${g.impressions}, 0)`;
  const base: SQL[] = [eq(keywordVolumes.clientId, c.id)];
  if (o.q) base.push(ilike(keywordVolumes.keyword, like(o.q)));
  const where = and(...base, ...(o.unseen ? [sql`${seen} = 0`, sql`coalesce(${keywordVolumes.searches}, 0) > 0`] : []));
  // Close variants with one shared Google figure (same number, same twelve months) count once.
  const once = db.select({ n: sql<number>`max(${keywordVolumes.searches})`.as("n") }).from(keywordVolumes).leftJoin(g, eq(g.query, keywordVolumes.keyword)).where(and(...base, sql`${seen} = 0`, sql`coalesce(${keywordVolumes.searches}, 0) > 0`))
    .groupBy(keywordVolumes.searches, sql`case when jsonb_array_length(${keywordVolumes.trend}) > 0 then ${keywordVolumes.trend}::text else ${keywordVolumes.keyword} end`).as("once");
  const [rows, [sum], [loaded], [demand]] = await Promise.all([
    db.select({ keyword: keywordVolumes.keyword, searches: keywordVolumes.searches, competition: keywordVolumes.competition, lowBid: keywordVolumes.lowBid, highBid: keywordVolumes.highBid, trend: keywordVolumes.trend, source: keywordVolumes.source, updatedAt: keywordVolumes.updatedAt, clicks: g.clicks, impressions: g.impressions, ps: g.ps, total: sql<number>`count(*) over()::int` })
      .from(keywordVolumes).leftJoin(g, eq(g.query, keywordVolumes.keyword)).where(where)
      .orderBy(sql`${keywordVolumes.searches} desc nulls last`, asc(keywordVolumes.keyword)).limit(limit).offset(offset),
    db.select({ stored: sql<number>`count(*)::int`, unseen: sql<number>`(count(*) filter (where ${seen} = 0 and coalesce(${keywordVolumes.searches}, 0) > 0))::int`, uploaded: sql<number>`(count(*) filter (where ${keywordVolumes.source} = 'upload'))::int`, newest: sql<string | null>`max(${keywordVolumes.updatedAt})::text` })
      .from(keywordVolumes).leftJoin(g, eq(g.query, keywordVolumes.keyword)).where(and(...base)),
    db.select({ days: sql<number>`count(*)::int` }).from(gscFactDays).where(and(eq(gscFactDays.clientId, c.id), gte(gscFactDays.date, o.start), lte(gscFactDays.date, o.end))),
    db.select({ n: sql<number>`coalesce(sum(${once.n}), 0)::int` }).from(once),
  ]);
  return {
    range: { start: o.start, end: o.end }, days, total: rows[0]?.total ?? 0, offset, limit, summary: sum && { ...sum, unseenSearches: demand?.n ?? 0 }, storedDays: loaded?.days ?? 0,
    rows: rows.map((r) => {
      const impressions = r.impressions ?? 0, clicks = r.clicks ?? 0;
      return { keyword: r.keyword, searches: r.searches, competition: r.competition, lowBid: r.lowBid, highBid: r.highBid, trend: r.trend, source: r.source, updatedAt: r.updatedAt, clicks, impressions, position: impressions && r.ps ? Math.round((r.ps / impressions) * 10) / 10 : null, share: shareSeen(impressions, days, r.searches) };
    }),
  };
}

/** Every search where two or more of the client's pages got impressions, with Google's favourite page and an action. */
export async function competingSearches(c: Pick<Client, "id" | "name" | "website" | "brandSearch">, o: { start: string; end: string; query?: string; pageContains?: string; minPageImpressions?: number; limit?: number; offset?: number }) {
  const base = await grouped(c.id, { start: o.start, end: o.end, groupBy: ["query", "page"], queryContains: o.query, minImpressions: o.minPageImpressions ?? 1 }, o.start, o.end, 200000, 0);
  const rows = base.rows.map((r) => ({ query: r.query!, page: r.page!, clicks: r.clicks, impressions: r.impressions, position: r.position ?? 0 }));
  let list = competingPages(rows, o.minPageImpressions ?? 1);
  if (o.pageContains) { const p = o.pageContains.toLowerCase(); list = list.filter((x) => x.pages.some((pg) => pg.page.toLowerCase().includes(p))); }
  const verdicts = new Map((await protectMerges(c.id, cannibalization(rows, { brand: clientBrandTerms(c), minImpressions: 10, limit: 100000 }))).map((v) => [v.query, v]));
  const total = list.length, offset = Math.max(0, o.offset ?? 0), limit = Math.min(Math.max(1, o.limit ?? 100), GSC_STORE.maxLimit);
  return {
    total, offset, limit,
    searches: list.slice(offset, offset + limit).map((x) => {
      const v = verdicts.get(x.query);
      return { ...x, action: v?.action ?? "minor", reason: v?.reason ?? "Too few impressions on the second page to matter yet.", harm: v?.harm ?? [] };
    }),
  };
}

/** Rich results and other search appearances in a range: totals per type and the pages that earned them. */
export async function searchAppearances(c: Pick<Client, "id">, o: { start: string; end: string; pagesPerType?: number }) {
  const rows = await db.select({
    appearance: gscAppearance.appearance, page: gscAppearance.page,
    clicks: sql<number>`sum(${gscAppearance.clicks})::int`, impressions: sql<number>`sum(${gscAppearance.impressions})::int`, positionSum: sql<number>`sum(${gscAppearance.positionSum})::float`,
  }).from(gscAppearance).where(and(eq(gscAppearance.clientId, c.id), gte(gscAppearance.date, o.start), lte(gscAppearance.date, o.end)))
    .groupBy(gscAppearance.appearance, gscAppearance.page);
  const types = new Map<string, { code: string; name: string; total: ExplorerRow | null; pages: (ExplorerRow & { page: string })[] }>();
  for (const r of rows) {
    const t = types.get(r.appearance) ?? { code: r.appearance, name: appearanceName(r.appearance), total: null, pages: [] };
    const f = finish({ clicks: r.clicks, impressions: r.impressions, positionSum: r.positionSum });
    if (r.page) t.pages.push({ ...f, page: r.page }); else t.total = f;
    types.set(r.appearance, t);
  }
  const n = o.pagesPerType ?? 50;
  return [...types.values()].map((t) => ({ ...t, pageCount: t.pages.length, pages: t.pages.sort((a, b) => b.impressions - a.impressions).slice(0, n) }))
    .sort((a, b) => (b.total?.impressions ?? 0) - (a.total?.impressions ?? 0));
}

/** For how many days of a range rich results were read: Google can give the searches of a day and refuse this part. Only those days can say there were none. */
export async function richDays(clientId: string, start: string, end: string) {
  const [r] = await db.select({ n: sql<number>`count(*) filter (where ${gscFactDays.appearance})::int` }).from(gscFactDays).where(and(eq(gscFactDays.clientId, clientId), gte(gscFactDays.date, start), lte(gscFactDays.date, end)));
  return r.n;
}
/** Was any of the last days read from Search Console? Only then is a search or a page without impressions a real 0. */
export const searchRead = async (clientId: string, days = 90) => ((await storeStatus(clientId)).last ?? "") >= daysAgo(days);
/** What is stored for a client: days loaded, oldest and newest day, capped days. */
export async function storeStatus(clientId: string) {
  const [s] = await db.select({
    days: sql<number>`count(*)::int`, first: sql<string | null>`min(${gscFactDays.date})::text`, last: sql<string | null>`max(${gscFactDays.date})::text`,
    capped: sql<number>`count(*) filter (where ${gscFactDays.capped})::int`, appearance: sql<number>`count(*) filter (where ${gscFactDays.appearance})::int`,
  }).from(gscFactDays).where(eq(gscFactDays.clientId, clientId));
  const target = GSC_STORE.keepDays - GSC_STORE.lagDays + 1;
  return { ...s, target, complete: s.days >= target - 2 };
}
