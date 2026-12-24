import "server-only";
import { and, eq, gte, ne, sql } from "drizzle-orm";
import { db, gscFacts, indexStatus, seoKeywords, seoPages, seoServices, type Client } from "./db";
import { daysAgo } from "./dates";
import { gscQuery } from "./integrations/google";
import { safeFetch } from "./safe-fetch";
import { pageFacts } from "./seo-sop-content";
import { SPAM_LIKE, plainUrl, samePage, spamResult, spamWordsIn, worthOpening, type SpamClient, type SpamPage, type SpamResult } from "./spam-rules";

const UA = { "user-agent": "DBS-MarketingHub-SEO/1.0 (+https://marketingwithdbs.com)" };
/** Pages opened in one check. The rest keep their last known answer and are counted as not opened. */
const MAX_OPEN = 40, AT_ONCE = 5;
type Seen = { impressions: number; spam: number; words: Set<string> };

async function open(url: string): Promise<Pick<SpamPage, "status" | "movedTo" | "title" | "h1" | "text">> {
  try {
    const res = await safeFetch(url, { headers: UA, signal: AbortSignal.timeout(12000) }), movedTo = res.url && !samePage(res.url, url) ? res.url : null;
    if (res.status !== 200 || movedTo || !/html/i.test(res.headers.get("content-type") ?? "html")) { res.body?.cancel().catch(() => {}); return { status: res.status, movedTo, title: null, h1: null, text: null }; }
    const f = pageFacts((await res.text()).slice(0, 2_000_000), url);
    return { status: 200, movedTo: null, title: f.title, h1: f.h1[0] ?? null, text: f.text.slice(0, 200_000) };
  } catch { return { status: 0, movedTo: null, title: null, h1: null, text: null }; }
}

/** Looks at every page the Hub knows (sitemap, Search Console, Keyword Review) and opens the ones that look wrong. Saves nothing, changes nothing on the site. */
export async function findSpam(c: Client): Promise<SpamResult> {
  const [index, review, services, kept, shown, spamRows] = await Promise.all([
    db.select({ url: indexStatus.url, inSitemap: indexStatus.inSitemap, crawl: indexStatus.crawl }).from(indexStatus).where(eq(indexStatus.clientId, c.id)),
    db.select({ url: seoPages.url }).from(seoPages).where(eq(seoPages.clientId, c.id)),
    db.select({ name: seoServices.name }).from(seoServices).where(eq(seoServices.clientId, c.id)),
    db.select({ keyword: seoKeywords.keyword }).from(seoKeywords).where(and(eq(seoKeywords.clientId, c.id), eq(seoKeywords.verdict, "keep"))).limit(5000),
    c.gscSiteUrl ? db.select({ page: gscFacts.page, impressions: sql<number>`sum(${gscFacts.impressions})::int` }).from(gscFacts).where(and(eq(gscFacts.clientId, c.id), gte(gscFacts.date, daysAgo(28)), ne(gscFacts.page, ""))).groupBy(gscFacts.page) : [],
    c.gscSiteUrl ? db.select({ page: gscFacts.page, query: gscFacts.query, impressions: sql<number>`sum(${gscFacts.impressions})::int` }).from(gscFacts).where(and(eq(gscFacts.clientId, c.id), gte(gscFacts.date, daysAgo(28)), ne(gscFacts.page, ""), sql`${gscFacts.query} ilike any(array[${sql.join(SPAM_LIKE.map((x) => sql`${x}`), sql`, `)}])`)).groupBy(gscFacts.page, gscFacts.query).limit(20000) : [],
  ]);
  const p = c.businessProfile ?? {};
  const who: SpamClient = { website: c.website, own: [c.name, c.industry, p.offerings, p.keywords, p.audience, ...services.map((s) => s.name), ...kept.map((k) => k.keyword)].filter(Boolean).join(" · "), languages: [p.languages, p.markets].filter(Boolean).join(" ") };

  const seen = new Map<string, Seen>(), searches = new Map<string, number>();
  const at = (page: string) => seen.get(page) ?? seen.set(page, { impressions: 0, spam: 0, words: new Set() }).get(page)!;
  const note = (page: string, query: string, impressions: number) => { const words = spamWordsIn(query, who.own); if (!words.length) return; const s = at(page); s.spam += impressions; for (const w of words) s.words.add(w); searches.set(query, (searches.get(query) ?? 0) + impressions); };
  for (const r of shown) at(r.page).impressions += r.impressions;
  for (const r of spamRows) note(r.page, r.query, r.impressions);
  // The newest days are not final yet, so they are not in the store. New spam shows here first.
  let newest: SpamResult["sources"]["newest"] = "off";
  if (c.gscSiteUrl) try {
    const range = { startDate: daysAgo(3), endDate: daysAgo(0), dataState: "all" as const, rowLimit: 25000 };
    const [pages, both] = await Promise.all([gscQuery(c.gscSiteUrl, { ...range, dimensions: ["page"] }), gscQuery(c.gscSiteUrl, { ...range, dimensions: ["page", "query"] })]);
    for (const r of pages) at(r.keys[0]).impressions += r.impressions;
    for (const r of both) note(r.keys[0], r.keys[1], r.impressions);
    newest = "ok";
  } catch { newest = "failed"; }

  const byKey = new Map<string, SpamPage>(), crawl = new Map(index.map((i) => [i.url, i])), inReview = review.map((r) => r.url).filter((u): u is string => !!u), reviewed = new Set(inReview.map(plainUrl));
  for (const url of new Set([...crawl.keys(), ...seen.keys(), ...inReview])) {
    const i = crawl.get(url), s = seen.get(url);
    byKey.set(url, { url, title: i?.crawl?.title ?? null, h1: i?.crawl?.h1 ?? null, status: i?.crawl?.status ?? null, inSitemap: !!i?.inSitemap, inReview: reviewed.has(plainUrl(url)), impressions: s?.impressions ?? 0, spamShare: s?.impressions ? Math.min(1, s.spam / s.impressions) : s?.spam ? 1 : 0, spamSearches: s ? [...s.words] : [] });
  }
  const look = [...byKey.values()].filter((x) => worthOpening(x, who)).sort((a, b) => b.impressions - a.impressions), now = look.slice(0, MAX_OPEN);
  for (let i = 0; i < now.length; i += AT_ONCE) await Promise.all(now.slice(i, i + AT_ONCE).map(async (x) => {
    const r = await open(x.url);
    // No answer keeps the stored title, so the page is still judged on something it said itself.
    byKey.set(x.url, r.status === 200 && !r.movedTo ? { ...x, ...r } : { ...x, status: r.status, movedTo: r.movedTo });
  }));
  return spamResult([...byKey.values()], who, {
    at: new Date().toISOString(), opened: now.length, notOpened: look.length - now.length,
    sources: { search: !c.gscSiteUrl ? "off" : seen.size ? "ok" : "none", newest, sitemap: index.some((i) => i.inSitemap) ? "ok" : "none" },
    searches: [...searches].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([q]) => q),
  });
}
