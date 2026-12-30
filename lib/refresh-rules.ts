// Pure rules for content refresh suggestions (no server imports, so tests can load it directly).
import { sameSearch } from "./cannibalization";
import { isBranded } from "./seo-insights-math";
import { targetsForPage, targetTag, type TargetKeyword } from "./target-keywords-math";

export type RefreshQuery = { query: string; clicks: number; impressions: number; position: number; ctr: number };
export type BetterPage = { page: string; position: number };

/** A search phrased as a question (or a comparison): the kind a short, direct answer or FAQ entry serves. */
export const isQuestion = (q: string) =>
  /^(what|how|why|when|where|which|who|whose|can|could|does|do|did|is|are|was|were|should|will|would)\b/i.test(q.trim()) || /\?\s*$/.test(q) || /\b(vs|versus|difference between)\b/i.test(q);

/** Near-identical searches (word order, plurals) count once: the one with the most impressions. */
export function distinctQueries<T extends { query: string; impressions: number }>(rows: T[]): T[] {
  const out: T[] = [];
  for (const r of [...rows].sort((a, b) => b.impressions - a.impressions)) if (!out.some((o) => sameSearch(o.query, r.query))) out.push(r);
  return out;
}

/** The best-ranking page for each search (10+ impressions), keyed by lower-case query. */
export function bestPages(rows: { page: string; query: string; impressions: number; position: number }[]): Map<string, BetterPage> {
  const best = new Map<string, BetterPage>();
  for (const r of rows) {
    if (r.impressions < 10) continue;
    const k = r.query.toLowerCase(), b = best.get(k);
    if (!b || r.position < b.position) best.set(k, { page: r.page, position: r.position });
  }
  return best;
}

/** Another page of the site ranks clearly better (2+ places) for this search, so it belongs there. */
export function betterElsewhere(page: string, q: { query: string; position: number }, best: Map<string, BetterPage> | undefined): BetterPage | null {
  const b = best?.get(q.query.toLowerCase());
  return b && b.page !== page && b.position + 2 <= q.position ? b : null;
}

/**
 * Did this page fall on its own, or did the rest of the site fall too? A similar site-wide drop points to the season,
 * a Google update or tracking, so rewriting this page is not the fix. Needs 20+ previous clicks on the rest of the site.
 */
export function declineCause(page: { clicks: number; prevClicks: number }, site: { clicks: number; prevClicks: number }): { siteWide: boolean; restChange: number | null } {
  const rest = { clicks: site.clicks - page.clicks, prevClicks: site.prevClicks - page.prevClicks };
  if (rest.prevClicks < 20 || page.prevClicks <= 0) return { siteWide: false, restChange: null };
  const restRatio = rest.clicks / rest.prevClicks, pageRatio = page.clicks / page.prevClicks;
  return { siteWide: restRatio <= 0.85 && pageRatio >= restRatio - 0.15, restChange: Math.round((restRatio - 1) * 100) };
}

/**
 * The strongest target a page holds: by its tracked ranking page, or by a search it gets 10+ impressions for,
 * unless another page ranks clearly better for that search (then the target belongs to that page). Main beats tracked.
 */
export function pageTarget(page: string, targets: TargetKeyword[], queries: { query: string; impressions: number; position: number }[], best?: Map<string, BetterPage>): { main: boolean; keyword: string } | null {
  const found: { main: boolean; keyword: string }[] = targetsForPage(page, targets).map((t) => ({ main: t.main, keyword: t.keyword }));
  for (const q of queries) {
    if (q.impressions < 10 || betterElsewhere(page, q, best)) continue;
    const t = targetTag(q.query, targets);
    if (t) found.push({ main: t.level === "main", keyword: t.keyword });
  }
  return found.find((f) => f.main) ?? found[0] ?? null;
}

const short = (u: string) => u.replace(/^https?:\/\/[^/]+/, "") || "/";
const at = (q: RefreshQuery) => `position ${q.position.toFixed(1)}, ${q.impressions} impressions`;

/**
 * What to change on the page. Evidence only: every line comes from the supplied Search Console rows.
 * No FAQ per keyword: a question gets a direct answer; a search another page ranks better for gets a link, not a new section.
 */
export function refreshSuggestions(x: { page: string; queries: RefreshQuery[]; best?: Map<string, BetterPage>; brand?: string[]; ctrFix: boolean; decl: boolean; siteWide?: boolean; striking: boolean; /** The page the keyword map gives a search to, when it is not this one. */ owner?: (query: string) => string | null }): string[] {
  const list = distinctQueries(x.queries.filter((q) => !(x.brand?.length && isBranded(q.query, x.brand))));
  const out: string[] = [];
  const mapped = list.filter((q) => x.owner?.(q.query)), free = list.filter((q) => !x.owner?.(q.query));
  for (const q of mapped.slice(0, 2)) out.push(`“${q.query}” belongs to ${short(x.owner!(q.query)!)} in your keyword map. Don't add it here; link to that page instead.`);
  const gaps = free.filter((q) => q.position > 8 && q.impressions >= 10);
  const moved = gaps.map((q) => ({ q, b: betterElsewhere(x.page, q, x.best) })).filter((m) => m.b);
  const own = gaps.filter((q) => !betterElsewhere(x.page, q, x.best)).sort((a, b) => Number(isQuestion(b.query)) - Number(isQuestion(a.query)) || b.impressions - a.impressions).slice(0, 3);
  for (const q of own) out.push(isQuestion(q.query)
    ? `Answer “${q.query}” directly: a short paragraph under a clear heading, or in the page's FAQ if it already has one (${at(q)}).`
    : `Cover “${q.query}” in a heading or the opening lines, only if the page really offers it (${at(q)}).`);
  for (const { q, b } of moved.slice(0, 2)) out.push(`“${q.query}” is better served by ${short(b!.page)} (position ${b!.position.toFixed(1)}). Don't add it here; link to that page instead.`);
  for (const q of free.filter((q) => q.position <= 8 && q.impressions >= 10).slice(0, 2)) out.push(`Strengthen the opening and headings around “${q.query}”, where the page already ranks (position ${q.position.toFixed(1)}).`);
  if (x.ctrFix) out.push("Rewrite the SEO title and meta description with the CTR Rewriter, using the search queries above.");
  const stale = x.decl && !x.siteWide;
  if (x.decl && x.siteWide) out.push("The rest of the site lost clicks by a similar amount, so this is likely the season or a Google change, not this page. Compare with the same weeks last year before rewriting.");
  if (stale) out.push("Check dates, figures, offers and examples for anything outdated, and add what has changed since the page was written.");
  if (x.striking || stale) out.push("Add internal links to this page from related pages, and link out from it to your most relevant pages.");
  if (!out.length) out.push("Review the page against the queries above and fill any questions it does not yet answer.");
  return out;
}
