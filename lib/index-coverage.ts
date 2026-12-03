import "server-only";
import { and, asc, eq, gte, isNotNull, sql } from "drizzle-orm";
import { db, clients, indexStatus, type Client } from "./db";
import { fetchSitemapUrls, sameSite } from "./sitemap";
import { gscInspect } from "./integrations/google";
import { bingSites, bingUrlInfo, matchSite, type BingSite } from "./integrations/bing";
import { ApiError } from "./integrations/http";
import { getBingKey } from "./service-config";
import { classify, classifyBing, bingWhen, pickDue, quotaLeft, isFatal, inProperty, DAILY_QUOTA, BING_DAILY_QUOTA } from "./index-coverage-math";

/*
 * Index coverage: every page in the client's sitemap, checked one by one with Google (URL Inspection API) and
 * Bing (Webmaster GetUrlInfo), stored as Indexed / Not indexed with the reason.
 * Read-only: nothing on the website, in Search Console or in Bing Webmaster changes.
 */

export type Engine = "google" | "bing";
export type EngineRun = { checked: number; indexed: number; notIndexed: number; errors: number; left: number; stop: string };
export type CoverageRun = { sitemapPages: number; google: EngineRun | null; bing: EngineRun | null; notes: string[] };
type Row = { id: string; url: string; state: string; checkedAt: Date | null };

/** Saves the current sitemap list. Pages that left the sitemap are kept (marked) so their history stays. */
export async function syncSitemapPages(c: Client): Promise<number> {
  if (!c.website) throw new Error("Add the client's website first.");
  const urls = [...new Set((await fetchSitemapUrls(c.website, c.sitemapUrl).catch(() => [] as string[])).filter((u) => /^https?:\/\//.test(u) && sameSite(u, c.website!)))].slice(0, 5000);
  if (!urls.length) return 0;
  const now = new Date();
  for (let i = 0; i < urls.length; i += 500) {
    await db.insert(indexStatus).values(urls.slice(i, i + 500).map((url) => ({ clientId: c.id, url, inSitemap: true, lastSeen: now })))
      .onConflictDoUpdate({ target: [indexStatus.clientId, indexStatus.url], set: { inSitemap: true, lastSeen: now } });
  }
  // Every page still listed was just stamped with `now`; anything older has left the sitemap.
  await db.update(indexStatus).set({ inSitemap: false }).where(and(eq(indexStatus.clientId, c.id), eq(indexStatus.inSitemap, true), sql`${indexStatus.lastSeen} < ${now}`));
  return urls.length;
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

async function runGoogle(c: Client, limit: number, deadline: number, only: string | undefined, notes: string[]): Promise<EngineRun> {
  const site = c.gscSiteUrl!;
  const all = await db.select({ id: indexStatus.id, url: indexStatus.url, state: indexStatus.state, checkedAt: indexStatus.checkedAt }).from(indexStatus).where(and(eq(indexStatus.clientId, c.id), eq(indexStatus.inSitemap, true))).orderBy(asc(indexStatus.url));
  const rows = all.filter((r) => inProperty(r.url, site));
  if (rows.length < all.length) notes.push(`Google: ${all.length - rows.length} sitemap page${all.length - rows.length === 1 ? " is" : "s are"} outside the Search Console property (${site}) and can't be checked.`);
  const used = (await db.select({ n: sql<number>`count(*)::int` }).from(indexStatus).where(and(eq(indexStatus.clientId, c.id), isNotNull(indexStatus.checkedAt), gte(indexStatus.checkedAt, since()))))[0]?.n ?? 0;
  const allowed = quotaLeft(used, DAILY_QUOTA);
  if (!allowed) notes.push("Google: today's inspection limit for this site is used up. The rest is checked tomorrow.");
  return sweep(rows, pick(rows, only, Math.min(limit, allowed)), 4, deadline, async (r) => {
    const x = await gscInspect(site, r.url);
    const { state, reason } = classify(x);
    const crawl = x.lastCrawl ? new Date(x.lastCrawl) : null;
    await db.update(indexStatus).set({ state, reason, verdict: x.verdict, coverage: x.coverage, robots: x.robots, indexing: x.indexing, fetchState: x.fetch, googleCanonical: x.googleCanonical, userCanonical: x.userCanonical, lastCrawl: crawl && !isNaN(crawl.getTime()) ? crawl : null, checkedAt: new Date() }).where(eq(indexStatus.id, r.id));
    return state as "indexed" | "not_indexed";
  }, async (r, msg) => { await db.update(indexStatus).set({ state: "error", reason: "", coverage: msg.slice(0, 160), checkedAt: new Date() }).where(eq(indexStatus.id, r.id)); }, dueCount(rows, only));
}

/** Bing answers "not found" for URLs it has no record of; that means not in Bing's index, not a failed check. */
const bingMissing = (e: unknown) => (e instanceof ApiError && e.status === 404) || /not ?found|does not exist|no data|unknown url/i.test(e instanceof Error ? e.message : "");

async function runBing(c: Client, key: string, site: BingSite, limit: number, deadline: number, only: string | undefined, notes: string[]): Promise<EngineRun> {
  const rows = await db.select({ id: indexStatus.id, url: indexStatus.url, state: indexStatus.bingState, checkedAt: indexStatus.bingCheckedAt }).from(indexStatus).where(and(eq(indexStatus.clientId, c.id), eq(indexStatus.inSitemap, true))).orderBy(asc(indexStatus.url));
  const used = (await db.select({ n: sql<number>`count(*)::int` }).from(indexStatus).where(and(eq(indexStatus.clientId, c.id), isNotNull(indexStatus.bingCheckedAt), gte(indexStatus.bingCheckedAt, since()))))[0]?.n ?? 0;
  const allowed = quotaLeft(used, BING_DAILY_QUOTA);
  if (!allowed) notes.push("Bing: today's check limit for this site is used up. The rest is checked tomorrow.");
  return sweep(rows, pick(rows, only, Math.min(limit, allowed)), 2, deadline, async (r) => {
    let raw: Record<string, unknown> | null;
    try { raw = await bingUrlInfo(key, site.url, r.url); } catch (e) { if (!bingMissing(e)) throw e; raw = null; }
    const info = { found: !!raw, http: Number(raw?.HttpStatus ?? 0) || 0, discovered: bingWhen(raw?.DiscoveryDate), crawled: bingWhen(raw?.LastCrawledDate) };
    const { state, reason } = classifyBing(info);
    await db.update(indexStatus).set({ bingState: state, bingReason: reason, bingHttp: info.http || null, bingDiscovered: info.discovered, bingCrawl: info.crawled, bingNote: "", bingCheckedAt: new Date() }).where(eq(indexStatus.id, r.id));
    return state as "indexed" | "not_indexed";
  }, async (r, msg) => { await db.update(indexStatus).set({ bingState: "error", bingReason: "", bingNote: msg.slice(0, 160), bingCheckedAt: new Date() }).where(eq(indexStatus.id, r.id)); }, dueCount(rows, only));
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
export async function checkIndexCoverage(c: Client, opts: { engines?: Engine[]; limit?: number; budgetMs?: number; only?: "not_indexed"; sync?: boolean; bingCache?: { sites?: BingSite[] } } = {}): Promise<CoverageRun> {
  const engines = opts.engines ?? ["google", "bing"], notes: string[] = [], deadline = Date.now() + (opts.budgetMs ?? 240_000), limit = opts.limit ?? 300;
  const bing = engines.includes("bing") ? await bingSiteFor(c, opts.bingCache).catch((e) => ({ why: `Bing: ${clean(e)}` })) : null;
  const google = engines.includes("google") && !!c.gscSiteUrl;
  if (engines.includes("google") && !c.gscSiteUrl) notes.push("Google: connect Search Console for this client first (Clients → edit).");
  if (bing && "why" in bing) notes.push(bing.why.startsWith("Bing") ? bing.why : `Bing: ${bing.why}`);
  if (!google && !(bing && "key" in bing)) throw new Error(notes.join(" ") || "Connect Search Console or Bing Webmaster first.");
  const sitemapPages = opts.sync === false ? 0 : await syncSitemapPages(c);
  if (opts.sync !== false && !sitemapPages) notes.push("No sitemap pages found. Add the sitemap address on the client (Clients → edit), or check /sitemap.xml opens.");
  // Both engines run side by side; each has its own quota and time.
  const [g, b] = await Promise.all([
    google ? runGoogle(c, limit, deadline, opts.only, notes) : null,
    bing && "key" in bing ? runBing(c, bing.key, bing.site, limit, deadline, opts.only, notes) : null,
  ]);
  for (const [name, r] of [["Google", g], ["Bing", b]] as const) if (r?.stop) notes.push(`${name} stopped: ${r.stop}`);
  const left = Math.max(g?.left ?? 0, b?.left ?? 0);
  if (left > 0 && !g?.stop && !b?.stop) notes.push(`${left} more page${left === 1 ? "" : "s"} to check. They are checked automatically every 15 minutes.`);
  return { sitemapPages, google: g, bing: b, notes };
}

/** Background top-up for the 15-minute job: one small batch per client, within a time budget. */
export async function runIndexCoverage(budgetMs = 60_000): Promise<{ checked: number; errors: string[] }> {
  const list = await db.select().from(clients).where(and(eq(clients.active, true), isNotNull(clients.website)));
  const started = Date.now(), errors: string[] = [], bingCache: { sites?: BingSite[] } = {};
  const hasBing = !!(await getBingKey());
  let checked = 0;
  for (const c of list) {
    if (!c.gscSiteUrl && !hasBing) continue;
    const left = budgetMs - (Date.now() - started);
    if (left < 10_000) break;
    try {
      // Re-read the sitemap at most every 6 hours, and only check a small batch.
      const [m] = await db.select({ at: sql<Date | null>`max(${indexStatus.lastSeen})` }).from(indexStatus).where(eq(indexStatus.clientId, c.id));
      const sync = !m?.at || Date.now() - new Date(m.at).getTime() > 6 * 3600_000;
      const r = await checkIndexCoverage(c, { limit: 40, budgetMs: Math.min(left, 40_000), sync, bingCache });
      checked += (r.google?.checked ?? 0) + (r.bing?.checked ?? 0);
      for (const n of r.notes.filter((n) => n.includes("stopped:"))) errors.push(`${c.name}: ${n}`);
    } catch (e) {
      // Clients with neither engine set up are skipped quietly.
      const msg = clean(e);
      if (!/connect|isn't verified|isn't connected/i.test(msg)) errors.push(`${c.name}: ${msg.slice(0, 120)}`);
    }
  }
  return { checked, errors };
}
