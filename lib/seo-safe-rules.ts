/**
 * Rules that stop SEO work from costing rankings: match a search to a page the site already has before suggesting a new
 * one, show what a redirect would lose, and freeze a changed page until its result can be read.
 * Pure (no server imports) so scripts/test-seo-safe-rules.mjs can import it.
 */
import { PLACES, coreOf, type SopIntent } from "./seo-sop-keywords";
import { positionText, TOO_LITTLE } from "./seo-number-rules";
import { pageKind } from "./serp-mix-rules";

// ─── 1. Existing pages first ────────────────────────────
export type SitePage = { url: string; title?: string | null; h1?: string | null };
export type PageMatch = { url: string; how: "match" | "close" };

const STOP = new Set("a an and at by for from in is it its of on or our the to vs what which who why how when where with your you does do can are be near me india indian per 1 2 5 10 20 litre liter ltr ml kg gram pack #price #best".split(" "));
/** "Branded", "printed" and "with logo" are the same offer in other words, once something else names the page. */
const CUSTOM = new Set(["branded", "custom", "customised", "customized", "personalised", "personalized", "printed", "logo", "bespoke"]);
const plain = (s: string) => s.normalize("NFD").replace(/\p{M}+/gu, "").replace(/[-_/.+&|:,]+/g, " ");
/** The words that decide which page answers a search: no filler, plurals, supplier or price words. */
export function topicWords(s: string): string[] {
  const w = coreOf(plain(s)).split(" ").filter((x) => x && !STOP.has(x) && !/^\d+$/.test(x)).map((x) => (CUSTOM.has(x) ? "#custom" : x));
  return [...new Set(w)];
}
const slugOf = (url: string) => { try { const u = new URL(url); return decodeURIComponent(u.pathname).replace(/\.(html?|php|aspx?)$/i, ""); } catch { return url; } };
/** The page's own words: its address, and its title and H1 without the brand after a separator. */
const pageWords = (p: SitePage) => [...new Set([slugOf(p.url), (p.title ?? "").split(/\s[|–—-]\s/)[0], p.h1 ?? ""].flatMap(topicWords))];
/** Pages that never answer a buyer's search. */
const UTILITY = /\/(cart|checkout|my-account|account|login|register|wishlist|thank-you|privacy[^/]*|terms[^/]*|refund[^/]*|shipping-policy|cookie[^/]*|disclaimer|feed|author|tag|page|wp-[^/]*|__trashed[^/]*|sitemap[^/]*)(\/|$)/i;
export const isUtilityPage = (url: string) => UTILITY.test(slugOf(url));
/** Reads as an article from its address: a blog folder, a question or list, or a long sentence. */
export function isArticle(url: string) {
  if (pageKind(url) === "article") return true;
  const slug = slugOf(url).split("/").filter(Boolean).pop() ?? "";
  return /^(how|why|what|when|is|are|can|top|best|the-(best|rise|growing|benefits|environmental|ultimate)|\d+)-/.test(slug) || slug.split("-").length >= 8;
}
/** Words on most pages of the site ("water", "bottle"): they can't tell one page from another. */
export function commonWords(lists: string[][], min = 8, share = 0.4): Set<string> {
  if (lists.length < min) return new Set();
  const n = new Map<string, number>();
  for (const l of lists) for (const w of new Set(l)) n.set(w, (n.get(w) ?? 0) + 1);
  return new Set([...n].filter(([, c]) => c / lists.length >= share).map(([w]) => w));
}
const placeWords = new Set(PLACES.filter((p) => p !== "india").flatMap((p) => p.split(" ")));
/** What makes a search its own page: the words that aren't on every page. "hotel branded water" and "hotel water bottles" → "hotel". */
export function distinctWords(words: string[], common: Set<string>): string[] {
  const d = words.filter((w) => !common.has(w)), named = d.filter((w) => w !== "#custom");
  return named.length ? named : d;
}
export type SiteIndex = { pages: { page: SitePage; words: string[]; article: boolean }[]; common: Set<string> };
export function indexSite(pages: SitePage[]): SiteIndex {
  const list = pages.filter((p) => !isUtilityPage(p.url)).map((page) => ({ page, words: pageWords(page), article: isArticle(page.url) }));
  return { pages: list, common: commonWords(list.filter((p) => !p.article).map((p) => p.words)) };
}
/**
 * The page of the site that already covers a search, from its address, title and H1 (it may not rank yet).
 * "match" = use it. "close" = a person should look at it before a new page is written. A page about another city, or an
 * article for a buyer's search, is never a match.
 */
export function matchExistingPage(keyword: string, intent: SopIntent, site: SiteIndex): PageMatch | null {
  const words = topicWords(keyword), learn = intent === "informational";
  if (!words.length) return null;
  const own = distinctWords(words, site.common), generic = own.every((w) => site.common.has(w)) || !own.length;
  let best: { url: string; score: number } | null = null, close: { url: string; score: number } | null = null;
  for (const p of site.pages) {
    const has = new Set(p.words), hit = words.filter((w) => has.has(w)).length;
    if (!hit || p.words.some((w) => placeWords.has(w) && !words.includes(w))) continue;
    const need = generic ? words.filter((w) => w !== "#custom") : own;
    const covered = need.length > 0 && need.every((w) => has.has(w));
    const extra = distinctWords(p.words, site.common).filter((w) => !words.includes(w) && w !== "#custom").length;
    const score = hit / words.length + hit / Math.max(1, p.words.length);
    const ok = covered && hit / words.length >= 0.5 && p.article === learn && !(generic && extra > 1);
    if (ok) { if (!best || score > best.score) best = { url: p.page.url, score }; }
    else if (covered || (own.filter((w) => has.has(w)).length / Math.max(1, own.length) >= 0.5 && hit >= 2)) { if (!close || score > close.score) close = { url: p.page.url, score }; }
  }
  return best ? { url: best.url, how: "match" } : close ? { url: close.url, how: "close" } : null;
}
/** Near-identical searches share one page: the same words that matter, both to buy or both to learn. */
export function topicKey(keyword: string, common: Set<string>, intent: string) {
  const d = distinctWords(topicWords(keyword), common);
  return d.length ? `${intent === "informational" ? "learn" : "buy"}|${[...d].sort().join(" ")}` : null;
}

// ─── 2. Redirect guard ──────────────────────────────────
export type PageSearch = { query: string; clicks: number; impressions: number; position: number };
export type RedirectRisk = { level: "none" | "loses" | "unknown"; clicks: number; searches: PageSearch[]; text: string };
/** A search counts when Google shows the page in the top 20 for it, more than by accident. */
export const RISK_POSITION = 20, RISK_IMPRESSIONS = 10;
/** What a redirect away from this page would put at risk (last 90 days). No Search Console data = unknown, never "safe". */
export function redirectRisk(rows: PageSearch[], hasData: boolean): RedirectRisk {
  if (!hasData) return { level: "unknown", clicks: 0, searches: [], text: "No Search Console data to check what this page would lose." };
  const clicks = rows.reduce((s, r) => s + r.clicks, 0);
  const searches = rows.filter((r) => r.query && r.impressions >= RISK_IMPRESSIONS && r.position <= RISK_POSITION).sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions);
  if (!clicks && !searches.length) return { level: "none", clicks: 0, searches: [], text: "No clicks and no top-20 rankings in the last 90 days." };
  const top = searches.slice(0, 3).map((s) => `“${s.query}” (position ${s.position.toFixed(1)})`).join(", ");
  return { level: "loses", clicks, searches, text: `Would lose ${[clicks ? `${clicks} click${clicks === 1 ? "" : "s"}` : "", searches.length ? `${searches.length} top-20 ranking${searches.length === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ")} from the last 90 days${top ? `: ${top}` : ""}.` };
}

// ─── 3. Baseline, freeze, compare ───────────────────────
/** Four weeks: long enough to read a result, the same length as the baseline. */
export const FREEZE_DAYS = 28;
/** Edits in the first days belong to the same release (title, meta and H1 approved one after another). */
export const RELEASE_DAYS = 3;
/** Search Console publishes final numbers about three days late. */
export const GSC_DELAY = 3;
/** Fields that move rankings or click rate. Alt text, schema, share texts and technical fixes stay open during a freeze. */
export const FREEZE_FIELDS = ["title", "meta", "h1", "content"];
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
/** One page under every spelling of its address. */
export function pageKeyOf(url: string) {
  try { const u = new URL(url); return `${u.hostname.toLowerCase().replace(/^www\./, "")}${decodeURIComponent(u.pathname).replace(/\/+$/, "").toLowerCase()}${u.search}`; } catch { return url.trim().toLowerCase(); }
}
/** The spellings Search Console may have stored for a page. */
export function urlVariants(url: string): string[] {
  try {
    const u = new URL(url), host = u.hostname.replace(/^www\./, ""), path = u.pathname.replace(/\/+$/, "");
    return [...new Set(["https:", "http:"].flatMap((s) => [host, `www.${host}`].flatMap((h) => [`${s}//${h}${path}/${u.search}`, `${s}//${h}${path}${u.search}`])))];
  } catch { return [url]; }
}
/** Four weeks before the change (all final numbers), the freeze, and the four weeks after it. */
export function releaseWindows(changedOn: string) {
  return {
    freezeUntil: addDays(changedOn, FREEZE_DAYS),
    before: { start: addDays(changedOn, -GSC_DELAY - FREEZE_DAYS + 1), end: addDays(changedOn, -GSC_DELAY) },
    after: { start: addDays(changedOn, 1), end: addDays(changedOn, FREEZE_DAYS) },
    readyOn: addDays(changedOn, FREEZE_DAYS + GSC_DELAY),
  };
}
export type FreezeRow = { changedOn: string; freezeUntil: string; endedAt: Date | string | null };
export const isFrozen = (r: FreezeRow, today: string) => !r.endedAt && r.freezeUntil >= today;
/** Site problems whose fix would rewrite a frozen part of the page. A missing title or description is always worth fixing. */
const FROZEN_ISSUES = new Set(["title_long", "title_short", "duplicate_title", "meta_long", "duplicate_meta", "missing_h1", "multiple_h1"]);
export const issueWaits = (kind: string) => FROZEN_ISSUES.has(kind);
/** Looks a page up among the frozen ones, given a full address or only its path. */
export function frozenLookup(frozen: { url: string; freezeUntil: string }[]) {
  const pathOf = (u: string) => { try { return decodeURIComponent(new URL(u, "https://x.invalid").pathname).replace(/\/+$/, "").toLowerCase() || "/"; } catch { return u; } };
  const byKey = new Map(frozen.map((f) => [pageKeyOf(f.url), f.freezeUntil]));
  const byPath = new Map(frozen.filter((f) => !f.url.includes("?")).map((f) => [pathOf(f.url), f.freezeUntil]));
  return (page: string | null | undefined): string | null => !page ? null : (/^https?:/i.test(page) ? byKey.get(pageKeyOf(page)) : byPath.get(pathOf(page))) ?? null;
}
/** Why this edit has to wait, or null when it may go ahead. */
export function freezeBlock(r: FreezeRow | null | undefined, field: string, before: string, today: string): string | null {
  if (!r || !isFrozen(r, today) || !FREEZE_FIELDS.includes(field)) return null;
  if ((field === "title" || field === "meta") && !before.trim()) return null; // a missing title or description is always worth fixing
  if (today <= addDays(r.changedOn, RELEASE_DAYS)) return null;
  return `This page changed on ${nice(r.changedOn)} and is frozen until ${nice(r.freezeUntil)}, so its result can be read. If this can't wait, end the freeze in the Keyword Review first.`;
}
const nice = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
/** A page's numbers keep this many of its searches, biggest first. */
export const PAGE_SEARCHES = 25;
/** “8.0 → 6.1”. Too few views on both sides is said once. */
export const moveText = (before: string, after: string) => (before === TOO_LITTLE && after === TOO_LITTLE ? TOO_LITTLE : `${before} → ${after}`);
/** The same searches before and after, biggest first. One missing from a full list may still have been shown, so it is only called “not shown” when the list holds them all. */
export function compareSearches(before: PageSearch[], after: PageSearch[], limit = 5) {
  const now = new Map(after.map((r) => [r.query, r])), missing = after.length < PAGE_SEARCHES ? "not shown" : `not in the top ${PAGE_SEARCHES}`;
  return [...before].sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions).slice(0, limit).map((b) => { const a = now.get(b.query); return { query: b.query, move: moveText(positionText(b.position, b.impressions), a ? positionText(a.position, a.impressions) : missing) }; });
}
