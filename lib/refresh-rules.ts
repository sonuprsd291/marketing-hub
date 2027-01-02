// Pure rules for content refresh suggestions (no server imports, so tests can load it directly).
import { sameSearch } from "./cannibalization";
import { num } from "./format";
import { betterPage, isNearMe, isPlacePage, otherPlace, pageKind, siteTopics, type RankedPage, type SiteTopics } from "./page-topic-rules";
import { isBranded } from "./seo-insights-math";
import { targetsForPage, targetTag, type TargetKeyword } from "./target-keywords-math";

export type RefreshQuery = { query: string; clicks: number; impressions: number; position: number; ctr: number };
/** The site's pages for each search (10+ impressions, best position first, by lower-case search), and what every page is about. */
export type SiteSearches = { ranked: Map<string, RankedPage[]>; site: SiteTopics };

/** A search phrased as a question (or a comparison): the kind a short, direct answer or FAQ entry serves. */
export const isQuestion = (q: string) =>
  /^(what|how|why|when|where|which|who|whose|can|could|does|do|did|is|are|was|were|should|will|would)\b/i.test(q.trim()) || /\?\s*$/.test(q) || /\b(vs|versus|difference between)\b/i.test(q);

/** Near-identical searches (word order, plurals) count once: the one with the most impressions. */
export function distinctQueries<T extends { query: string; impressions: number }>(rows: T[]): T[] {
  const out: T[] = [];
  for (const r of [...rows].sort((a, b) => b.impressions - a.impressions)) if (!out.some((o) => sameSearch(o.query, r.query))) out.push(r);
  return out;
}

/** Read once from the rows of page and search. */
export function siteSearches(rows: { page: string; query: string; impressions: number; position: number }[]): SiteSearches {
  const ranked = new Map<string, RankedPage[]>();
  for (const r of rows) if (r.impressions >= 10) { const k = r.query.toLowerCase(), l = ranked.get(k), x = { page: r.page, position: r.position }; if (l) l.push(x); else ranked.set(k, [x]); }
  for (const l of ranked.values()) l.sort((a, b) => a.position - b.position);
  return { ranked, site: siteTopics(rows.map((r) => r.page)) };
}

/** Another page of the site ranks clearly better (2+ places) for this search and is about it, so it belongs there. Never the page of another city or brand. */
export function betterElsewhere(page: string, q: { query: string; position: number }, all: SiteSearches | undefined): RankedPage | null {
  return all ? betterPage(q.query, { page, position: q.position }, all.ranked.get(q.query.toLowerCase()) ?? [], all.site) : null;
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
export function pageTarget(page: string, targets: TargetKeyword[], queries: { query: string; impressions: number; position: number }[], best?: SiteSearches): { main: boolean; keyword: string } | null {
  const found: { main: boolean; keyword: string }[] = targetsForPage(page, targets).map((t) => ({ main: t.main, keyword: t.keyword }));
  for (const q of queries) {
    if (q.impressions < 10 || betterElsewhere(page, q, best)) continue;
    const t = targetTag(q.query, targets);
    if (t) found.push({ main: t.level === "main", keyword: t.keyword });
  }
  return found.find((f) => f.main) ?? found[0] ?? null;
}

const short = (u: string) => u.replace(/^https?:\/\/[^/]+/, "") || "/";
const nice = (place: string) => place.replace(/(?<!\p{L})\p{L}/gu, (c) => c.toUpperCase());
const at = (q: RefreshQuery) => `position ${q.position.toFixed(1)}, shown ${num(q.impressions)} times`;

/**
 * What to change on the page. Evidence only: every line comes from the supplied Search Console rows.
 * No FAQ per keyword: a question gets a direct answer; a search another page ranks better for gets a link, not a new section.
 * A search for another city is never added to this page, and “near me” is answered with the branch's details, not with those words.
 */
export function refreshSuggestions(x: { page: string; queries: RefreshQuery[]; best?: SiteSearches; brand?: string[]; ctrFix: boolean; decl: boolean; siteWide?: boolean; striking: boolean; /** The page the keyword map gives a search to, when it is not this one. */ owner?: (query: string) => string | null; /** The keyword map gives the search to this page. */ mine?: (query: string) => boolean }): string[] {
  const list = distinctQueries(x.queries.filter((q) => !(x.brand?.length && isBranded(q.query, x.brand))));
  const out: string[] = [];
  const mapped = list.filter((q) => x.owner?.(q.query)), free = list.filter((q) => !x.owner?.(q.query));
  for (const q of mapped.slice(0, 2)) out.push(`“${q.query}” belongs to ${short(x.owner!(q.query)!)} in your keyword map. Don't add it here; link to that page instead.`);
  const seen = free.filter((q) => q.impressions >= 10), moved = seen.filter((q) => q.position > 8).flatMap((q) => { const b = betterElsewhere(x.page, q, x.best); return b ? [{ q, b }] : []; });
  // A search for a place this page isn't about: linked to the page that is, or left alone when the site has none.
  const away = new Map(seen.filter((q) => !moved.some((m) => m.q === q)).flatMap((q) => { const o = x.best && !x.mine?.(q.query) ? otherPlace(q.query, x.page, x.best.ranked.get(q.query.toLowerCase()) ?? [], x.best.site) : undefined; return o ? [[q, o] as const] : []; }));
  const left = seen.filter((q) => !away.has(q) && !moved.some((m) => m.q === q)), near = left.filter((q) => isNearMe(q.query)), words = left.filter((q) => !near.includes(q)), kind = pageKind(x.page);
  const own = words.filter((q) => q.position > 8).sort((a, b) => Number(isQuestion(b.query)) - Number(isQuestion(a.query)) || b.impressions - a.impressions).slice(0, 3);
  for (const q of own) out.push(isQuestion(q.query)
    ? `Answer “${q.query}” directly: a short paragraph under a clear heading, or in the page's FAQ if it already has one (${at(q)}).`
    : `Cover “${q.query}” in a heading or the opening lines, only if the page really offers it (${at(q)}).`);
  const local = kind === "article" || kind === "product" ? undefined : near.find((q) => q.position > 8);
  if (local) out.push(`“${local.query}” is a local search. Near the top, show ${x.best && isPlacePage(x.page, x.best.site) ? "this branch's" : "your"} address, the areas covered, opening hours and a phone number (${at(local)}).`);
  for (const { q, b } of moved.slice(0, 2)) out.push(`“${q.query}” is better served by ${short(b.page)} (position ${b.position.toFixed(1)}). Don't add it here; link to that page instead.`);
  for (const [q, o] of [...away].filter(([, o]) => o.page).slice(0, 2)) out.push(`“${q.query}” is about ${nice(o.place)}. Don't add it here; link to ${short(o.page!)} instead.`);
  for (const q of words.filter((q) => q.position <= 8).slice(0, 2)) out.push(`Strengthen the opening and headings around “${q.query}”, where the page already ranks (position ${q.position.toFixed(1)}).`);
  if (x.ctrFix) out.push("Write a new Google title and description that answer the searches above.");
  const stale = x.decl && !x.siteWide;
  if (x.decl && x.siteWide) out.push("The rest of the site lost clicks by a similar amount, so this is likely the season or a Google change, not this page. Compare with the same weeks last year before rewriting.");
  if (stale) out.push("Check dates, figures, offers and examples for anything outdated, and add what has changed since the page was written.");
  if (x.striking || stale) out.push("Add internal links to this page from related pages, and link out from it to your most relevant pages.");
  if (!out.length) out.push("Review the page against the queries above and fill any questions it does not yet answer.");
  return out;
}
