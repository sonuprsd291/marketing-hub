import { getSession } from "@/lib/auth";
import { findClient } from "@/lib/queries";
import { selectedRange } from "@/lib/date-range";
import { seoInsights, competitorInsights } from "@/lib/seo-insights";
import { toCsv, intentOf, isBranded, keywordMovers, topPages, cannibalization } from "@/lib/seo-insights-math";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const TYPES = ["queries", "pages", "cannibalization", "movers-improved", "movers-declined", "movers-gained", "movers-lost", "competitors"] as const;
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
    if (type === "competitors") {
      const d = await competitorInsights(client);
      head = ["Keyword", "Searches per month", "Position", "Domain", "URL"];
      rows = d.snapshot.flatMap((k) => k.results.map((r) => [k.keyword, k.searches, r.position, r.domain, r.url ?? null]));
    } else {
      if (!client.gscSiteUrl) return new Response("Search Console is not connected for this client", { status: 400 });
      const d = await seoInsights(client, current, previous);
      if (type === "queries") {
        const prev = new Map(d.rows.prevQueries.map((r) => [r.key, r]));
        head = ["Search term", "Clicks", "Impressions", "CTR %", "Position", "Previous clicks", "Previous position", "Intent", "Brand"];
        rows = [...d.rows.queries].sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions).map((r) => {
          const p = prev.get(r.key);
          return [r.key, r.clicks, r.impressions, r.impressions ? Math.round((r.clicks / r.impressions) * 10000) / 100 : 0, Math.round(r.position * 10) / 10, p?.clicks ?? 0, p ? Math.round(p.position * 10) / 10 : null, intentOf(r.key, d.brand), isBranded(r.key, d.brand) ? "yes" : "no"];
        });
      } else if (type === "pages") {
        head = ["Page", "Clicks", "Previous clicks", "Impressions", "Position", "Keywords", "Keywords on page one", "Top keyword", "Top keyword position"];
        rows = topPages(d.rows.pages, d.rows.prevPages, d.rows.pageQueries, 25000).map((p) => [p.page, p.clicks, p.prevClicks, p.impressions, p.position, p.keywords, p.top10, p.topKeyword, p.topKeywordPosition]);
      } else if (type === "cannibalization") {
        head = ["Search term", "Action", "Why", "Total impressions", "Page", "Share of impressions %", "Position", "Clicks"];
        const ACTION = { fine: "No action", merge: "Merge", sharpen: "Sharpen" } as const;
        rows = cannibalization(d.rows.pageQueries, { limit: 5000, brand: d.brand, prev: d.rows.prevPageQueries }).flatMap((c) => c.pages.map((p) => [c.query, ACTION[c.action], [...c.harm, c.reason].join(" "), c.impressions, p.page, Math.round(p.share * 100), p.position, p.clicks]));
      } else {
        const list = keywordMovers(d.rows.queries, d.rows.prevQueries, { limit: 25000 })[type.slice(7) as "improved" | "declined" | "gained" | "lost"];
        head = ["Search term", "Position", "Previous position", "Change", "Clicks", "Previous clicks", "Impressions", "Previous impressions"];
        rows = list.map((m) => [m.query, m.position, m.prevPosition, m.change, m.clicks, m.prevClicks, m.impressions, m.prevImpressions]);
      }
    }
  } catch {
    return new Response("Search Console could not be read for these dates. Try again shortly.", { status: 502 });
  }
  const name = `${slug(client.name)}-${type}${type === "competitors" ? "" : `-${current.start}-to-${current.end}`}.csv`;
  return new Response(`﻿${toCsv(head, rows)}`, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" } });
}
