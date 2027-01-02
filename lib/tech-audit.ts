import "server-only";
import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { db, seoIssues, pageStats, type Client } from "./db";
import { fetchSitemapUrls } from "./sitemap";
import { isPageUrl } from "./index-coverage-math";
import { imageKey, altIssues, analyzePage, crawlOrder, duplicates, extract, inspectOrder, robotsIssues, robotsOutage, sameCanonical, pageImageUrls, type Found } from "./tech-rules";
import { gscInspect, gscSitemaps } from "./integrations/google";
import { getBingKey } from "./service-config";
import { bingSites, matchSite, bingCrawlIssues } from "./integrations/bing";
import { isRateLimited, scanPace, type ScanPace } from "./scan-pace";
import type { PagePhoto } from "./alt-text";
import { getConnection, shopifyFor } from "./site-connections";
import { assertPublicUrl, safeFetch } from "./safe-fetch";
import { recordScan } from "./scan-log";
import { probeMissingPage } from "./missing-page-check";
import { probeText, probeUnreliable } from "./missing-page-rules";

const UA = { "user-agent": "MarketingHubAudit/1.0 (+technical SEO check)" };
const MAX_PAGES = 120;

function sameOrigin(a: string, b: string) { try { return new URL(a).host.replace(/^www\./, "") === new URL(b).host.replace(/^www\./, ""); } catch { return false; } }

async function fetchPage(url: string, origin: string) {
  let current = url, hops = 0;
  for (; hops <= 5; hops++) {
    let res: Response;
    try { await assertPublicUrl(current); res = await fetch(current, { redirect: "manual", headers: UA, signal: AbortSignal.timeout(12000), cache: "no-store" }); } catch { return { status: 0, hops, finalUrl: current, html: "", headerNoindex: false, retryAfter: null }; }
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      const next = new URL(res.headers.get("location")!, current).toString();
      if (!sameOrigin(next, origin) || !/^https?:/.test(next)) return { status: 200, hops: hops + 1, finalUrl: next, html: "", headerNoindex: false };
      current = next; continue;
    }
    const type = res.headers.get("content-type") ?? "";
    const html = res.ok && /html/i.test(type) ? (await res.text()).slice(0, 600000) : "";
    return { status: res.status, hops, finalUrl: current, html, retryAfter: res.headers.get("retry-after"), headerNoindex: /noindex/i.test(res.headers.get("x-robots-tag") ?? "") };
  }
  return { status: 200, hops, finalUrl: current, html: "", headerNoindex: false };
}

/**
 * Reads a page for the audit without blaming it for the scan: "too many requests" slows the whole scan down and the page is tried again,
 * and any other error must happen twice, a few seconds apart, before it counts.
 */
async function fetchSure(url: string, origin: string, pace: ScanPace, recheck: () => boolean) {
  for (let again = true; ;) {
    await pace.turn();
    const p = await fetchPage(url, origin);
    if (isRateLimited(p.status)) { if (pace.refused("retryAfter" in p ? p.retryAfter : null)) continue; return p; }
    if (!again || (p.status && p.status < 400) || !recheck()) return p;
    again = false;
    await new Promise((r) => setTimeout(r, 3000));
  }
}

/** Images (by imageKey) whose alt text is saved in the client's Shopify store. Empty without a connected store. */
async function savedAlts(c: Client): Promise<Set<string>> {
  const conn = await getConnection(c.id, "shopify");
  return new Set(conn ? (await shopifyFor(conn).savedImageAlts()).map(imageKey) : []);
}

type Row = { source: "site" | "gsc" | "bing"; kind: string; severity: string; url: string; title: string; detail: Record<string, unknown> };
const row = (source: Row["source"], url: string, f: Found): Row => ({ source, kind: f.kind, severity: f.severity, url, title: f.title, detail: f.detail ?? {} });

/** Stores what was found; anything of this source seen before and not found now is marked fixed (verified by the rescan). */
async function save(clientId: string, source: Row["source"], rows: Row[], scope: (issue: { url: string; kind: string; detail: unknown }) => boolean, started: Date) {
  for (let i = 0; i < rows.length; i += 100) {
    const chunk = rows.slice(i, i + 100).map((r) => ({ clientId, ...r }));
    if (!chunk.length) continue;
    await db.insert(seoIssues).values(chunk).onConflictDoUpdate({
      target: [seoIssues.clientId, seoIssues.source, seoIssues.kind, seoIssues.url],
      set: { severity: sql`excluded.severity`, title: sql`excluded.title`, detail: sql`excluded.detail`, lastSeen: new Date(), status: sql`case when ${seoIssues.status} in ('fixed') then 'open' else ${seoIssues.status} end`, resolvedAt: sql`case when ${seoIssues.status} = 'fixed' then null else ${seoIssues.resolvedAt} end` },
    });
  }
  const stale = await db.select({ id: seoIssues.id, url: seoIssues.url, kind: seoIssues.kind, detail: seoIssues.detail }).from(seoIssues).where(and(eq(seoIssues.clientId, clientId), eq(seoIssues.source, source), inArray(seoIssues.status, ["open", "awaiting_approval"]), lt(seoIssues.lastSeen, started)));
  const ids = stale.filter((s) => scope(s)).map((s) => s.id);
  if (ids.length) await db.update(seoIssues).set({ status: "fixed", resolvedAt: new Date() }).where(inArray(seoIssues.id, ids));
  return ids.length;
}

/** Checks each image address once (HEAD, then GET when HEAD isn't allowed). Returns the ones that are gone (404/410). */
export async function missingImages(urls: string[], max = 600): Promise<Set<string>> {
  const gone = new Set<string>(), list = urls.slice(0, max);
  let i = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (i < list.length) {
      const u = list[i++];
      let status = await safeFetch(u, { method: "HEAD", headers: UA, signal: AbortSignal.timeout(10000) }).then((r) => r.status).catch(() => 0);
      if (status === 405 || status === 403) status = await safeFetch(u, { headers: { ...UA, range: "bytes=0-0" }, signal: AbortSignal.timeout(10000) }).then((r) => { r.body?.cancel().catch(() => {}); return r.status; }).catch(() => 0);
      if (status === 404 || status === 410) gone.add(u);
    }
  }));
  return gone;
}

const robotsFetch = (origin: string) => safeFetch(`${origin}/robots.txt`, { headers: UA, signal: AbortSignal.timeout(10000) }).catch(() => null);

/** Opens pages live and tests the exact image addresses they use: which ones fail to load. Null = the page couldn't be read. */
export async function brokenImagesOn(pages: string[], origin: string, want: (image: string) => boolean = () => true, budgetMs = 25_000): Promise<Map<string, string[] | null>> {
  const out = new Map<string, string[] | null>(), found = new Map<string, string[]>(), until = Date.now() + budgetMs, queue = [...new Set(pages)];
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let url = queue.shift(); url; url = queue.shift()) {
      const p = Date.now() < until ? await fetchPage(url, origin) : null;
      if (p?.html && p.status === 200) found.set(url, pageImageUrls(p.html, p.finalUrl).filter(want)); else out.set(url, null);
    }
  }));
  const gone = await missingImages([...new Set([...found.values()].flat())], 200);
  for (const [url, imgs] of found) out.set(url, imgs.filter((u) => gone.has(u)));
  return out;
}

/** The client's pages by Search Console impressions (last 28-day snapshot). */
async function topPages(clientId: string) {
  return db.select({ page: pageStats.page, impressions: pageStats.impressions }).from(pageStats).where(eq(pageStats.clientId, clientId)).orderBy(sql`${pageStats.impressions} desc`).limit(1000).catch(() => []);
}

/** Pages to send to URL Inspection: home, pages with high-severity problems (most-seen first), then the top pages. */
export async function inspectionPages(c: Client, limit = 50): Promise<string[]> {
  if (!c.website) return [];
  const [stats, high] = await Promise.all([topPages(c.id), db.select({ url: seoIssues.url }).from(seoIssues).where(and(eq(seoIssues.clientId, c.id), eq(seoIssues.source, "site"), eq(seoIssues.severity, "high"), inArray(seoIssues.status, ["open", "awaiting_approval"])))]);
  return inspectOrder(new URL(c.website).origin + "/", stats, high.map((h) => h.url), limit);
}

/** Site problems judged without reading the page they are filed under (the homepage). */
const SITE_KINDS = ["not_https", "robots_server_error", "robots_missing", "robots_blocks_all", "sitemap_missing", "missing_pages_hidden"];
const ACROSS_PAGES = ["theme_images_no_alt", "alt_not_shown"];

export type AuditResult = { pages: number; found: number; fixed: number; notes: string[] };

/** Crawls the client's sitemap (up to 120 pages) and applies the technical rules. Read-only: nothing on the website is changed. */
export async function auditSite(c: Client): Promise<AuditResult> {
  if (!c.website) throw new Error("Add the client's website first.");
  const started = new Date(), origin = new URL(c.website).origin, notes: string[] = [];
  let robotsRes = await robotsFetch(origin);
  // A 5xx or 429 stops Google crawling the whole site: check twice so a single blip is not reported.
  if (robotsRes && robotsOutage(robotsRes.status)) { await new Promise((r) => setTimeout(r, 3000)); robotsRes = await robotsFetch(origin) ?? robotsRes; }
  // Site down or unreachable: stop instead of reporting robots.txt and sitemap as missing (and changing open issues).
  if (!robotsRes) {
    const home = await safeFetch(origin + "/", { headers: UA, signal: AbortSignal.timeout(15000) }).catch(() => null);
    if (!home) throw new Error(`Couldn't reach ${origin}. Check the website is online, then scan again. Nothing was changed.`);
  }
  const robots = robotsRes?.ok ? await robotsRes.text() : null;
  const sitemapUrls = await fetchSitemapUrls(origin, c.sitemapUrl).catch(() => []);
  const stats = await topPages(c.id);
  const { urls, ranked } = crawlOrder(origin + "/", sitemapUrls.filter(isPageUrl), stats, MAX_PAGES);
  const rows: Row[] = robotsIssues(robots, sitemapUrls.length > 0, origin.startsWith("https://"), robotsRes ? robotsRes.status : 0).map((f) => row("site", origin + "/", f));
  const probe = await probeMissingPage(c, true).catch(() => null);
  if (probeUnreliable(probe)) rows.push(row("site", origin + "/", { kind: "missing_pages_hidden", severity: "medium", title: "Missing pages don't answer 404", detail: { tested: probe!.url, status: probe!.status, finalUrl: probe!.finalUrl, note: probeText(probe) } }));
  const facts: { url: string; title: string; description: string; total: number; noAlt: PagePhoto[] }[] = [];
  const pageImages = new Map<string, string[]>();
  const pace = scanPace(), refused = new Set<string>();
  let next = 0, rechecks = 40;
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (next < urls.length) {
      const url = urls[next++];
      const p = await fetchSure(url, origin, pace, () => rechecks-- > 0);
      if (isRateLimited(p.status)) { refused.add(url); continue; }
      for (const f of analyzePage({ url, ...p })) rows.push(row("site", url, f));
      // A page that redirects shows another page, so its title and images are not its own.
      if (p.html && (!p.hops || sameCanonical(p.finalUrl || url, url))) { const e = extract(p.html); facts.push({ url, title: e.title, description: e.description, total: e.imagesTotal, noAlt: e.noAltPhotos }); pageImages.set(url, pageImageUrls(p.html, url)); }
    }
  }));
  for (const d of duplicates(facts)) rows.push(row("site", d.url, d.found));
  // Missing image files (deleted from the server): one issue per page, listing the files.
  const missing = await missingImages([...new Set([...pageImages.values()].flat())]);
  if (missing.size) for (const [url, imgs] of pageImages) {
    const gone = imgs.filter((u) => missing.has(u));
    if (gone.length) rows.push(row("site", url, { kind: "broken_images", severity: "high", title: `${gone.length} image${gone.length === 1 ? " is" : "s are"} missing (file not found)`, detail: { images: gone.slice(0, 20) } }));
  }
  // Alt text is judged over all pages together: theme images once for the site, and alt text Shopify holds but the theme leaves out on its own.
  const saved = facts.some((f) => f.noAlt.length) ? await savedAlts(c).catch((e) => { notes.push(`Couldn't read the alt text saved in Shopify (${e instanceof Error ? e.message.slice(0, 100) : "no answer"}), so images that have it may be listed as missing.`); return new Set<string>(); }) : new Set<string>();
  const read = new Set(facts.map((f) => f.url)), issues = rows.filter((r) => r.kind !== "images_no_alt" || !read.has(r.url));
  rows.splice(0, rows.length, ...issues, ...altIssues(facts, saved, origin + "/").map((i) => row("site", i.url, i.found)));
  if (refused.size) notes.push(`${refused.size} page${refused.size === 1 ? " was" : "s were"} not checked: the website asked the Hub to slow down. That is not a problem with the page${refused.size === 1 ? "" : "s"}. Scan again later to read ${refused.size === 1 ? "it" : "them"}.`);
  if (sitemapUrls.length > MAX_PAGES) notes.push(`Checked ${MAX_PAGES} of ${sitemapUrls.length} sitemap pages: ${ranked ? `the ${ranked} Google shows most first, then` : ""} the rest in sitemap order.`);
  const scanned = new Set(urls);
  const fixed = await save(c.id, "site", rows, ({ url: u, kind, detail }) => {
    // An earlier "too many requests" was never a problem with the page.
    if (kind === "server_error" && isRateLimited((detail as { status?: number } | null)?.status)) return true;
    // Problems seen across pages are only gone when every page was read.
    if (ACROSS_PAGES.includes(kind) && refused.size) return false;
    if (refused.has(u)) return u === origin + "/" && SITE_KINDS.includes(kind);
    return u === "" || scanned.has(u) || u === origin + "/";
  }, started);
  await recordScan(c.id, "site", { pages: urls.length - refused.size, found: rows.length });
  return { pages: urls.length - refused.size, found: rows.length, fixed, notes };
}

/** Google Search Console: sitemap problems plus URL Inspection on the pages most worth checking. */
export async function auditGoogle(c: Client, pages: string[], limit = 50): Promise<AuditResult> {
  if (!c.gscSiteUrl) throw new Error("Connect Search Console for this client first.");
  const started = new Date(), rows: Row[] = [], notes: string[] = [];
  const maps = await gscSitemaps(c.gscSiteUrl).catch(() => []);
  if (!maps.length) rows.push(row("gsc", "", { kind: "gsc_no_sitemap", severity: "high", title: "No sitemap submitted to Google Search Console" }));
  for (const m of maps) if (m.errors > 0) rows.push(row("gsc", m.path, { kind: "gsc_sitemap_errors", severity: "high", title: `Sitemap has ${m.errors} error${m.errors === 1 ? "" : "s"} in Search Console`, detail: { warnings: m.warnings } }));
  const checked: string[] = [];
  for (const url of pages.slice(0, limit)) {
    try {
      const r = await gscInspect(c.gscSiteUrl, url);
      checked.push(url);
      if (r.verdict && r.verdict !== "PASS") rows.push(row("gsc", url, { kind: "gsc_not_indexed", severity: /not found|404|5xx|blocked|noindex/i.test(r.coverage) ? "high" : "medium", title: `Google: ${r.coverage || "not indexed"}`, detail: r as unknown as Record<string, unknown> }));
      else if (r.googleCanonical && r.userCanonical && !sameCanonical(r.googleCanonical, r.userCanonical)) rows.push(row("gsc", url, { kind: "gsc_canonical_differs", severity: "medium", title: `Google chose ${r.googleCanonical} instead of the declared ${r.userCanonical}`, detail: r as unknown as Record<string, unknown> }));
    } catch (e) { notes.push(e instanceof Error ? e.message.slice(0, 120) : "Inspection failed."); break; }
  }
  const fixed = await save(c.id, "gsc", rows, ({ url: u }) => u === "" || u.includes("sitemap") || checked.includes(u), started);
  // Google refusing every page is not a finished scan.
  if (checked.length || !pages.length) await recordScan(c.id, "gsc", { pages: checked.length, found: rows.length });
  return { pages: checked.length, found: rows.length, fixed, notes };
}

/** Bing Webmaster: crawl issues Bing reports for the matched site. */
export async function auditBing(c: Client): Promise<AuditResult> {
  const key = await getBingKey();
  if (!key || !c.website) throw new Error("Connect Bing Webmaster in Settings first.");
  const site = matchSite(await bingSites(key), c.website);
  if (!site) throw new Error("This website is not verified in the connected Bing account.");
  const started = new Date();
  const issues = await bingCrawlIssues(key, site.url);
  const rows = issues.map((i) => row("bing", i.url, { kind: "bing_crawl_issue", severity: i.httpCode >= 400 ? "high" : "medium", title: i.httpCode >= 400 ? `Bing sees HTTP ${i.httpCode}` : "Bing reports a crawl or index issue", detail: { httpCode: i.httpCode, flags: i.issues, inLinks: i.inLinks } }));
  const fixed = await save(c.id, "bing", rows, () => true, started);
  await recordScan(c.id, "bing", { pages: issues.length, found: rows.length });
  return { pages: issues.length, found: rows.length, fixed, notes: [] };
}
