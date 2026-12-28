import "server-only";
import { wholePage } from "./gsc-page-sql";
/**
 * Keeps SEO work from costing rankings: the site's own pages for matching, what a redirect would lose, and one release
 * per page change (numbers before, a four-week freeze, then the comparison). Reads Search Console data stored in the
 * Hub; nothing here changes a website.
 */
import { and, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { db, gscFacts, gscFactDays, indexStatus, metricsDaily, seoPages, seoReleases, type Client, type SeoChange, type SeoRelease } from "./db";
import { daysAgo, today } from "./dates";
import { pageTotalsFor } from "./page-totals";
import { crawlVerdict } from "./crawl-math";
import { isPageUrl } from "./index-coverage-math";
import { judgeDetail, type PageStats, type Judgement } from "./seo-outcome-math";
import { compareSearches, freezeBlock, indexSite, isFrozen, pageKeyOf, redirectRisk, releaseWindows, urlVariants, FREEZE_DAYS, FREEZE_FIELDS, GSC_DELAY, type PageSearch, type RedirectRisk, type SiteIndex } from "./seo-safe-rules";

type Win = { start: string; end: string };
export type PageNumbers = PageStats & Win & { searches: PageSearch[] };
export type ReleaseResult = { after: PageNumbers; verdict: Judgement["verdict"]; expected: number; note: string | null; searches: ReturnType<typeof compareSearches>; at: string };

// ─── The site's own pages ───────────────────────────────
/** Working pages of the site (sitemap, plus pages Google shows), with title and H1 from the last page check. Reads the sitemap once if it was never read. */
export async function siteIndex(c: Client, read = false): Promise<SiteIndex> {
  const load = () => db.select({ url: indexStatus.url, crawl: indexStatus.crawl, inSitemap: indexStatus.inSitemap }).from(indexStatus).where(eq(indexStatus.clientId, c.id));
  let rows = await load();
  if (read && c.website && !rows.some((r) => r.inSitemap)) { await import("./index-coverage").then((m) => m.syncSitemapPages(c)).catch(() => 0); rows = await load(); }
  const seen = new Set<string>();
  return indexSite(rows.filter((r) => {
    if (!isPageUrl(r.url)) return false;
    const v = crawlVerdict(r.url, r.crawl), key = pageKeyOf(r.url);
    // Pages that left the sitemap and were never fetched may be gone, so they don't count as existing.
    if ((v && v !== "ok" && v !== "unreachable" && v !== "server_error") || (!v && !r.inSitemap) || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map((r) => ({ url: r.url, title: r.crawl?.title, h1: r.crawl?.h1 })));
}

/** Live titles by page key. */
export async function liveTitles(clientId: string) {
  const rows = await db.select({ url: indexStatus.url, title: sql<string | null>`${indexStatus.crawl}->>'title'` }).from(indexStatus).where(eq(indexStatus.clientId, clientId));
  return new Map(rows.filter((r) => r.title).map((r) => [pageKeyOf(r.url), r.title!]));
}
/** What the Hub saw when it last opened each page: broken addresses, and the answer of the mapped ones. */
export async function pageFacts(clientId: string) {
  const [rows, pages] = await Promise.all([db.select({ url: indexStatus.url, crawl: indexStatus.crawl }).from(indexStatus).where(eq(indexStatus.clientId, clientId)), db.select({ url: seoPages.url, http: sql<number | null>`(${seoPages.audit}->>'http')::int` }).from(seoPages).where(eq(seoPages.clientId, clientId))]);
  return { broken: new Set(rows.filter((r) => { const v = crawlVerdict(r.url, r.crawl); return v === "broken" || v === "redirect_broken" || v === "redirect_home"; }).map((r) => pageKeyOf(r.url))), read: new Map(pages.filter((p) => p.url && p.http).map((p) => [pageKeyOf(p.url!), p.http!])) };
}

// ─── Search numbers per page ────────────────────────────
async function searchRows(clientId: string, urls: string[], w: Win) {
  if (!urls.length) return [];
  return db.select({ page: wholePage(gscFacts.page), query: gscFacts.query, clicks: sql<number>`sum(${gscFacts.clicks})::int`, impressions: sql<number>`sum(${gscFacts.impressions})::int`, pos: sql<number>`sum(${gscFacts.positionSum})::float` })
    .from(gscFacts).where(and(eq(gscFacts.clientId, clientId), inArray(wholePage(gscFacts.page), [...new Set(urls.flatMap(urlVariants))]), gte(gscFacts.date, w.start), lte(gscFacts.date, w.end))).groupBy(wholePage(gscFacts.page), gscFacts.query);
}
async function searchesByPage(clientId: string, urls: string[], w: Win): Promise<Map<string, PageSearch[]>> {
  const acc = new Map<string, Map<string, PageSearch & { pos: number }>>();
  for (const r of await searchRows(clientId, urls, w)) {
    const key = pageKeyOf(r.page), page = acc.get(key) ?? new Map();
    const x = page.get(r.query) ?? { query: r.query, clicks: 0, impressions: 0, position: 0, pos: 0 };
    x.clicks += r.clicks; x.impressions += r.impressions; x.pos += r.pos;
    x.position = x.impressions ? Math.round((x.pos / x.impressions) * 10) / 10 : 0;
    page.set(r.query, x); acc.set(key, page);
  }
  return new Map([...acc].map(([k, m]) => [k, [...m.values()].map(({ query, clicks, impressions, position }) => ({ query, clicks, impressions, position }))]));
}
const daysLoaded = async (clientId: string, w: Win) => (await db.select({ n: sql<number>`count(*)::int` }).from(gscFactDays).where(and(eq(gscFactDays.clientId, clientId), gte(gscFactDays.date, w.start), lte(gscFactDays.date, w.end))))[0]?.n ?? 0;

/** What redirecting each page away would lose (last 90 days). Less than four weeks of data counts as unknown. */
export async function redirectRisks(clientId: string, urls: string[]): Promise<Map<string, RedirectRisk>> {
  if (!urls.length) return new Map();
  const w = { start: daysAgo(90), end: today() };
  const [days, by] = await Promise.all([daysLoaded(clientId, w), searchesByPage(clientId, urls, w)]);
  return new Map(urls.map((u) => [pageKeyOf(u), redirectRisk(by.get(pageKeyOf(u)) ?? [], days >= FREEZE_DAYS)]));
}
export const riskFor = async (clientId: string, url: string) => (await redirectRisks(clientId, [url])).get(pageKeyOf(url))!;

/** Overlap advice is built from the rows on screen (one range, maybe one search). Before it says “Merge”, the weaker page is checked on everything it earned in 90 days. */
export async function protectMerges<T extends { action: string; reason: string; pages: { page: string }[] }>(clientId: string, list: T[]): Promise<T[]> {
  const risks = await redirectRisks(clientId, list.filter((x) => x.action === "merge").map((x) => x.pages[1].page));
  return list.map((x) => {
    const risk = x.action === "merge" ? risks.get(pageKeyOf(x.pages[1].page)) : null;
    return !risk || risk.level === "none" ? x : { ...x, action: "sharpen", reason: `Keep both and link the weaker page to the main one, with a different main search for each. ${risk.level === "loses" ? `A redirect: ${risk.text.replace("Would", "would")}` : risk.text}` } as T;
  });
}

/** A page's numbers for a window; null when Search Console data isn't stored for it. */
export async function pageNumbers(clientId: string, url: string, w: Win): Promise<PageNumbers | null> {
  const [by, own] = await Promise.all([searchesByPage(clientId, [url], w), pageTotalsFor(clientId, w, { pages: urlVariants(url) })]);
  if (own.days < FREEZE_DAYS - GSC_DELAY) return null;
  const rows = by.get(pageKeyOf(url)) ?? [], sum = (k: "clicks" | "impressions" | "positionSum") => own.rows.reduce((s, r) => s + r[k], 0);
  const clicks = sum("clicks"), impressions = sum("impressions");
  return {
    ...w, clicks, impressions, ctr: impressions ? Math.round((clicks / impressions) * 10000) / 100 : 0,
    position: impressions ? Math.round((sum("positionSum") / impressions) * 10) / 10 : 0,
    searches: rows.filter((r) => r.query).sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions).slice(0, 25),
  };
}
/** The whole site, from Google's site totals (hidden searches included), as the page numbers are. */
async function siteNumbers(clientId: string, w: Win) {
  const [r] = await db.select({ clicks: sql<number>`coalesce(sum(${metricsDaily.clicks}),0)::int`, impressions: sql<number>`coalesce(sum(${metricsDaily.impressions}),0)::int` })
    .from(metricsDaily).where(and(eq(metricsDaily.clientId, clientId), eq(metricsDaily.source, "gsc"), gte(metricsDaily.date, w.start), lte(metricsDaily.date, w.end)));
  return r;
}

// ─── Releases: baseline, freeze, compare ────────────────
export const listReleases = (clientId: string, limit = 200) => db.select().from(seoReleases).where(eq(seoReleases.clientId, clientId)).orderBy(desc(seoReleases.changedOn), desc(seoReleases.createdAt)).limit(limit);
/** Pages that must be left alone today, by page key. */
export async function frozenPages(clientId: string): Promise<Map<string, SeoRelease>> {
  const rows = await db.select().from(seoReleases).where(and(eq(seoReleases.clientId, clientId), isNull(seoReleases.endedAt), gte(seoReleases.freezeUntil, today())));
  return new Map(rows.filter((r) => isFrozen(r, today())).map((r) => [r.key, r]));
}
/** Why this edit has to wait for the freeze to end, or null. Adding internal links is fine: it doesn't change what the page is about. */
export async function freezeReason(clientId: string, url: string, field: string, before: string, source?: string) {
  if (!FREEZE_FIELDS.includes(field) || source === "internal_links") return null;
  return freezeBlock((await frozenPages(clientId)).get(pageKeyOf(url)), field, before, today());
}

type NewRelease = { clientId: string; url: string; changedOn: string; source: "hub" | "outside"; note?: string | null; by?: string | null; changeIds?: string[] };
async function startRelease(p: NewRelease) {
  const key = pageKeyOf(p.url), w = releaseWindows(p.changedOn);
  // An earlier change whose four weeks aren't over can no longer be compared on its own.
  await db.update(seoReleases).set({ endedAt: new Date(), endReason: "replaced" }).where(and(eq(seoReleases.clientId, p.clientId), eq(seoReleases.key, key), isNull(seoReleases.endedAt), lte(seoReleases.changedOn, p.changedOn), gte(seoReleases.freezeUntil, p.changedOn)));
  const [row] = await db.insert(seoReleases).values({
    clientId: p.clientId, url: p.url, key, changedOn: p.changedOn, freezeUntil: w.freezeUntil, source: p.source, note: p.note?.slice(0, 600) || null, by: p.by ?? null, changeIds: p.changeIds ?? [],
    baseline: await pageNumbers(p.clientId, p.url, w.before).catch(() => null),
  }).returning();
  return row;
}

/** An approved change went live: save the page's numbers and freeze it. Title, meta and H1 of one release share one record. */
export async function recordRelease(ch: SeoChange) {
  if (!FREEZE_FIELDS.includes(ch.field) || ch.source === "internal_links") return;
  const rows = await db.select().from(seoReleases).where(and(eq(seoReleases.clientId, ch.clientId), eq(seoReleases.key, pageKeyOf(ch.url))));
  if (rows.some((r) => r.changeIds.includes(ch.id))) return;
  const open = rows.find((r) => isFrozen(r, today()));
  if (open) { await db.update(seoReleases).set({ changeIds: [...open.changeIds, ch.id] }).where(eq(seoReleases.id, open.id)); return; }
  await startRelease({ clientId: ch.clientId, url: ch.url, changedOn: today(), source: "hub", by: ch.approvedBy, changeIds: [ch.id] });
}
/** The change was undone: when nothing of the release is left, the page is no longer frozen. */
export async function undoRelease(ch: Pick<SeoChange, "id" | "clientId">) {
  const rows = await db.select().from(seoReleases).where(and(eq(seoReleases.clientId, ch.clientId), sql`${ch.id} = any(${seoReleases.changeIds})`));
  for (const r of rows) {
    const left = r.changeIds.filter((x) => x !== ch.id);
    await db.update(seoReleases).set({ changeIds: left, ...(left.length || r.source !== "hub" || r.endedAt ? {} : { endedAt: new Date(), endReason: "undone" }) }).where(eq(seoReleases.id, r.id));
  }
}

/** Work done outside the Hub (GitHub, WordPress, a developer): the same baseline, freeze and comparison as a Hub change. */
export async function logOutsideChange(c: Client, p: { urls: string[]; changedOn: string; reason: string; by: string }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.changedOn) || Number.isNaN(Date.parse(p.changedOn))) throw new Error("Give the date the pages changed.");
  if (p.changedOn > today()) throw new Error("The date can't be in the future.");
  if (p.changedOn < daysAgo(365)) throw new Error("Log changes from the last 12 months only.");
  const host = c.website ? new URL(c.website).hostname.replace(/^www\./, "") : null;
  const urls = [...new Map(p.urls.map((raw) => {
    let u: URL;
    try { u = new URL(raw.trim(), c.website ?? undefined); } catch { throw new Error(`“${raw.slice(0, 80)}” is not a page address.`); }
    if (host && u.hostname.replace(/^www\./, "") !== host) throw new Error(`${u.hostname} is not ${c.name}'s website.`);
    return [pageKeyOf(u.toString()), u.toString()] as const;
  })).values()].slice(0, 100);
  if (!urls.length) throw new Error("Add at least one page address.");
  const have = await db.select().from(seoReleases).where(and(eq(seoReleases.clientId, c.id), inArray(seoReleases.key, urls.map(pageKeyOf)), isNull(seoReleases.endedAt)));
  const pages = await db.select().from(seoPages).where(eq(seoPages.clientId, c.id));
  const logged: SeoRelease[] = [], already: string[] = [];
  for (const url of urls) {
    const key = pageKeyOf(url);
    // A later change is already on record: its own baseline and freeze stay as they are.
    if (have.some((r) => r.key === key && r.changedOn >= p.changedOn)) { already.push(url); continue; }
    logged.push(await startRelease({ clientId: c.id, url, changedOn: p.changedOn, source: "outside", note: p.reason, by: p.by }));
    for (const row of pages.filter((x) => x.url && pageKeyOf(x.url) === key && !["live", "indexed"].includes(x.status)))
      await db.update(seoPages).set({ status: "live", indexing: { ...row.indexing, publishedAt: new Date(`${p.changedOn}T06:30:00Z`).toISOString() }, updatedAt: new Date() }).where(eq(seoPages.id, row.id));
  }
  return { logged, already };
}
export async function endFreeze(clientId: string, id: string, by: string) {
  const [row] = await db.update(seoReleases).set({ endedAt: new Date(), endReason: `ended by ${by}`.slice(0, 120) }).where(and(eq(seoReleases.id, id), eq(seoReleases.clientId, clientId), isNull(seoReleases.endedAt))).returning();
  if (!row) throw new Error("That page is no longer frozen.");
  return row;
}

/** Four weeks after each change: the same length of time before and after, judged against the whole site. Safe to run daily. */
export async function compareReleases(limit = 60): Promise<number> {
  const rows = await db.select().from(seoReleases).where(and(isNull(seoReleases.endedAt), isNull(seoReleases.result), lte(seoReleases.changedOn, daysAgo(FREEZE_DAYS + GSC_DELAY)))).orderBy(desc(seoReleases.changedOn)).limit(limit);
  let n = 0;
  for (const r of rows) {
    try {
      const w = releaseWindows(r.changedOn);
      const before = (r.baseline as PageNumbers | null) ?? await pageNumbers(r.clientId, r.url, w.before), after = await pageNumbers(r.clientId, r.url, w.after);
      if (!before || !after) continue; // data not loaded yet: try again tomorrow
      const [siteBefore, siteAfter] = await Promise.all([siteNumbers(r.clientId, w.before), siteNumbers(r.clientId, w.after)]);
      const j = judgeDetail("refresh", before, after, { before: siteBefore, after: siteAfter });
      const result: ReleaseResult = { after, verdict: j.verdict, expected: j.expected, note: j.note ?? null, searches: compareSearches(before.searches, after.searches), at: new Date().toISOString() };
      await db.update(seoReleases).set({ baseline: before, result }).where(eq(seoReleases.id, r.id));
      n++;
    } catch { /* one page's failure must not stop the others */ }
  }
  return n;
}
