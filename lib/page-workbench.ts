import "server-only";
import { and, count, eq, inArray, desc } from "drizzle-orm";
import { db, indexStatus, pageStats, seoIssues, seoChanges, type Client } from "@/lib/db";
import { crawlVerdict, urlKey } from "@/lib/crawl-math";
import { loadLinkScan } from "@/lib/internal-links";
import { rankTable } from "@/lib/rank-tracker";
import { pageOrder, type PageRow } from "@/lib/page-workbench-rules";

/** Every page the Hub knows for a client (from the page check list and Search Console), with what is wrong and what is waiting. DB only. */
export async function pageList(clientId: string, opts: { q?: string; limit?: number } = {}): Promise<{ rows: PageRow[]; total: number }> {
  const [idx, stats, issues, waiting] = await Promise.all([
    db.select({ url: indexStatus.url, state: indexStatus.state, crawl: indexStatus.crawl }).from(indexStatus).where(eq(indexStatus.clientId, clientId)),
    db.select({ page: pageStats.page, clicks: pageStats.clicks, impressions: pageStats.impressions, position: pageStats.position, prevClicks: pageStats.prevClicks }).from(pageStats).where(eq(pageStats.clientId, clientId)),
    db.select({ url: seoIssues.url, n: count() }).from(seoIssues).where(and(eq(seoIssues.clientId, clientId), eq(seoIssues.status, "open"))).groupBy(seoIssues.url),
    db.select({ url: seoChanges.url, n: count() }).from(seoChanges).where(and(eq(seoChanges.clientId, clientId), inArray(seoChanges.status, ["draft", "manual"]))).groupBy(seoChanges.url),
  ]);
  const rows = new Map<string, PageRow>();
  const row = (url: string) => { const k = urlKey(url); let r = rows.get(k); if (!r) rows.set(k, r = { url, clicks: 0, impressions: 0, position: 0, prevClicks: 0, google: null, verdict: null, issues: 0, waiting: 0 }); return r; };
  for (const s of stats) Object.assign(row(s.page), { clicks: s.clicks, impressions: s.impressions, position: s.position, prevClicks: s.prevClicks });
  for (const i of idx) Object.assign(row(i.url), { url: i.url, google: i.state, verdict: crawlVerdict(i.url, i.crawl) });
  for (const i of issues) if (i.url) row(i.url).issues += Number(i.n);
  for (const w of waiting) if (w.url) row(w.url).waiting += Number(w.n);
  const q = opts.q?.trim().toLowerCase();
  const all = [...rows.values()].filter((r) => !q || r.url.toLowerCase().includes(q)).sort(pageOrder);
  return { rows: all.slice(0, opts.limit ?? 200), total: all.length };
}

/** What the Hub holds for one page beyond Search Console: page check, index status, open problems, link ideas and tracked keywords. DB only. */
export async function pageWorkbench(c: Pick<Client, "id">, url: string) {
  const key = urlKey(url);
  const [[index], [stats], issues, scan, ranks] = await Promise.all([
    db.select().from(indexStatus).where(and(eq(indexStatus.clientId, c.id), eq(indexStatus.url, url))).limit(1),
    db.select().from(pageStats).where(and(eq(pageStats.clientId, c.id), eq(pageStats.page, url))).limit(1),
    db.select({ id: seoIssues.id, kind: seoIssues.kind, title: seoIssues.title, severity: seoIssues.severity, detail: seoIssues.detail }).from(seoIssues).where(and(eq(seoIssues.clientId, c.id), eq(seoIssues.url, url), eq(seoIssues.status, "open"))).orderBy(desc(seoIssues.lastSeen)).limit(20),
    loadLinkScan(c.id).catch(() => null),
    rankTable(c.id).catch(() => []),
  ]);
  const ideas = (scan?.items ?? []).filter((i) => !scan?.dismissed.includes(i.id) && !scan?.sent.includes(i.id));
  return {
    index: index ?? null,
    stats: stats ?? null,
    issues,
    linksOut: ideas.filter((i) => urlKey(i.source) === key),
    linksIn: ideas.filter((i) => urlKey(i.target) === key),
    linkScanAt: scan?.at ?? null,
    keywords: ranks.filter((r) => r.page && urlKey(r.page) === key),
  };
}
