import "server-only";
import { and, eq, gte, sql } from "drizzle-orm";
import { db, gscFacts, indexStatus, sitemapFiles, type Client } from "./db";
import { daysAgo, lastNDays } from "./dates";
import { totalsFor } from "./metrics";
import { qualityReport, contentQualityAlert } from "./content-quality-rules";
import { templateCounted } from "./content-text";
import { securityAlerts, mergeSnapshot, type WpSnapshot } from "./site-security-rules";
import { emptyChecked, recheckSecurity, type AlertRow, type Checked } from "./alert-recheck-rules";
import { sitemapAlert, brokenPagesAlert, ga4TrackingAlert, shortUrl, type HealthAlert } from "./seo-health-rules";
import { spamAlert } from "./spam-rules";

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
    const rows = await db.select({ url: indexStatus.url, inSitemap: indexStatus.inSitemap, crawl: indexStatus.crawl }).from(indexStatus).where(and(eq(indexStatus.clientId, c.id), sql`(${indexStatus.crawl}->>'status')::int in (404, 410)`));
    // No answer from a page is not proof that it works: every page must have been read.
    const confirm = async () => {
      const [n] = await db.select({ ok: sql<number>`count(*) filter (where (${indexStatus.crawl}->>'status')::int between 200 and 399)::int`, unread: sql<number>`count(*) filter (where ${indexStatus.crawl} is not null and (coalesce((${indexStatus.crawl}->>'status')::int, 0) in (0, 429) or (${indexStatus.crawl}->>'status')::int >= 500))::int` }).from(indexStatus).where(eq(indexStatus.clientId, c.id));
      gone("broken_pages", n.ok > 0 && !n.unread, "No missing pages were found in the last page check.");
    };
    if (!rows.length) return confirm();
    const imp = await db.select({ page: gscFacts.page, impressions: sql<number>`sum(${gscFacts.impressions})::int` }).from(gscFacts)
      .where(and(eq(gscFacts.clientId, c.id), gte(gscFacts.date, since), sql`${gscFacts.page} in (${sql.join(rows.map((r) => sql`${r.url}`), sql`, `)})`)).groupBy(gscFacts.page);
    const by = new Map(imp.map((r) => [r.page, r.impressions]));
    add(brokenPagesAlert(rows.map((r) => ({ url: r.url, inSitemap: r.inSitemap, status: r.crawl?.status ?? null, impressions: by.get(r.url) ?? 0 })), c.website));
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
    if (rows.length < 5) return;
    const tpl = templateCounted(rows.map((r) => ({ url: r.url, words: r.crawl!.words, hash: r.crawl!.textHash })));
    add(contentQualityAlert(qualityReport(rows.map((r) => ({ url: r.url, title: r.crawl!.title, h1: r.crawl!.h1, words: r.crawl!.words, noindex: r.crawl!.noindex, canonical: r.crawl!.canonical, template: tpl.has(r.url), googleReason: r.reason })))));
    gone("content_quality", true, "The content problems are fixed.");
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
