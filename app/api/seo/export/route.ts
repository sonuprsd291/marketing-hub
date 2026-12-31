import { getSession } from "@/lib/auth";
import { findClient } from "@/lib/queries";
import { selectedRange } from "@/lib/date-range";
import { seoInsights, competitorInsights } from "@/lib/seo-insights";
import { exploreGsc, competingSearches, searchAppearances, storeStatus, volumeView } from "@/lib/gsc-store";
import { protectMerges } from "@/lib/seo-safe";
import { VOLUME_SOURCES } from "@/lib/keyword-volume-import";
import { explorerParams, shiftDay, appearanceName, GSC_STORE } from "@/lib/gsc-store-math";
import { toCsv, intentOf, isBranded, keywordMovers, topPages, cannibalization } from "@/lib/seo-insights-math";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const TYPES = ["queries", "pages", "cannibalization", "movers-improved", "movers-declined", "movers-gained", "movers-lost", "competitors", "search-data", "competing", "appearance", "volumes"] as const;
const STORE_TYPES = ["search-data", "competing", "appearance", "volumes"];
type ExportType = (typeof TYPES)[number];
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "client";

/** CSV download of a keyword report (SEO → Keyword insights / Competitors). Signed-in users only. */
export async function GET(req: Request) {
  if (!(await getSession())) return new Response("Unauthorized", { status: 401 });
  const params = Object.fromEntries(new URL(req.url).searchParams);
  const type = params.type as ExportType;
  if (!TYPES.includes(type)) return new Response("Unknown export", { status: 400 });
  const client = await findClient(params.client);
  if (!client) return new Response("Not found", { status: 404 });
  const { current, previous } = selectedRange(params);
  let head: string[], rows: (string | number | null)[][];
  try {
    if (STORE_TYPES.includes(type)) {
      // Full stored Search Console data (SEO → Search data): every row, no cap, for the dates and filters on screen.
      const p = explorerParams(params), st = await storeStatus(client.id);
      const end = p.end ?? st.last ?? shiftDay(new Date().toISOString().slice(0, 10), -3), start = p.start ?? shiftDay(end, -27);
      current.start = start; current.end = end;
      if (type === "volumes") {
        head = ["Keyword", "Monthly searches", "Competition", "Low bid", "High bid", "Impressions", "Clicks", "Position", "Seen %", "Source", "Updated"];
        rows = [];
        for (let offset = 0; offset < 100000; offset += GSC_STORE.maxLimit) {
          const v = await volumeView(client, { start, end, q: p.q || undefined, unseen: p.unseen, limit: GSC_STORE.maxLimit, offset });
          rows.push(...v.rows.map((r) => [r.keyword, r.searches, r.competition, r.lowBid, r.highBid, r.impressions, r.clicks, r.position, r.share, VOLUME_SOURCES[r.source ?? ""] ?? null, r.updatedAt.toISOString().slice(0, 10)]));
          if (offset + GSC_STORE.maxLimit >= v.total) break;
        }
      } else if (type === "appearance") {
        head = ["Search appearance", "Code", "Page", "Clicks", "Impressions", "CTR %", "Position"];
        rows = (await searchAppearances(client, { start, end, pagesPerType: 100000 })).flatMap((t) => [
          [t.name, t.code, "(all pages)", t.total?.clicks ?? 0, t.total?.impressions ?? 0, t.total?.ctr ?? 0, t.total?.position ?? null],
          ...t.pages.map((pg) => [appearanceName(t.code), t.code, pg.page, pg.clicks, pg.impressions, pg.ctr, pg.position]),
        ]);
      } else if (type === "competing") {
        const d = await competingSearches(client, { start, end, query: p.q || undefined, limit: GSC_STORE.maxLimit * 40 });
        head = ["Search term", "Action", "Why", "Total impressions", "Page", "Share of impressions %", "Position", "Clicks", "Impressions"];
        rows = d.searches.flatMap((x) => x.pages.map((pg) => [x.query, x.action, [...x.harm, x.reason].join(" "), x.impressions, pg.page, Math.round(pg.share * 100), pg.position, pg.clicks, pg.impressions]));
      } else {
        const LABEL = { query: "Search term", page: "Page", date: "Date", country: "Country", device: "Device" } as const;
        head = [...p.groupBy.map((g) => LABEL[g]), "Clicks", "Impressions", "CTR %", "Position", ...(p.compare ? ["Previous clicks", "Previous impressions", "Previous position"] : []), ...(p.keywords.length ? ["Found"] : []), ...(p.groupBy.includes("query") ? ["Intent", "Monthly searches"] : [])];
        rows = [];
        for (let offset = 0; offset < 200000; offset += GSC_STORE.maxLimit) {
          const d = await exploreGsc(client, { start, end, groupBy: p.groupBy, queries: p.keywords.length ? p.keywords : undefined, queryContains: p.q || undefined, pageContains: p.page || undefined, country: p.country, device: p.device, appearance: p.appearance || undefined, sort: p.sort, limit: GSC_STORE.maxLimit, offset, compare: p.compare });
          rows.push(...d.rows.map((r) => {
            const prev = "previous" in r ? r.previous : null, found = "found" in r ? r.found : true;
            return [...p.groupBy.map((g) => r[g] ?? ""), r.clicks, r.impressions, r.impressions ? r.ctr : null, r.position, ...(p.compare ? [prev?.clicks ?? null, prev?.impressions ?? null, prev?.position ?? null] : []), ...(p.keywords.length ? [found ? "yes" : "no impressions"] : []), ...(p.groupBy.includes("query") ? [("intent" in r && r.intent) || "", r.volume ?? null] : [])];
          }));
          if (offset + GSC_STORE.maxLimit >= d.total) break;
        }
      }
    } else if (type === "competitors") {
      const d = await competitorInsights(client);
      head = ["Keyword", "Searches per month", "Position", "Domain", "URL"];
      rows = d.snapshot.flatMap((k) => k.results.map((r) => [k.keyword, k.searches, r.position, r.domain, r.url ?? null]));
    } else {
      if (!client.gscSiteUrl) return new Response("Search Console is not connected for this client", { status: 400 });
      const d = await seoInsights(client, current, previous), { searches, pages } = d.known; // a period without data leaves its cells empty
      if (type === "queries") {
        const prev = new Map(d.rows.prevQueries.map((r) => [r.key, r]));
        head = ["Search term", "Clicks", "Impressions", "CTR %", "Position", "Previous clicks", "Previous position", "Intent", "Brand"];
        rows = [...d.rows.queries].sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions).map((r) => {
          const p = prev.get(r.key);
          return [r.key, r.clicks, r.impressions, r.impressions ? Math.round((r.clicks / r.impressions) * 10000) / 100 : 0, Math.round(r.position * 10) / 10, p?.clicks ?? (searches.before ? 0 : null), p ? Math.round(p.position * 10) / 10 : null, intentOf(r.key, d.brand, d.vocab), isBranded(r.key, d.brand) ? "yes" : "no"];
        });
      } else if (type === "pages") {
        head = ["Page", "Clicks", "Previous clicks", "Impressions", "Position", "Keywords", "Keywords on page one", "Top keyword", "Top keyword position"];
        rows = topPages(d.rows.pages, d.rows.prevPages, d.rows.pageQueries, 25000).map((p) => [p.page, p.clicks, pages.before ? p.prevClicks : null, p.impressions, p.position, p.keywords, p.top10, p.topKeyword, p.topKeywordPosition]);
      } else if (type === "cannibalization") {
        head = ["Search term", "Action", "Why", "Total impressions", "Page", "Share of impressions %", "Position", "Clicks"];
        const ACTION = { fine: "No action", merge: "Merge", sharpen: "Sharpen" } as const;
        rows = (await protectMerges(client.id, cannibalization(d.rows.pageQueries, { limit: 5000, brand: d.brand, prev: d.rows.prevPageQueries }))).flatMap((c) => c.pages.map((p) => [c.query, ACTION[c.action], [...c.harm, c.reason].join(" "), c.impressions, p.page, Math.round(p.share * 100), p.position, p.clicks]));
      } else {
        const list = keywordMovers(d.rows.queries, d.rows.prevQueries, { limit: 25000 })[type.slice(7) as "improved" | "declined" | "gained" | "lost"];
        head = ["Search term", "Position", "Previous position", "Change", "Clicks", "Previous clicks", "Impressions", "Previous impressions"];
        rows = searches.now && searches.before ? list.map((m) => [m.query, m.position, m.prevPosition, m.change, m.clicks, m.prevClicks, m.impressions, m.prevImpressions]) : [];
      }
    }
  } catch {
    return new Response("Search Console could not be read for these dates. Try again shortly.", { status: 502 });
  }
  const name = `${slug(client.name)}-${type}${type === "competitors" ? "" : `-${current.start}-to-${current.end}`}.csv`;
  return new Response(`﻿${toCsv(head, rows)}`, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" } });
}
