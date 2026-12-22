import "server-only";
import { and, asc, desc, eq, gte, ilike, inArray, lt, lte, ne, sql, type SQL } from "drizzle-orm";
import { db, clients, gscFacts, gscFactDays, gscAppearance, rankKeywords, keywordVolumes, type Client } from "./db";
import { gscQuery } from "./integrations/google";
import { pageThrough } from "./gsc-sync-math";
import { daysAgo } from "./dates";
import { protectMerges } from "./seo-safe";
import { clientBrandTerms, cannibalization, intentOf, productVocab } from "./seo-insights-math";
import {
  GSC_STORE, daysToLoad, toFacts, finish, withMissing, competingPages, appearanceName, rangeCoverage, shiftDay,
  type ApiRow, type FactRow, type Group, type ExplorerRow, type ExplorerSort,
} from "./gsc-store-math";
import { shareSeen } from "./keyword-volume-import";

/*
 * Full Search Console store: every query × page × country × device per day for 16 months, loaded a day at a time
 * (Google returns up to ~50,000 rows per day per request series, far more than one request over a long range).
 */

type Tx = Pick<typeof db, "insert">;
async function insertChunks(table: typeof gscFacts | typeof gscAppearance, rows: Record<string, unknown>[], tx: Tx) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  for (let i = 0; i < rows.length; i += 500) await tx.insert(table).values(rows.slice(i, i + 500) as any);
}

const ROW_CAP = 100000;

/** Loads one day (query rows, page rows, search appearances). Returns null when Google has no final data for it yet. */
export async function loadGscDay(c: Client, date: string): Promise<{ queryRows: number; pageRows: number } | null> {
  const site = c.gscSiteUrl!;
  const range = { startDate: date, endDate: date };
  const all = (dimensions: string[]) => pageThrough((startRow, rowLimit) => gscQuery(site, { ...range, dimensions, rowLimit, startRow }), ROW_CAP);
  const [qRows, pRows] = await Promise.all([all(["query", "country", "device"]), all(["query", "page", "country", "device"])]);
  // Not final yet (Google returns nothing for days it is still counting): try again on a later run.
  if (!qRows.length && !pRows.length && date >= daysAgo(6)) return null;

  let appearanceOk = true;
  const appearance: Record<string, unknown>[] = [];
  try {
    const types = await gscQuery(site, { ...range, dimensions: ["searchAppearance"], rowLimit: 100 });
    for (const t of types) {
      const code = t.keys[0];
      const pages = await gscQuery(site, { ...range, dimensions: ["page"], rowLimit: 25000, dimensionFilterGroups: [{ groupType: "and", filters: [{ dimension: "searchAppearance", operator: "equals", expression: code }] }] }).catch(() => null);
      appearance.push({ clientId: c.id, date, appearance: code, page: "", clicks: t.clicks, impressions: t.impressions, positionSum: t.position * t.impressions });
      for (const p of pages ?? []) appearance.push({ clientId: c.id, date, appearance: code, page: p.keys[0], clicks: p.clicks, impressions: p.impressions, positionSum: p.position * p.impressions });
    }
  } catch { appearanceOk = false; }

  const facts = [...toFacts(date, qRows as ApiRow[], false), ...toFacts(date, pRows as ApiRow[], true)].map((f: FactRow) => ({ clientId: c.id, ...f }));
  const capped = qRows.length >= GSC_STORE.dayRowLimit || pRows.length >= GSC_STORE.dayRowLimit;
  await db.transaction(async (tx) => {
    await tx.delete(gscFacts).where(and(eq(gscFacts.clientId, c.id), eq(gscFacts.date, date)));
    await tx.delete(gscAppearance).where(and(eq(gscAppearance.clientId, c.id), eq(gscAppearance.date, date)));
    await insertChunks(gscFacts, facts, tx);
    if (appearance.length) await insertChunks(gscAppearance, appearance, tx);
    const day = { queryRows: qRows.length, pageRows: pRows.length, capped, appearance: appearanceOk, loadedAt: new Date() };
    await tx.insert(gscFactDays).values({ clientId: c.id, date, ...day }).onConflictDoUpdate({ target: [gscFactDays.clientId, gscFactDays.date], set: day });
  });
  return { queryRows: qRows.length, pageRows: pRows.length };
}

export async function loadedDays(clientId: string): Promise<Set<string>> {
  const rows = await db.select({ date: gscFactDays.date }).from(gscFactDays).where(eq(gscFactDays.clientId, clientId));
  return new Set(rows.map((r) => r.date));
}

/** Loads the newest missing days for one client within a time budget. */
export async function fillGsc(c: Client, maxDays: number, budgetMs: number) {
  if (!c.gscSiteUrl) return 0;
  const started = Date.now();
  const todo = daysToLoad(daysAgo(0), await loadedDays(c.id), maxDays);
  let done = 0;
  for (const d of todo) {
    if (Date.now() - started > budgetMs) break;
    if (await loadGscDay(c, d)) done++;
  }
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
  return { days, errors };
}

// ─── Explorer ───────────────────────────────────────────

const COL: Record<Group, SQL> = {
  query: sql`${gscFacts.query}`, page: sql`${gscFacts.page}`, date: sql`${gscFacts.date}::text`, country: sql`${gscFacts.country}`, device: sql`${gscFacts.device}`,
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
  if (o.page) w.push(eq(gscFacts.page, o.page));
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
  const rows = await db.select({ ...fields, clicks, impressions, positionSum, total: sql<number>`count(*) over()::int` }).from(gscFacts)
    .where(filters(clientId, o, start, end, pageLevel))
    .groupBy(...groupBy.map((g) => COL[g]))
    .having(sql`sum(${gscFacts.impressions}) >= ${o.minImpressions ?? 1}`)
    .orderBy(order, desc(impressions), ...groupBy.map((g) => asc(COL[g])))
    .limit(limit).offset(offset);
  return { pageLevel, total: rows[0]?.total ?? 0, rows: rows.map((r) => { const { total, ...rest } = r; void total; return finish(rest as Parameters<typeof finish>[0]); }) };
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
  const [cur, loaded] = await Promise.all([grouped(c.id, o, o.start, o.end, limit, offset), loadedDays(c.id)]);
  let rows: (ExplorerRow & { found?: boolean; previous?: ExplorerRow | null; intent?: string })[] = o.queries?.length && o.groupBy.includes("query") && !offset ? withMissing(o.queries, cur.rows) : cur.rows;
  let previous: { start: string; end: string } | null = null;
  if (o.compare && !o.groupBy.includes("date")) {
    const days = Math.round((Date.parse(o.end) - Date.parse(o.start)) / 86400000) + 1;
    previous = { start: shiftDay(o.start, -days), end: shiftDay(o.start, -1) };
    const prev = await grouped(c.id, { ...o, minImpressions: 1 }, previous.start, previous.end, 50000, 0);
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
    range: { start: o.start, end: o.end }, previous, level: cur.pageLevel ? "page" as const : "query" as const, total: cur.total, offset, limit, rows, coverage,
    note: cur.pageLevel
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
  const [rows, [sum], [loaded]] = await Promise.all([
    db.select({ keyword: keywordVolumes.keyword, searches: keywordVolumes.searches, competition: keywordVolumes.competition, lowBid: keywordVolumes.lowBid, highBid: keywordVolumes.highBid, trend: keywordVolumes.trend, source: keywordVolumes.source, updatedAt: keywordVolumes.updatedAt, clicks: g.clicks, impressions: g.impressions, ps: g.ps, total: sql<number>`count(*) over()::int` })
      .from(keywordVolumes).leftJoin(g, eq(g.query, keywordVolumes.keyword)).where(where)
      .orderBy(sql`${keywordVolumes.searches} desc nulls last`, asc(keywordVolumes.keyword)).limit(limit).offset(offset),
    db.select({ stored: sql<number>`count(*)::int`, unseen: sql<number>`(count(*) filter (where ${seen} = 0 and coalesce(${keywordVolumes.searches}, 0) > 0))::int`, unseenSearches: sql<number>`coalesce(sum(${keywordVolumes.searches}) filter (where ${seen} = 0), 0)::int`, uploaded: sql<number>`(count(*) filter (where ${keywordVolumes.source} = 'upload'))::int`, newest: sql<string | null>`max(${keywordVolumes.updatedAt})::text` })
      .from(keywordVolumes).leftJoin(g, eq(g.query, keywordVolumes.keyword)).where(and(...base)),
    db.select({ days: sql<number>`count(*)::int` }).from(gscFactDays).where(and(eq(gscFactDays.clientId, c.id), gte(gscFactDays.date, o.start), lte(gscFactDays.date, o.end))),
  ]);
  return {
    range: { start: o.start, end: o.end }, days, total: rows[0]?.total ?? 0, offset, limit, summary: sum, storedDays: loaded?.days ?? 0,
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

/** What is stored for a client: days loaded, oldest and newest day, capped days. */
export async function storeStatus(clientId: string) {
  const [s] = await db.select({
    days: sql<number>`count(*)::int`, first: sql<string | null>`min(${gscFactDays.date})::text`, last: sql<string | null>`max(${gscFactDays.date})::text`,
    capped: sql<number>`count(*) filter (where ${gscFactDays.capped})::int`, appearance: sql<number>`count(*) filter (where ${gscFactDays.appearance})::int`,
  }).from(gscFactDays).where(eq(gscFactDays.clientId, clientId));
  const target = GSC_STORE.keepDays - GSC_STORE.lagDays + 1;
  return { ...s, target, complete: s.days >= target - 2 };
}
