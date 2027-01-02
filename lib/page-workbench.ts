import "server-only";
import { and, count, eq, inArray, desc, sql } from "drizzle-orm";
import { db, clients, contentIdeas, indexStatus, pageStats, seoIssues, seoChanges, type Client } from "@/lib/db";
import { crawlVerdict, urlKey } from "@/lib/crawl-math";
import { loadLinkScan } from "@/lib/internal-links";
import { rankTable } from "@/lib/rank-tracker";
import { pageTotalsFor } from "@/lib/page-totals";
import { shiftDay } from "@/lib/gsc-store-math";
import { searchDates } from "@/lib/search-dates";
import type { FairDates } from "@/lib/seo-number-rules";
import { writtenDraft } from "@/lib/draft-rules";
import { urlVariants } from "@/lib/seo-safe-rules";
import { pageOrder, withHubChanges, type PageRow } from "@/lib/page-workbench-rules";

export type PageListInfo = { rows: PageRow[]; total: number; /** Clicks on every page in these dates, before the search box. */ clicks: number; range: Win; /** store = Google's page totals; partial = searches added up while totals load; snapshot = the last 28-day sync; none = nothing read yet. */ source: "store" | "partial" | "snapshot" | "none"; /** The days that are compared; null for the snapshot, which has its own. */ dates: FairDates | null };
type Win = { start: string; end: string };
/** Every page the Hub knows for a client (from the page check list and Search Console), with what is wrong and what is waiting. DB only. */
export async function pageList(clientId: string, cur: Win, prev: Win, opts: { q?: string; limit?: number } = {}): Promise<PageListInfo> {
  const dates = await searchDates(clientId, cur, prev);
  const [idx, now, before, issues, waiting] = await Promise.all([
    db.select({ url: indexStatus.url, state: indexStatus.state, crawl: indexStatus.crawl }).from(indexStatus).where(eq(indexStatus.clientId, clientId)),
    pageTotalsFor(clientId, dates.current), pageTotalsFor(clientId, dates.previous),
    db.select({ url: seoIssues.url, n: count() }).from(seoIssues).where(and(eq(seoIssues.clientId, clientId), eq(seoIssues.status, "open"))).groupBy(seoIssues.url),
    db.select({ url: seoChanges.url, n: count() }).from(seoChanges).where(and(eq(seoChanges.clientId, clientId), inArray(seoChanges.status, ["draft", "manual"]))).groupBy(seoChanges.url),
  ]);
  const rows = new Map<string, PageRow>();
  const row = (url: string) => { const k = urlKey(url); let r = rows.get(k); if (!r) rows.set(k, r = { url, clicks: 0, impressions: 0, position: 0, prevClicks: 0, google: null, verdict: null, issues: 0, waiting: 0 }); return r; };
  let source: PageListInfo["source"] = now.days ? now.exact ? "store" : "partial" : "none", range: Win = dates.current;
  if (now.days) {
    // Addresses that differ only in capitals or a #part are one page: they add up.
    const pos = new Map<PageRow, number>();
    for (const s of now.rows) { const r = row(s.page); r.clicks += s.clicks; r.impressions += s.impressions; pos.set(r, (pos.get(r) ?? 0) + s.positionSum); }
    for (const [r, p] of pos) r.position = r.impressions ? p / r.impressions : 0;
    for (const s of before.rows) row(s.page).prevClicks += s.clicks;
  } else {
    const [stats, [c]] = await Promise.all([db.select().from(pageStats).where(eq(pageStats.clientId, clientId)), db.select({ at: clients.lastSyncedAt }).from(clients).where(eq(clients.id, clientId))]);
    if (stats.length) { const end = (c?.at ?? new Date()).toISOString().slice(0, 10); source = "snapshot"; range = { start: shiftDay(end, -30), end: shiftDay(end, -3) }; }
    for (const s of stats) Object.assign(row(s.page), { clicks: s.clicks, impressions: s.impressions, position: s.position, prevClicks: s.prevClicks });
  }
  for (const i of idx) Object.assign(row(i.url), { url: i.url, google: i.state, verdict: crawlVerdict(i.url, i.crawl) });
  for (const i of issues) if (i.url) row(i.url).issues += Number(i.n);
  for (const w of waiting) if (w.url) row(w.url).waiting += Number(w.n);
  const q = opts.q?.trim().toLowerCase(), clicks = [...rows.values()].reduce((n, r) => n + r.clicks, 0);
  const all = [...rows.values()].filter((r) => !q || r.url.toLowerCase().includes(q)).sort(pageOrder);
  return { rows: all.slice(0, opts.limit ?? 200), total: all.length, clicks, range, source, dates: source === "snapshot" ? null : dates };
}

/** The address the Hub already knows a page by. Typed without its last slash or with www it is still that page; one nobody knows stays as typed. */
export async function knownAddress(clientId: string, url: string): Promise<string> {
  const all = [...new Set([url, ...urlVariants(url).filter((u) => u.startsWith("https:"))])];
  const [stats, index] = await Promise.all([
    db.select({ url: pageStats.page }).from(pageStats).where(and(eq(pageStats.clientId, clientId), inArray(pageStats.page, all))).orderBy(desc(pageStats.impressions)),
    db.select({ url: indexStatus.url }).from(indexStatus).where(and(eq(indexStatus.clientId, clientId), inArray(indexStatus.url, all))),
  ]);
  const known = [...stats, ...index];
  return known.some((k) => k.url === url) ? url : known[0]?.url ?? url;
}

/** What the Hub holds for one page beyond Search Console: page check, index status, open problems, link ideas, tracked keywords, changes and drafts. DB only. */
export async function pageWorkbench(c: Pick<Client, "id">, url: string) {
  const key = urlKey(url), spellings = urlVariants(url);
  const [[index], issues, scan, ranks, changes, drafts] = await Promise.all([
    db.select().from(indexStatus).where(and(eq(indexStatus.clientId, c.id), eq(indexStatus.url, url))).limit(1),
    db.select({ id: seoIssues.id, kind: seoIssues.kind, title: seoIssues.title, severity: seoIssues.severity, detail: seoIssues.detail }).from(seoIssues).where(and(eq(seoIssues.clientId, c.id), inArray(seoIssues.url, spellings), eq(seoIssues.status, "open"))).orderBy(desc(seoIssues.lastSeen)).limit(20),
    loadLinkScan(c.id).catch(() => null),
    rankTable(c.id).catch(() => []),
    db.select({ id: seoChanges.id, field: seoChanges.field, before: seoChanges.before, after: seoChanges.after, status: seoChanges.status, applied: seoChanges.applied, createdAt: seoChanges.createdAt, appliedAt: seoChanges.appliedAt, rolledBackAt: seoChanges.rolledBackAt }).from(seoChanges).where(and(eq(seoChanges.clientId, c.id), inArray(seoChanges.url, spellings))).orderBy(desc(seoChanges.createdAt)).limit(40),
    db.select({ id: contentIdeas.id, status: contentIdeas.status, createdAt: contentIdeas.createdAt, brief: contentIdeas.brief, data: contentIdeas.data }).from(contentIdeas).where(and(eq(contentIdeas.clientId, c.id), eq(contentIdeas.type, "refresh"), inArray(sql`${contentIdeas.data}->>'sourceUrl'`, spellings))).orderBy(desc(contentIdeas.createdAt)).limit(5),
  ]);
  const ideas = (scan?.items ?? []).filter((i) => !scan?.dismissed.includes(i.id) && !scan?.sent.includes(i.id));
  // The page check can be a week old; what the Hub put live since is known already.
  const now = withHubChanges(index?.crawl ?? null, index?.crawledAt ?? null, changes.map((x) => ({ ...x, was: x.applied.before })));
  return {
    index: index ?? null,
    /** The last page check, with what the Hub itself changed since. */ page: now.facts, changedSince: now.changed,
    issues, ranks, changes,
    /** Refreshed texts. `waits`: written, and nobody sent or dismissed it yet. */
    drafts: drafts.flatMap((d) => (writtenDraft({ article: d.data.article, brief: d.brief, blocks: d.data.blocks }) ? [{ id: d.id, status: d.status, createdAt: d.createdAt, waits: !["done", "dismissed", "archived", "merged"].includes(d.status) && !d.data.changeId }] : [])),
    linksOut: ideas.filter((i) => urlKey(i.source) === key),
    linksIn: ideas.filter((i) => urlKey(i.target) === key),
    linkScanAt: scan?.at ?? null,
    keywords: ranks.filter((r) => r.page && urlKey(r.page) === key),
  };
}
export type PageFacts = Awaited<ReturnType<typeof pageWorkbench>>;
