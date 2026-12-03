import "server-only";
import { and, asc, eq, gte, isNotNull, sql } from "drizzle-orm";
import { db, clients, indexStatus, type Client } from "./db";
import { fetchSitemapUrls, sameSite } from "./sitemap";
import { gscInspect } from "./integrations/google";
import { classify, pickDue, quotaLeft, isFatal, inProperty, DAILY_QUOTA } from "./index-coverage-math";

/*
 * Index coverage: every page in the client's sitemap, checked one by one with Google's URL Inspection API,
 * stored as Indexed / Not indexed with the reason. Read-only: nothing on the website or in Search Console changes.
 */

export type CoverageRun = { sitemapPages: number; checked: number; indexed: number; notIndexed: number; errors: number; left: number; notes: string[] };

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

const checkedLast24h = async (clientId: string) => (await db.select({ n: sql<number>`count(*)::int` }).from(indexStatus).where(and(eq(indexStatus.clientId, clientId), isNotNull(indexStatus.checkedAt), gte(indexStatus.checkedAt, new Date(Date.now() - 864e5)))))[0]?.n ?? 0;

/** Inspects the pages that are due (never checked first). Stops on quota or permission errors, or when the time budget runs out. */
export async function checkIndexCoverage(c: Client, opts: { limit?: number; budgetMs?: number; only?: "not_indexed"; sync?: boolean } = {}): Promise<CoverageRun> {
  if (!c.gscSiteUrl) throw new Error("Connect Search Console for this client first (Clients → edit → Search Console property).");
  const site = c.gscSiteUrl, started = Date.now(), budget = opts.budgetMs ?? 240_000, notes: string[] = [];
  const sitemapPages = opts.sync === false ? 0 : await syncSitemapPages(c);
  if (opts.sync !== false && !sitemapPages) notes.push("No sitemap pages found. Add the sitemap address on the client (Clients → edit), or check /sitemap.xml opens.");
  const rows = await db.select({ id: indexStatus.id, url: indexStatus.url, state: indexStatus.state, checkedAt: indexStatus.checkedAt }).from(indexStatus)
    .where(and(eq(indexStatus.clientId, c.id), eq(indexStatus.inSitemap, true), opts.only ? eq(indexStatus.state, opts.only) : undefined)).orderBy(asc(indexStatus.url));
  const allowed = quotaLeft(await checkedLast24h(c.id));
  if (!allowed) notes.push("Google's daily inspection limit for this site is used up. The rest is checked tomorrow.");
  const inProp = rows.filter((r) => inProperty(r.url, site));
  if (inProp.length < rows.length) notes.push(`${rows.length - inProp.length} sitemap page${rows.length - inProp.length === 1 ? " is" : "s are"} outside the Search Console property (${site}) and can't be checked.`);
  const due = opts.only ? inProp.filter((r) => r.state === opts.only).slice(0, Math.min(opts.limit ?? 300, allowed)) : pickDue(inProp, new Date(), Math.min(opts.limit ?? 300, allowed));
  const out = { checked: 0, indexed: 0, notIndexed: 0, errors: 0 };
  let next = 0, stop = "";
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < due.length && !stop && Date.now() - started < budget) {
      const r = due[next++];
      try {
        const x = await gscInspect(site, r.url);
        const { state, reason } = classify(x);
        const crawl = x.lastCrawl ? new Date(x.lastCrawl) : null;
        await db.update(indexStatus).set({ state, reason, verdict: x.verdict, coverage: x.coverage, robots: x.robots, indexing: x.indexing, fetchState: x.fetch, googleCanonical: x.googleCanonical, userCanonical: x.userCanonical, lastCrawl: crawl && !isNaN(crawl.getTime()) ? crawl : null, checkedAt: new Date() }).where(eq(indexStatus.id, r.id));
        out.checked++; if (state === "indexed") out.indexed++; else out.notIndexed++;
      } catch (e) {
        const msg = (e instanceof Error ? e.message : String(e)).replace(/(access_token|token|key)=[^&\s]+/gi, "$1=***").slice(0, 200);
        if (isFatal(msg)) { stop = msg; break; }
        out.errors++;
        await db.update(indexStatus).set({ state: "error", reason: "", coverage: msg.slice(0, 160), checkedAt: new Date() }).where(eq(indexStatus.id, r.id));
      }
    }
  }));
  if (stop) notes.push(`Stopped: ${stop}`);
  const dueTotal = opts.only ? inProp.filter((r) => r.state === opts.only).length : pickDue(inProp, new Date(started), 1e6).length;
  const left = Math.max(0, dueTotal - out.checked - out.errors);
  if (left > 0 && !stop) notes.push(`${left} more page${left === 1 ? "" : "s"} to check. They are checked automatically every 15 minutes (up to ${DAILY_QUOTA} a day per site).`);
  return { sitemapPages, ...out, left, notes };
}

/** Background top-up for the 15-minute job: one small batch per client with Search Console, within a time budget. */
export async function runIndexCoverage(budgetMs = 60_000): Promise<{ checked: number; errors: string[] }> {
  const list = await db.select().from(clients).where(and(eq(clients.active, true), isNotNull(clients.gscSiteUrl)));
  const started = Date.now(), errors: string[] = [];
  let checked = 0;
  for (const c of list) {
    const left = budgetMs - (Date.now() - started);
    if (left < 10_000) break;
    try {
      // Re-read the sitemap at most every 6 hours, and only inspect a small batch.
      const [m] = await db.select({ at: sql<Date | null>`max(${indexStatus.lastSeen})` }).from(indexStatus).where(eq(indexStatus.clientId, c.id));
      const sync = !m?.at || Date.now() - new Date(m.at).getTime() > 6 * 3600_000;
      const r = await checkIndexCoverage(c, { limit: 40, budgetMs: Math.min(left, 40_000), sync });
      checked += r.checked;
      const stop = r.notes.find((n) => n.startsWith("Stopped:"));
      if (stop) errors.push(`${c.name}: ${stop}`);
    } catch (e) { errors.push(`${c.name}: ${e instanceof Error ? e.message.slice(0, 120) : e}`); }
  }
  return { checked, errors };
}
