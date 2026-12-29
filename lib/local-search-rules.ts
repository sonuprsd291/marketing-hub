/*
 * "Near me" and city searches from Search Console, grouped by place, with the page that ranks. Pure: no server imports, so scripts/test-local-growth.mjs can load it.
 */
import { pagesNaming } from "./local-pages-rules";

export const NEAR_ME = ["near me", "near by me", "nearby", "near by", "nearest", "closest", "close to me", "around me", "in my area", "mere paas", "mere pass", "aas paas", "मेरे पास", "मेरे नजदीक", "आस पास"];
/** Cities people still search by an older or shorter name. */
const ALSO: string[][] = [["delhi", "new delhi"], ["bangalore", "bengaluru"], ["gurgaon", "gurugram"], ["mumbai", "bombay"], ["kolkata", "calcutta"], ["chennai", "madras"], ["mysore", "mysuru"], ["mangalore", "mangaluru"], ["vadodara", "baroda"], ["prayagraj", "allahabad"], ["varanasi", "banaras"], ["kochi", "cochin"], ["thiruvananthapuram", "trivandrum"], ["visakhapatnam", "vizag"], ["pondicherry", "puducherry"]];
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
const has = (query: string, word: string) => ` ${query} `.includes(` ${word} `);

export type Place = { name: string; words: string[] };
/** Each place once, with every name people search it by. */
export function placeWords(names: string[]): Place[] {
  const out = new Map<string, Place>();
  for (const name of names) {
    const n = norm(name), words = ALSO.find((a) => a.includes(n)) ?? [n];
    if (n.length >= 3 && !out.has(words[0])) out.set(words[0], { name: name.trim(), words });
  }
  return [...out.values()].slice(0, 60);
}

/** The place a search is about: "near me" first, then the longest place name in it. */
export function placeOfSearch(query: string, places: Place[]): string | null {
  const q = norm(query);
  if (NEAR_ME.some((w) => has(q, w))) return "";
  let best: { name: string; n: number } | null = null;
  for (const p of places) for (const w of p.words) if (has(q, w) && w.length > (best?.n ?? 0)) best = { name: p.name, n: w.length };
  return best?.name ?? null;
}

export type SearchRow = { query: string; clicks: number; impressions: number; positionSum: number; prevClicks: number; prevImpressions: number; prevPositionSum: number };
export type PageOf = { query: string; page: string; clicks: number; impressions: number };
export type LocalSearch = { query: string; clicks: number; impressions: number; position: number; before: number | null; page: string | null };
export type SearchGroup = {
  /** Empty for "near me". */
  place: string; clicks: number; prevClicks: number; impressions: number; position: number; before: number | null;
  /** Searches at positions 4 to 20: a push away from the top. */
  close: number; total: number; searches: LocalSearch[]; page: string | null;
  /** The site's own page for this place, when a different page is the one that ranks. */
  better: string | null; /** False only when the site's pages are known and none is about this place. */ hasPage: boolean;
};
const avg = (sum: number, n: number) => (n ? Math.round((sum / n) * 10) / 10 : null);
/** Averages from fewer views than this jump around, so no change is shown. */
const MIN_VIEWS = 5;
const top = (rows: PageOf[]) => { const m = new Map<string, { c: number; i: number }>(); for (const r of rows) { const x = m.get(r.page) ?? { c: 0, i: 0 }; m.set(r.page, { c: x.c + r.clicks, i: x.i + r.impressions }); } return [...m].sort((a, b) => b[1].c - a[1].c || b[1].i - a[1].i)[0]?.[0] ?? null; };
const path = (u: string) => { try { return new URL(u).pathname.replace(/\/+$/, "").toLowerCase(); } catch { return u; } };

export function groupSearches(rows: SearchRow[], pages: PageOf[], places: Place[], sitePages: string[], show = 10): { groups: SearchGroup[]; unseen: string[] } {
  const by = new Map<string, SearchRow[]>(), pageRows = new Map<string, PageOf[]>();
  for (const r of rows) { const k = placeOfSearch(r.query, places); if (k !== null) by.set(k, [...(by.get(k) ?? []), r]); }
  for (const p of pages) pageRows.set(p.query, [...(pageRows.get(p.query) ?? []), p]);
  const groups = [...by].flatMap(([place, list]) => {
    const now = list.filter((r) => r.impressions > 0);
    if (!now.length) return [];
    const sum = (k: Exclude<keyof SearchRow, "query">) => list.reduce((n, r) => n + r[k], 0);
    const searches = now.map((r) => ({ query: r.query, clicks: r.clicks, impressions: r.impressions, position: avg(r.positionSum, r.impressions)!, before: r.impressions >= MIN_VIEWS && r.prevImpressions >= MIN_VIEWS ? avg(r.prevPositionSum, r.prevImpressions) : null, page: top(pageRows.get(r.query) ?? []) })).sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions || a.query.localeCompare(b.query));
    const page = top(now.flatMap((r) => pageRows.get(r.query) ?? [])), p = places.find((x) => x.name === place);
    // A page that ranks counts even when the sitemap leaves it out.
    const known = [...new Set([...sitePages, ...searches.flatMap((s) => s.page ?? [])])], own = p ? [...new Set(p.words.flatMap((w) => pagesNaming(w, known)))] : [];
    return [{
      place, clicks: sum("clicks"), prevClicks: sum("prevClicks"), impressions: sum("impressions"), position: avg(sum("positionSum"), sum("impressions"))!, before: sum("prevImpressions") >= MIN_VIEWS ? avg(sum("prevPositionSum"), sum("prevImpressions")) : null,
      close: searches.filter((s) => s.position > 3 && s.position <= 20 && s.impressions >= MIN_VIEWS).length, total: searches.length, searches: searches.slice(0, show), page,
      better: own.length && page && !own.some((o) => path(o) === path(page)) ? own[0] : null, hasPage: !p || !sitePages.length || own.length > 0,
    }];
  }).sort((a, b) => Number(!!a.place) - Number(!!b.place) || b.clicks - a.clicks || b.impressions - a.impressions);
  return { groups, unseen: places.filter((p) => !groups.some((g) => g.place === p.name)).map((p) => p.name) };
}

const DAY = 86400000, add = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10), days = (r: { start: string; end: string }) => Math.round((Date.parse(r.end) - Date.parse(r.start)) / DAY) + 1;
type Range = { start: string; end: string };
/** Google publishes late. Stops at the last day it has, and cuts the period before to the same length, so late days don't look like a drop. Null when it has none of the period. */
export function fairRanges(cur: Range, prev: Range, last: string | null): { cur: Range; prev: Range; days: number; wanted: number } | null {
  if (!last || last < cur.start) return null;
  const now = { start: cur.start, end: last < cur.end ? last : cur.end }, wanted = days(cur), n = days(now);
  return { cur: now, prev: n < wanted && days(prev) > n ? { start: prev.start, end: add(prev.start, n - 1) } : prev, days: n, wanted };
}
