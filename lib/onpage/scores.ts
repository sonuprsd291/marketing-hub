/** Pure scoring for SEO Home (no server imports). */
type Issue = { kind: string; source: string; severity: string };
const WEIGHT: Record<string, number> = { high: 12, medium: 6, low: 2 };
/**
 * Weighted by what a problem does to search, not by count. Site-wide crawl blockers cost most; length and
 * markup niceties (title length, alt text, extra H1s, self-canonicals) barely move it. A missing robots.txt costs nothing.
 */
export const KIND_WEIGHT: Record<string, number> = {
  robots_server_error: 40, robots_blocks_all: 40, not_https: 20, server_error: 15, noindex: 15, http_error: 10, gsc_not_indexed: 10,
  sitemap_missing: 8, gsc_no_sitemap: 8, gsc_sitemap_errors: 6,
  title_long: 1, title_short: 1, meta_long: 1, multiple_h1: 1, missing_canonical: 1, images_no_alt: 1, theme_images_no_alt: 1, alt_not_shown: 1, redirect_in_sitemap: 1, robots_missing: 0,
};
const weightOf = (kind: string, sev: string) => KIND_WEIGHT[kind] ?? WEIGHT[sev] ?? 2;

/**
 * The Hub's own progress meter (Google uses no such score). 100 = nothing open. Each open issue type costs its
 * impact weight, scaled from half to full as it spreads from 1 to 10+ pages. Never below 0.
 */
export function healthScore(issues: Issue[]) {
  const groups = new Map<string, { sev: string; n: number }>();
  const kinds = new Map<string, string>();
  for (const i of issues) { const k = `${i.source}:${i.kind}`; const g = groups.get(k); kinds.set(k, i.kind); groups.set(k, { sev: g && (WEIGHT[g.sev] ?? 0) > (WEIGHT[i.severity] ?? 0) ? g.sev : i.severity, n: (g?.n ?? 0) + 1 }); }
  let cost = 0;
  for (const [k, g] of groups) cost += weightOf(kinds.get(k)!, g.sev) * (0.5 + 0.5 * Math.min(1, (g.n - 1) / 9));
  return { score: Math.max(0, Math.round(100 - cost)), groups: groups.size, high: [...groups.values()].filter((g) => g.sev === "high").length };
}

type Measured = { url: string; field: string; after: string; applied: Record<string, unknown> };
type Outcome = { before: { clicks: number }; after: { clicks: number }; verdict: string; site?: { before: { clicks: number }; after: { clicks: number } } };
/**
 * Clicks above what the site's own trend predicts, per 28 days, across fixed pages (each page once, latest measured change).
 * Only changes measured against the site count towards clicks; older raw before/after numbers are not shown as gains.
 */
export function changeResults(changes: Measured[]) {
  const byPage = new Map<string, Outcome>();
  for (const c of changes) {
    const o = c.applied.outcome28 as Outcome | undefined;
    if (!o) continue;
    byPage.set((c.field === "redirect" ? c.after : c.url).replace(/[?#].*$/, "").replace(/\/+$/, ""), o);
  }
  let clicks = 0, compared = 0, improved = 0, worse = 0;
  for (const o of byPage.values()) {
    if (o.verdict === "improved") improved++;
    if (o.verdict === "worse") worse++;
    if (!o.site || o.site.before.clicks <= 0) continue;
    compared++;
    clicks += o.after.clicks - o.before.clicks * (o.site.after.clicks / o.site.before.clicks);
  }
  return { pages: byPage.size, compared, clicks: Math.round(clicks), improved, worse, unclear: byPage.size - improved - worse };
}
