import "server-only";
import { and, arrayOverlaps, asc, eq, gte, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
import { db, clients, indexStatus, sitemapFiles, pageStats, type Client } from "./db";
import { readSitemapTree, sameSite } from "./sitemap";
import { gscInspect, gscSitemaps, gscSubmitSitemap, type GscSitemap } from "./integrations/google";
import { bingSites, bingUrlInfo, bingFeeds, bingSubmitFeed, matchSite, type BingSite, type BingFeed } from "./integrations/bing";
import { ApiError } from "./integrations/http";
import { getBingKey } from "./service-config";
import { classify, classifyBing, bingWhen, pickDue, quotaLeft, isFatal, inProperty, DAILY_QUOTA, BING_DAILY_QUOTA, familyOf, isPageUrl } from "./index-coverage-math";
import { crawlDue, crawlVerdict, urlKey, type SearchNumbers } from "./crawl-math";
import { crawlUrl } from "./url-crawl";
import { probeMissingPage } from "./missing-page-check";
import { dailyPages, knownChanges, saveCrawl } from "./page-changes";
import { daysAgo, today } from "./dates";
import { pageTotalsFor } from "./page-totals";

/*
 * Index coverage: every page in the client's sitemap, checked one by one with Google (URL Inspection API) and
 * Bing (Webmaster GetUrlInfo). Google answers indexed or not, with the reason; Bing only tells whether it has opened the page.
 * Read-only: nothing on the website, in Search Console or in Bing Webmaster changes.
 */

export type Engine = "google" | "bing";
export type EngineRun = { checked: number; indexed: number; notIndexed: number; errors: number; left: number; stop: string };
export type CrawlRun = { crawled: number; redirects: number; broken: number; left: number };
export type CoverageRun = { sitemapPages: number; searchPages: number; google: EngineRun | null; bing: EngineRun | null; crawl: CrawlRun | null; notes: string[] };
type Row = { id: string; url: string; state: string; checkedAt: Date | null };

/** Pages the Hub watches: everything in the sitemap, plus pages Google shows in search or that were added by hand. */
export const tracked = or(eq(indexStatus.inSitemap, true), ne(indexStatus.origin, "sitemap"));

/** Search Console clicks and impressions per page over the last `days` (stored daily data, or the 28-day snapshot when none is stored). */
export async function searchByPage(clientId: string, days = 90): Promise<Map<string, SearchNumbers>> {
  const { rows } = await pageTotalsFor(clientId, { start: daysAgo(days), end: today() });
  const list = rows.length ? rows : await db.select({ page: pageStats.page, clicks: pageStats.clicks, impressions: pageStats.impressions }).from(pageStats).where(eq(pageStats.clientId, clientId));
  const out = new Map<string, SearchNumbers>();
  for (const r of list) { const k = urlKey(r.page), o = out.get(k); out.set(k, { clicks: (o?.clicks ?? 0) + r.clicks, impressions: (o?.impressions ?? 0) + r.impressions }); }
  return out;
}

/** Adds pages Google shows in search (last 90 days) that the sitemap doesn't list, so they are checked too. Returns how many. */
async function syncSearchPages(c: Client): Promise<number> {
  const search = await searchByPage(c.id);
  const listed = new Set((await db.select({ url: indexStatus.url }).from(indexStatus).where(and(eq(indexStatus.clientId, c.id), eq(indexStatus.inSitemap, true)))).map((r) => urlKey(r.url)));
  const extra = [...search].filter(([u, n]) => n.impressions > 0 && !listed.has(u) && /^https?:\/\//.test(u) && isPageUrl(u) && sameSite(u, c.website!)).sort((a, b) => b[1].impressions - a[1].impressions).slice(0, 1000);
  for (let i = 0; i < extra.length; i += 500) {
    await db.insert(indexStatus).values(extra.slice(i, i + 500).map(([url]) => ({ clientId: c.id, url, inSitemap: false, origin: "search" })))
      .onConflictDoUpdate({ target: [indexStatus.clientId, indexStatus.url], set: { origin: sql`case when ${indexStatus.inSitemap} then ${indexStatus.origin} else 'search' end` } });
  }
  return extra.length;
}

/** Reads every sitemap file, saves each file's health with what Search Console and Bing say about it, and the pages it lists.
 * Pages that left the sitemap are kept (marked) so their history stays. Returns the number of sitemap pages. */
export async function syncSitemapPages(c: Client, bingCache?: { sites?: BingSite[] }): Promise<number> {
  if (!c.website) throw new Error("Add the client's website first.");
  const [gMaps, bFeeds] = await Promise.all([
    c.gscSiteUrl ? gscSitemaps(c.gscSiteUrl).catch(() => null) : Promise.resolve(null),
    bingSiteFor(c, bingCache).then((b) => ("key" in b ? bingFeeds(b.key, b.site.url) : null)).catch(() => null),
  ]);
  const known = [...(gMaps ?? []).map((m) => m.path), ...(bFeeds ?? []).map((f) => f.url)];
  const tree = await readSitemapTree(c.website, c.sitemapUrl, known);
  const now = new Date(), norm = (u: string) => u.replace(/^http:/, "https:").replace(/\/$/, "").toLowerCase();
  const gOf = (url: string): GscSitemap | undefined => gMaps?.find((m) => norm(m.path) === norm(url));
  const bOf = (url: string): BingFeed | undefined => bFeeds?.find((f) => norm(f.url) === norm(url));
  const files = tree.files.map((f) => {
    const g = gOf(f.url), b = bOf(f.url);
    return { clientId: c.id, url: f.url, parent: f.parent, kind: f.kind, http: f.http, pages: f.pages, children: f.children, bytes: Math.min(f.bytes, 2_000_000_000), error: f.error, checkedAt: now,
      google: gMaps ? (g ? { submitted: true, lastRead: g.lastDownloaded || null, errors: g.errors, warnings: g.warnings, pending: g.pending, urls: g.submittedUrls } : { submitted: false, lastRead: null }) : null,
      bing: bFeeds ? (b ? { submitted: true, lastRead: b.lastCrawled, status: b.status, urls: b.urlCount } : { submitted: false, lastRead: null }) : null };
  });
  // Sitemaps submitted in Search Console / Bing for this site but on another host are still worth showing.
  for (const url of known) if (!files.some((f) => norm(f.url) === norm(url)) && sameSite(url, c.website)) {
    const g = gOf(url), b = bOf(url);
    files.push({ clientId: c.id, url, parent: "", kind: "error", http: 0, pages: 0, children: 0, bytes: 0, error: "Submitted to Google/Bing but couldn't be read here", checkedAt: now,
      google: gMaps ? (g ? { submitted: true, lastRead: g.lastDownloaded || null, errors: g.errors, warnings: g.warnings, pending: g.pending, urls: g.submittedUrls } : { submitted: false, lastRead: null }) : null,
      bing: bFeeds ? (b ? { submitted: true, lastRead: b.lastCrawled, status: b.status, urls: b.urlCount } : { submitted: false, lastRead: null }) : null });
  }
  if (files.length) {
    await db.insert(sitemapFiles).values(files).onConflictDoUpdate({ target: [sitemapFiles.clientId, sitemapFiles.url], set: { parent: sql`excluded.parent`, kind: sql`excluded.kind`, http: sql`excluded.http`, pages: sql`excluded.pages`, children: sql`excluded.children`, bytes: sql`excluded.bytes`, error: sql`excluded.error`, google: sql`excluded.google`, bing: sql`excluded.bing`, checkedAt: now } });
    await db.delete(sitemapFiles).where(and(eq(sitemapFiles.clientId, c.id), sql`${sitemapFiles.checkedAt} < ${now}`));
  }
  const pages = tree.pages.filter((p) => /^https?:\/\//.test(p.url) && isPageUrl(p.url) && sameSite(p.url, c.website!)).slice(0, 5000);
  if (!pages.length) return 0;
  for (let i = 0; i < pages.length; i += 500) {
    await db.insert(indexStatus).values(pages.slice(i, i + 500).map((p) => ({ clientId: c.id, url: p.url, sitemap: p.sitemap, sitemaps: p.sitemaps, inSitemap: true, lastSeen: now })))
      .onConflictDoUpdate({ target: [indexStatus.clientId, indexStatus.url], set: { inSitemap: true, sitemap: sql`excluded.sitemap`, sitemaps: sql`excluded.sitemaps`, lastSeen: now } });
  }
  // Every page still listed was just stamped with `now`; anything older has left the sitemap.
  await db.update(indexStatus).set({ inSitemap: false }).where(and(eq(indexStatus.clientId, c.id), eq(indexStatus.inSitemap, true), sql`${indexStatus.lastSeen} < ${now}`));
  return pages.length;
}

/** Pages listed in any of these sitemap files (older rows only know their first sitemap). */
const inSitemaps = (maps: string[]) => or(arrayOverlaps(indexStatus.sitemaps, maps), inArray(indexStatus.sitemap, maps));

/** A sitemap file plus every sitemap listed under it (for sitemap indexes). */
export async function sitemapFamily(clientId: string, url: string): Promise<string[]> {
  const files = await db.select({ url: sitemapFiles.url, parent: sitemapFiles.parent }).from(sitemapFiles).where(eq(sitemapFiles.clientId, clientId));
  return familyOf(files, url);
}

/** Submits one sitemap file to Search Console and Bing Webmaster (where connected). Changes nothing on the website. */
export async function submitSitemapFile(c: Client, url: string): Promise<string[]> {
  if (!c.website || !sameSite(url, c.website)) throw new Error("That sitemap isn't on this client's website.");
  const out: string[] = [];
  if (c.gscSiteUrl) { try { await gscSubmitSitemap(c.gscSiteUrl, url); out.push("Submitted to Google."); } catch (e) { out.push(`Google: ${clean(e)}`); } }
  const b = await bingSiteFor(c).catch((e) => ({ why: clean(e) }));
  if ("key" in b) { try { await bingSubmitFeed(b.key, b.site.url, url); out.push("Submitted to Bing."); } catch (e) { out.push(`Bing: ${clean(e)}`); } }
  else out.push(`Bing: ${b.why}`);
  return out;
}

const since = () => new Date(Date.now() - 864e5);
const clean = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/(access_token|token|apikey|key)=[^&\s]+/gi, "$1=***").slice(0, 200);

/** Runs `inspect` over the due rows, a few at a time, within the time budget. */
async function sweep(rows: Row[], due: Row[], concurrency: number, deadline: number, inspect: (r: Row) => Promise<"indexed" | "not_indexed">, fail: (r: Row, msg: string) => Promise<void>, dueTotal: number): Promise<EngineRun> {
  const out: EngineRun = { checked: 0, indexed: 0, notIndexed: 0, errors: 0, left: 0, stop: "" };
  let next = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < due.length && !out.stop && Date.now() < deadline) {
      const r = due[next++];
      try { const s = await inspect(r); out.checked++; if (s === "indexed") out.indexed++; else out.notIndexed++; }
      catch (e) { const msg = clean(e); if (isFatal(msg)) { out.stop = msg; break; } out.errors++; await fail(r, msg); }
    }
  }));
  out.left = Math.max(0, dueTotal - out.checked - out.errors);
  return out;
}

const pick = (rows: Row[], only: string | undefined, limit: number) => only ? rows.filter((r) => r.state === only).slice(0, limit) : pickDue(rows, new Date(), limit);
const dueCount = (rows: Row[], only: string | undefined) => only ? rows.filter((r) => r.state === only).length : pickDue(rows, new Date(), 1e6).length;

async function runGoogle(c: Client, limit: number, deadline: number, only: string | undefined, notes: string[], sitemaps?: string[]): Promise<EngineRun> {
  const site = c.gscSiteUrl!;
  const all = await db.select({ id: indexStatus.id, url: indexStatus.url, state: indexStatus.state, checkedAt: indexStatus.checkedAt }).from(indexStatus).where(and(eq(indexStatus.clientId, c.id), sitemaps?.length ? and(eq(indexStatus.inSitemap, true), inSitemaps(sitemaps)) : tracked)).orderBy(asc(indexStatus.url));
  const pages = all.filter((r) => isPageUrl(r.url)), rows = pages.filter((r) => inProperty(r.url, site));
  if (rows.length < pages.length) notes.push(`Google: ${pages.length - rows.length} page${pages.length - rows.length === 1 ? " is" : "s are"} outside the Search Console property (${site}) and can't be checked.`);
  const used = (await db.select({ n: sql<number>`count(*)::int` }).from(indexStatus).where(and(eq(indexStatus.clientId, c.id), isNotNull(indexStatus.checkedAt), gte(indexStatus.checkedAt, since()))))[0]?.n ?? 0;
  const allowed = quotaLeft(used, DAILY_QUOTA);
  if (!allowed) notes.push("Google: today's inspection limit for this site is used up. The rest is checked tomorrow.");
  return sweep(rows, pick(rows, only, Math.min(limit, allowed)), 4, deadline, (r) => inspectGoogle(site, r), googleFailed, dueCount(rows, only));
}

async function inspectGoogle(site: string, r: { id: string; url: string }): Promise<"indexed" | "not_indexed"> {
  const x = await gscInspect(site, r.url);
  const { state, reason } = classify(x);
  const crawl = x.lastCrawl ? new Date(x.lastCrawl) : null;
  await db.update(indexStatus).set({ state, reason, verdict: x.verdict, coverage: x.coverage, robots: x.robots, indexing: x.indexing, fetchState: x.fetch, googleCanonical: x.googleCanonical, userCanonical: x.userCanonical, lastCrawl: crawl && !isNaN(crawl.getTime()) ? crawl : null, checkedAt: new Date() }).where(eq(indexStatus.id, r.id));
  return state as "indexed" | "not_indexed";
}
const googleFailed = async (r: { id: string }, msg: string) => { await db.update(indexStatus).set({ state: "error", reason: "", coverage: msg.slice(0, 160), checkedAt: new Date() }).where(eq(indexStatus.id, r.id)); };

/** Bing answers "not found" for URLs it has no record of; that means Bing doesn't know the page, not a failed check. */
const bingMissing = (e: unknown) => (e instanceof ApiError && e.status === 404) || /not ?found|does not exist|no data|unknown url/i.test(e instanceof Error ? e.message : "");

async function runBing(c: Client, key: string, site: BingSite, limit: number, deadline: number, only: string | undefined, notes: string[], sitemaps?: string[]): Promise<EngineRun> {
  const rows = (await db.select({ id: indexStatus.id, url: indexStatus.url, state: indexStatus.bingState, checkedAt: indexStatus.bingCheckedAt }).from(indexStatus).where(and(eq(indexStatus.clientId, c.id), sitemaps?.length ? and(eq(indexStatus.inSitemap, true), inSitemaps(sitemaps)) : tracked)).orderBy(asc(indexStatus.url))).filter((r) => isPageUrl(r.url));
  const used = (await db.select({ n: sql<number>`count(*)::int` }).from(indexStatus).where(and(eq(indexStatus.clientId, c.id), isNotNull(indexStatus.bingCheckedAt), gte(indexStatus.bingCheckedAt, since()))))[0]?.n ?? 0;
  const allowed = quotaLeft(used, BING_DAILY_QUOTA);
  if (!allowed) notes.push("Bing: today's check limit for this site is used up. The rest is checked tomorrow.");
  return sweep(rows, pick(rows, only, Math.min(limit, allowed)), 2, deadline, (r) => inspectBing(key, site, r), bingFailed, dueCount(rows, only));
}

async function inspectBing(key: string, site: BingSite, r: { id: string; url: string }): Promise<"indexed" | "not_indexed"> {
  let raw: Record<string, unknown> | null;
  try { raw = await bingUrlInfo(key, site.url, r.url); } catch (e) { if (!bingMissing(e)) throw e; raw = null; }
  const info = { found: !!raw, http: Number(raw?.HttpStatus ?? 0) || 0, discovered: bingWhen(raw?.DiscoveryDate), crawled: bingWhen(raw?.LastCrawledDate) };
  const { state, reason } = classifyBing(info);
  await db.update(indexStatus).set({ bingState: state, bingReason: reason, bingHttp: info.http || null, bingDiscovered: info.discovered, bingCrawl: info.crawled, bingNote: "", bingCheckedAt: new Date() }).where(eq(indexStatus.id, r.id));
  return state as "indexed" | "not_indexed";
}
const bingFailed = async (r: { id: string }, msg: string) => { await db.update(indexStatus).set({ bingState: "error", bingReason: "", bingNote: msg.slice(0, 160), bingCheckedAt: new Date() }).where(eq(indexStatus.id, r.id)); };

/** Fetches the due pages (never-fetched first) a few at a time: answer code, redirects, title, canonical, robots. */
export async function crawlPages(c: Client, opts: { limit?: number; deadline?: number; sitemaps?: string[] } = {}): Promise<CrawlRun> {
  const rows = (await db.select({ id: indexStatus.id, url: indexStatus.url, crawl: indexStatus.crawl, crawledAt: indexStatus.crawledAt }).from(indexStatus)
    .where(and(eq(indexStatus.clientId, c.id), opts.sitemaps?.length ? and(eq(indexStatus.inSitemap, true), inSitemaps(opts.sitemaps)) : tracked))).filter((r) => isPageUrl(r.url));
  const [daily, known] = await Promise.all([dailyPages(c.id, rows.length), knownChanges(c.id)]);
  const all = crawlDue(rows, new Date(), 1e6, daily), due = all.slice(0, opts.limit ?? 300), deadline = opts.deadline ?? Date.now() + 120_000;
  const out: CrawlRun = { crawled: 0, redirects: 0, broken: 0, left: 0 };
  // One made-up address a week: does this site answer 404 for a page that doesn't exist?
  if (due.length) await probeMissingPage(c).catch(() => null);
  let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < due.length && Date.now() < deadline - 5_000) {
      const r = due[next++];
      const crawl = await crawlUrl(r.url, Math.min(15_000, Math.max(3_000, deadline - Date.now() - 2_000)));
      await saveCrawl(r, crawl, known);
      const v = crawlVerdict(r.url, crawl);
      out.crawled++; if (v === "redirect" || v === "redirect_home" || v === "redirect_broken") out.redirects++; if (v === "broken" || v === "server_error" || v === "redirect_broken") out.broken++;
    }
  }));
  out.left = Math.max(0, all.length - out.crawled);
  return out;
}

export type UrlCheck = { url: string; added: boolean; google: string; bing: string; crawl: string; error: string };

/** Checks a few chosen pages right now with Google, Bing and the Hub's own fetch. Pages not tracked yet are added ("added by hand"). */
/** Google inspections left today for this client (about 2,000 a day per site). */
export async function googleQuotaLeft(c: Client) {
  if (!c.gscSiteUrl) return 0;
  return quotaLeft((await db.select({ n: sql<number>`count(*)::int` }).from(indexStatus).where(and(eq(indexStatus.clientId, c.id), isNotNull(indexStatus.checkedAt), gte(indexStatus.checkedAt, since()))))[0]?.n ?? 0, DAILY_QUOTA);
}

/**
 * Checks pages now. `watch: false` checks without adding new pages to index coverage's watch list. A page Google
 * already inspected in the last 24 hours keeps that answer instead of using another inspection.
 */
export async function checkUrls(c: Client, urls: string[], o: { watch?: boolean } = {}): Promise<UrlCheck[]> {
  const watch = o.watch ?? true;
  if (!c.website) throw new Error("Add the client's website first.");
  const list = [...new Set(urls.map((u) => u.trim()).filter(Boolean))].slice(0, 20);
  for (const u of list) if (!/^https?:\/\//i.test(u) || !sameSite(u, c.website)) throw new Error(`${u.slice(0, 120)} isn't a page on ${c.website}.`);
  const known = new Map((await db.select({ id: indexStatus.id, url: indexStatus.url, inSitemap: indexStatus.inSitemap, origin: indexStatus.origin, state: indexStatus.state, reason: indexStatus.reason, checkedAt: indexStatus.checkedAt, crawl: indexStatus.crawl, crawledAt: indexStatus.crawledAt }).from(indexStatus).where(and(eq(indexStatus.clientId, c.id), inArray(indexStatus.url, list)))).map((r) => [r.url, r]));
  const fresh = list.filter((u) => !known.has(u));
  if (fresh.length) for (const r of await db.insert(indexStatus).values(fresh.map((url) => ({ clientId: c.id, url, inSitemap: false, origin: watch ? "manual" : "sitemap" }))).onConflictDoNothing().returning({ id: indexStatus.id, url: indexStatus.url, inSitemap: indexStatus.inSitemap, origin: indexStatus.origin, state: indexStatus.state, reason: indexStatus.reason, checkedAt: indexStatus.checkedAt, crawl: indexStatus.crawl, crawledAt: indexStatus.crawledAt })) known.set(r.url, r);
  // Pages that left the sitemap are watched again once someone checks them by hand.
  // (A one-off check, watch: false, stores its answer on a row index coverage doesn't watch.)
  const revive = watch ? [...known.values()].filter((r) => !r.inSitemap && r.origin === "sitemap").map((r) => r.id) : [];
  if (revive.length) await db.update(indexStatus).set({ origin: "manual" }).where(inArray(indexStatus.id, revive));
  const google = await googleQuotaLeft(c), recorded = await knownChanges(c.id);
  const bing = await bingSiteFor(c).catch((e) => ({ why: clean(e) }));
  const recent = (r: { checkedAt: Date | null; state: string } | undefined) => !!r?.checkedAt && r.checkedAt.getTime() > since().getTime() && (r.state === "indexed" || r.state === "not_indexed");
  let slot = 0;
  const slots = new Map(list.map((u) => [u, recent(known.get(u)) ? -1 : slot++]));
  return Promise.all(list.map(async (url): Promise<UrlCheck> => {
    const row = known.get(url), i = slots.get(url) ?? 0;
    if (!row) return { url, added: false, google: "", bing: "", crawl: "", error: "Couldn't add the page." };
    const res: UrlCheck = { url, added: fresh.includes(url), google: "", bing: "", crawl: "", error: "" };
    const [g, b, cr] = await Promise.all([
      !c.gscSiteUrl ? "Search Console not connected" : !inProperty(url, c.gscSiteUrl) ? "Outside the Search Console property" : i < 0 ? `${row.state === "indexed" ? "Indexed" : "Not indexed"}${row.reason && row.state !== "indexed" ? ` (${row.reason})` : ""}, checked in the last 24 hours (no new inspection used)` : i >= google ? "Today's Google limit is used up" : inspectGoogle(c.gscSiteUrl, row).catch(async (e) => { const m = clean(e); await googleFailed(row, m); return `Couldn't check: ${m}`; }),
      "key" in bing ? inspectBing(bing.key, bing.site, row).catch(async (e) => { const m = clean(e); await bingFailed(row, m); return `Couldn't check: ${m}`; }) : bing.why,
      crawlUrl(url).then(async (crawl) => { await saveCrawl(row, crawl, recorded); return crawlVerdict(url, crawl) ?? ""; }),
    ]);
    return { ...res, google: g, bing: b, crawl: cr };
  }));
}

/** The client's verified Bing site, or a reason why there is none. */
export async function bingSiteFor(c: Client, cache?: { sites?: BingSite[] }): Promise<{ key: string; site: BingSite } | { why: string }> {
  const key = await getBingKey();
  if (!key) return { why: "Bing Webmaster isn't connected (Settings → Connections)." };
  const sites = cache?.sites ?? await bingSites(key);
  if (cache) cache.sites = sites;
  const site = matchSite(sites, c.website);
  return site ? { key, site } : { why: "This website isn't verified in the connected Bing Webmaster account." };
}

/** Checks the pages that are due with Google and/or Bing (never-checked first). Stops on quota or permission errors, or when time runs out. */
export async function checkIndexCoverage(c: Client, opts: { engines?: Engine[]; limit?: number; budgetMs?: number; only?: "not_indexed"; sitemaps?: string[]; sync?: boolean; bingCache?: { sites?: BingSite[] } } = {}): Promise<CoverageRun> {
  const engines = opts.engines ?? ["google", "bing"], notes: string[] = [], deadline = Date.now() + (opts.budgetMs ?? 240_000), limit = opts.limit ?? 300;
  const bing = engines.includes("bing") ? await bingSiteFor(c, opts.bingCache).catch((e) => ({ why: `Bing: ${clean(e)}` })) : null;
  const google = engines.includes("google") && !!c.gscSiteUrl;
  if (engines.includes("google") && !c.gscSiteUrl) notes.push("Google: connect Search Console for this client first (Clients → edit).");
  if (bing && "why" in bing) notes.push(bing.why.startsWith("Bing") ? bing.why : `Bing: ${bing.why}`);
  if (!google && !(bing && "key" in bing)) notes.push("Only the Hub's own page check runs until Search Console or Bing Webmaster is connected.");
  if (!c.website) throw new Error("Add the client's website first.");
  const sitemapPages = opts.sync === false ? 0 : await syncSitemapPages(c, opts.bingCache);
  if (opts.sync !== false && !sitemapPages) notes.push("No sitemap pages found. Add the sitemap address on the client (Clients → edit), or check /sitemap.xml opens.");
  const searchPages = opts.sync === false ? 0 : await syncSearchPages(c).catch(() => 0);
  // Google, Bing and the Hub's own fetch run side by side; each has its own limits and time.
  const [g, b, crawl] = await Promise.all([
    google ? runGoogle(c, limit, deadline, opts.only, notes, opts.sitemaps) : null,
    bing && "key" in bing ? runBing(c, bing.key, bing.site, limit, deadline, opts.only, notes, opts.sitemaps) : null,
    opts.only ? null : crawlPages(c, { limit, deadline, sitemaps: opts.sitemaps }),
  ]);
  for (const [name, r] of [["Google", g], ["Bing", b]] as const) if (r?.stop) notes.push(`${name} stopped: ${r.stop}`);
  const left = Math.max(g?.left ?? 0, b?.left ?? 0, crawl?.left ?? 0);
  if (left > 0 && !g?.stop && !b?.stop) notes.push(`${left} more page${left === 1 ? "" : "s"} to check. They are checked automatically every 15 minutes.`);
  return { sitemapPages, searchPages, google: g, bing: b, crawl, notes };
}

/** Background top-up for the 15-minute job: one small batch per client, within a time budget. */
export async function runIndexCoverage(budgetMs = 60_000): Promise<{ checked: number; errors: string[] }> {
  const every = await db.select().from(clients).where(and(eq(clients.active, true), isNotNull(clients.website))).orderBy(asc(clients.id));
  // Start with another client each time, so a large site can't use up everyone's turn.
  const turn = every.length ? Math.floor(Date.now() / 900_000) % every.length : 0, list = [...every.slice(turn), ...every.slice(0, turn)];
  const started = Date.now(), errors: string[] = [], bingCache: { sites?: BingSite[] } = {};
  let checked = 0;
  for (const c of list) {
    const left = budgetMs - (Date.now() - started);
    if (left < 10_000) break;
    try {
      // Re-read the sitemap at most every 6 hours, and only check a small batch.
      const [m] = await db.select({ at: sql<Date | null>`max(${indexStatus.lastSeen})` }).from(indexStatus).where(eq(indexStatus.clientId, c.id));
      const sync = !m?.at || Date.now() - new Date(m.at).getTime() > 6 * 3600_000;
      const r = await checkIndexCoverage(c, { limit: 40, budgetMs: Math.min(left, 40_000), sync, bingCache });
      checked += (r.google?.checked ?? 0) + (r.bing?.checked ?? 0) + (r.crawl?.crawled ?? 0);
      for (const n of r.notes.filter((n) => n.includes("stopped:"))) errors.push(`${c.name}: ${n}`);
    } catch (e) {
      // Clients with neither engine set up are skipped quietly.
      const msg = clean(e);
      if (!/connect|isn't verified|isn't connected/i.test(msg)) errors.push(`${c.name}: ${msg.slice(0, 120)}`);
    }
  }
  return { checked, errors };
}
