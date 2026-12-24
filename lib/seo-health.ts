import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db, indexStatus, sitemapFiles, type Client } from "./db";
import { daysAgo, lastNDays, today } from "./dates";
import { pageTotalsFor } from "./page-totals";
import { totalsFor } from "./metrics";
import { qualityReport, contentQualityAlert } from "./content-quality-rules";
import { templateCounted } from "./content-text";
import { securityAlerts, mergeSnapshot, type WpSnapshot } from "./site-security-rules";
import { emptyChecked, recheckSecurity, type AlertRow, type Checked } from "./alert-recheck-rules";
import { sitemapAlert, brokenPagesAlert, ga4TrackingAlert, shortUrl, type HealthAlert } from "./seo-health-rules";
import { spamAlert } from "./spam-rules";
import { savedProbe } from "./missing-page-check";
import { probeAlert, probeUnreliable } from "./missing-page-rules";
import { crawlVerdict } from "./crawl-math";
import { isPageUrl } from "./index-coverage-math";

type Ctx = { rows: Map<string, AlertRow>; read: Set<string>; res: Checked };
/** Sitemap, broken-page, GA4 tracking, spam, content-quality and WordPress security alerts for one client, from data already synced (no extra API calls). */
export async function siteHealthAlerts(c: Client, { rows: known, read, res }: Ctx = { rows: new Map(), read: new Set(), res: emptyChecked() }): Promise<HealthAlert[]> {
  const out: HealthAlert[] = [];
  const gone = (type: string, ok: boolean, why: string) => { if (ok && !out.some((a) => a.type === type)) res.gone.set(type, why); };
  const add = (a: HealthAlert | null) => { if (a) out.push(a); };
  const safe = async <T,>(f: () => Promise<T>) => f().catch(() => null);

  await safe(async () => {
    const files = await db.select().from(sitemapFiles).where(eq(sitemapFiles.clientId, c.id));
    if (files.length) { add(sitemapAlert(files, !!c.gscSiteUrl, c.website)); gone("sitemap_problems", true, "The sitemaps have no problems now."); }
  });

  await safe(async () => {
    const since = daysAgo(28);
    const probe = await savedProbe(c), hidden = probeUnreliable(probe);
    add(probeAlert(probe));
    gone("missing_pages_hidden", probe?.result === "ok", "The site answers 404 for missing pages again.");
    const rows = (await db.select({ url: indexStatus.url, inSitemap: indexStatus.inSitemap, crawl: indexStatus.crawl }).from(indexStatus).where(and(eq(indexStatus.clientId, c.id), sql`((${indexStatus.crawl}->>'status')::int in (404, 410) or jsonb_array_length(coalesce(${indexStatus.crawl}->'hops', '[]'::jsonb)) > 0)`)))
      .map((r) => ({ ...r, home: crawlVerdict(r.url, r.crawl) === "redirect_home" })).filter((r) => isPageUrl(r.url) && (r.home || r.crawl?.status === 404 || r.crawl?.status === 410));
    // No answer from a page is not proof that it works: every page must have been read.
    const confirm = async () => {
      const [n] = await db.select({ ok: sql<number>`count(*) filter (where (${indexStatus.crawl}->>'status')::int between 200 and 399)::int`, unread: sql<number>`count(*) filter (where ${indexStatus.crawl} is not null and (coalesce((${indexStatus.crawl}->>'status')::int, 0) in (0, 429) or (${indexStatus.crawl}->>'status')::int >= 500))::int` }).from(indexStatus).where(eq(indexStatus.clientId, c.id));
      // Where missing pages answer "OK", no 404 proves nothing.
      gone("broken_pages", n.ok > 0 && !n.unread && !hidden, "No missing pages were found in the last page check.");
    };
    if (!rows.length) return confirm();
    const { rows: imp } = await pageTotalsFor(c.id, { start: since, end: today() }, { pages: rows.map((r) => r.url) });
    const by = new Map(imp.map((r) => [r.page, r.impressions]));
    add(brokenPagesAlert(rows.map((r) => ({ url: r.url, inSitemap: r.inSitemap, status: r.crawl?.status ?? null, impressions: by.get(r.url) ?? 0, home: r.home })), c.website));
    if (!out.some((a) => a.type === "broken_pages")) await confirm();
  });

  if (c.ga4PropertyId) await safe(async () => {
    const { current, previous } = lastNDays(30);
    const [cur, prev] = await Promise.all([totalsFor(c.id, "ga4", current), totalsFor(c.id, "ga4", previous)]);
    add(ga4TrackingAlert(cur, prev));
    gone("ga4_no_conversions", read.has("ga4") && cur.conversions > 0, "GA4 is counting key events again.");
  });

  // The same check, and the same saved result, as SEO → Health & security.
  await safe(async () => {
    const { healthCheck } = await import("./seo-sop");
    const { spam } = await healthCheck(c);
    add(spamAlert(spam, (u) => shortUrl(u, c.website)));
    gone("spam_content", spam.pages > 0 && !spam.notOpened && (!c.gscSiteUrl || (read.has("gsc") && spam.sources.newest === "ok")), "The spam check found no spam pages on the site or in Google.");
  });
  await safe(async () => {
    const rows = await db.select({ url: indexStatus.url, reason: indexStatus.reason, crawl: indexStatus.crawl }).from(indexStatus).where(and(eq(indexStatus.clientId, c.id), eq(indexStatus.inSitemap, true), sql`${indexStatus.crawl} is not null and (${indexStatus.crawl}->>'status')::int = 200`));
    if (!rows.length) return;
    // On a very small site every page must have been read before the problem can be called fixed.
    const [all] = await db.select({ n: sql<number>`count(*)::int` }).from(indexStatus).where(and(eq(indexStatus.clientId, c.id), eq(indexStatus.inSitemap, true)));
    const tpl = templateCounted(rows.map((r) => ({ url: r.url, words: r.crawl!.words, hash: r.crawl!.textHash })));
    if (rows.length >= 5) add(contentQualityAlert(qualityReport(rows.filter((r) => !r.crawl!.hops?.length).map((r) => ({ url: r.url, title: r.crawl!.title, h1: r.crawl!.h1, words: r.crawl!.words, noindex: r.crawl!.noindex, canonical: r.crawl!.canonical, template: tpl.has(r.url), googleReason: r.reason }))), (u) => shortUrl(u, c.website)));
    gone("content_quality", rows.length >= 5 || rows.length >= Number(all.n), "The content problems are fixed.");
  });
  await safe(async () => {
    const { getConnection, wordpressFor } = await import("./site-connections");
    const conn = await getConnection(c.id, "wordpress");
    if (!conn) return;
    const { getSetting, setSetting } = await import("./settings");
    const key = `wp_security_${c.id}`, raw = await getSetting(key);
    const prev = raw ? (JSON.parse(raw) as WpSnapshot) : null;
    const cur = await wordpressFor(conn).securitySnapshot();
    out.push(...securityAlerts(prev, cur));
    recheckSecurity(known, cur, res);
    await setSetting(key, JSON.stringify(mergeSnapshot(prev, cur)));
  });
  return out;
}
