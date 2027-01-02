/**
 * Which page of a site a search belongs to, told from the addresses of its pages. Many sites have one page per city, brand or product. Those are no
 * rivals for a search that names none of them, and the page of another city is never the better place for a search, however high it ranks there.
 * Nothing about a client is written here. Pure: scripts/test-page-topic.mjs loads it.
 */
import { normKw, placesMeet, readPlaces, singular } from "./seo-sop-keywords";

/** What kind of page a URL is, from its path. Used to tell "same job" overlaps (merge) from "different jobs" (sharpen). */
export type PageKind = "home" | "article" | "product" | "category" | "page";
export function pageKind(url: string): PageKind {
  let path = url;
  try { path = new URL(url).pathname; } catch { /* already a path */ }
  path = path.toLowerCase().replace(/\/+$/, "");
  if (!path || path === "/") return "home";
  if (/\/(blog|blogs|news|articles?|guides?|posts?|insights|resources|learn)(\/|$)|\/\d{4}\/\d{2}\//.test(path)) return "article";
  if (/\/(products?|p|shop|item|buy)\//.test(path)) return "product";
  if (/\/(category|categories|collections?|c)\/|\/(product-category|shop)$/.test(path)) return "category";
  return "page";
}

/** Searches for something close by: Google answers them by where the person is, so the words alone never say which page is right. */
const NEAR = /(?:^| )(?:near by me|near me|near by|nearby|nearest|closest|close to me|around me|in my area|mere paas?|aas paas|मेरे पास|मेरे नजदीक|आस पास)(?= |$)/gu;
export const isNearMe = (query: string) => normKw(query).search(NEAR) >= 0;
/** Words that say what sort of page it is, or hold a search together: never what it is about. */
const PLAIN = new Set("service services product products blog blogs news article articles post posts page pages collection collections category categories location locations city cities area areas list listing listings tag tags index home www html php the and or of for in at on to from with by near an is are me my your our best top".split(" "));
const words = (text: string) => new Set(text.split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length > 1 && !PLAIN.has(w)).map(singular));
const clean = (page: string) => page.replace(/[?#].*$/, "").replace(/\/+$/, "");
function pathOf(page: string) { let p = clean(page); try { p = new URL(p).pathname; } catch { /* already a path */ } try { p = decodeURIComponent(p); } catch { /* as it is */ } return p.toLowerCase().replace(/\.(?:html?|php|aspx?)$/, "").replace(/\/+$/, ""); }

/** What a page is about: its place, when the site has pages for different ones, and its other words. */
export type Topic = { page: string; path: string; kind: PageKind; words: Set<string>; places: string[] };
export type SiteTopics = { all: Topic[]; of: (page: string) => Topic };
const meet = (a: string[], b: string[]) => a.some((x) => b.some((y) => placesMeet(x, y)));
const keyOf = (t: Topic) => [...t.words].sort().join(" ");
/** Every page of a site, read once. For a business in one city the name of that city sets no page apart, so it is left out. */
export function siteTopics(pages: Iterable<string>): SiteTopics {
  const read = (page: string): Topic => { const path = pathOf(page), at = readPlaces(path.replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")); return { page, path, kind: pageKind(page), words: words(at.rest), places: at.places }; };
  const by = new Map<string, Topic>();
  for (const p of pages) if (p && !by.has(clean(p))) by.set(clean(p), read(p));
  // An article or a product can have a place in its name (“Assam tea”). That makes it a page for a place only when the same page exists for another one.
  const towns = new Map<string, Set<string>>(), lists = (t: Topic) => t.kind === "article" || t.kind === "product";
  for (const t of by.values()) if (t.places.length && lists(t)) towns.set(keyOf(t), new Set([...(towns.get(keyOf(t)) ?? []), ...t.places]));
  const real = (t: Topic) => !lists(t) || (towns.get(keyOf(t))?.size ?? 0) > 1;
  for (const t of by.values()) if (t.places.length && !real(t)) t.places = [];
  const places = [...new Set([...by.values()].flatMap((t) => t.places))], many = places.some((a, i) => places.slice(i + 1).some((b) => !placesMeet(a, b)));
  if (!many) for (const t of by.values()) t.places = [];
  return { all: [...by.values()], of: (page) => { const t = by.get(clean(page)); if (t) return t; const r = read(page); return many && real(r) ? r : { ...r, places: [] }; } };
}

/** What a search asks for. */
type Asked = { words: Set<string>; places: string[]; near: boolean };
const asked = (query: string): Asked => { const q = normKw(query), near = isNearMe(q), at = readPlaces(q.replace(NEAR, " ")); return { words: words(at.rest), places: at.places, near }; };
/** How many things the search asks for a page has in its address, its place among them. */
const fit = (t: Topic, q: Asked) => [...q.words].filter((w) => t.words.has(w)).length + (q.places.length && t.places.length && meet(t.places, q.places) ? 1 : 0);
/** A page for a place the search doesn't ask for. Without a place in the search, every page for one place is as good as the next. */
const elsewhere = (t: Topic, q: Asked) => t.places.length > 0 && !meet(t.places, q.places);

export type RankedPage = { page: string; position: number };
/**
 * Another page this search belongs to: it ranks 2+ places higher and fits the search at least as well. Out are pages for another place, and pages
 * that are one of several alike (the page for one brand, for a search that names no brand). `ranked`: the site's pages for it, best first.
 */
export function betterPage(query: string, here: RankedPage, ranked: RankedPage[], site: SiteTopics): RankedPage | null {
  const me = site.of(here.page), high = ranked.filter((r) => clean(r.page) !== clean(here.page) && r.position + 2 <= here.position);
  if (!high.length) return null;
  const q = asked(query), mine = fit(me, q);
  if (q.near && me.places.length) return null; // the page for a place is the right one for people near it
  // Not for another place. When the search names none, a page for the same place as this one is fine too.
  const near = (t: Topic) => !elsewhere(t, q) || (!q.places.length && me.places.length > 0 && meet(t.places, me.places)), spare = (t: Topic) => [...t.words].filter((w) => !q.words.has(w)).length;
  return high.find((r) => {
    const t = site.of(r.page), f = fit(t, q);
    if (f < mine || !near(t)) return false;
    return (t.kind !== "page" && t.kind !== "category") || !site.all.some((o) => o !== t && (o.kind === "page" || o.kind === "category") && !o.path.startsWith(`${t.path}/`) && near(o) && (fit(o, q) > f || (fit(o, q) === f && spare(o) <= spare(t))));
  }) ?? null;
}

/** A search that names a place this page isn't for: the page that is for it, or null for the page when the site has none. Undefined: no such place is named. */
export function otherPlace(query: string, page: string, ranked: RankedPage[], site: SiteTopics): { place: string; page: string | null } | undefined {
  const q = asked(query), me = site.of(page);
  if (!q.places.length || (me.places.length && meet(me.places, q.places))) return undefined;
  const at = (t: Topic) => ranked.find((r) => clean(r.page) === clean(t.page))?.position ?? 999;
  const home = site.all.filter((t) => t !== me && t.places.length && meet(t.places, q.places)).sort((a, b) => fit(b, q) - fit(a, q) || at(a) - at(b) || a.path.length - b.path.length)[0];
  return home || me.places.length ? { place: q.places[0], page: home?.page ?? null } : undefined;
}
/** The page is for one place, so a “near me” search is its own. */
export const isPlacePage = (page: string, site: SiteTopics) => site.of(page).places.length > 0;

/**
 * Two pages of a site that both show for a search. rivals = they fight over it. own_place = pages for different places and the search names none, so
 * Google shows people the nearest. other_place = the search names a place and one of the two is for another. own_topic = each is about something the
 * search doesn't name (two brands, two products), so neither can take the other's place.
 */
export type Overlap = "rivals" | "own_place" | "other_place" | "own_topic";
export function overlap(query: string, a: string, b: string, site: SiteTopics): Overlap {
  const q = asked(query), x = site.of(a), y = site.of(b);
  if (x.places.length || y.places.length) {
    if (q.places.length) { if (elsewhere(x, q) || elsewhere(y, q)) return "other_place"; }
    else if (!meet(x.places, y.places)) return "own_place";
  }
  const own = (t: Topic, o: Topic) => [...t.words].filter((w) => !o.words.has(w)), sells = (t: Topic) => t.kind === "page" || t.kind === "category" || t.kind === "product", p = own(x, y), r = own(y, x);
  const shared = [...x.words].some((w) => y.words.has(w) && q.words.has(w));
  return sells(x) && sells(y) && p.length && r.length && (shared || (q.places.length > 0 && meet(x.places, y.places))) && ![...p, ...r].some((w) => q.words.has(w)) ? "own_topic" : "rivals";
}
/** The two pages stand in each other's way for this search. */
export const fight = (query: string, a: string, b: string, site: SiteTopics) => { const o = overlap(query, a, b, site); return o === "rivals" || o === "own_topic"; };
/** This page is for another place than the search names. */
export const isElsewhere = (query: string, page: string, site: SiteTopics) => { const q = asked(query); return q.places.length > 0 && elsewhere(site.of(page), q); };
/** The words of one page's address that the other doesn't have: “dell” and “hp”. */
export const ownWords = (page: string, other: string, site: SiteTopics) => { const o = site.of(other).words; return [...site.of(page).words].filter((w) => !o.has(w)); };
