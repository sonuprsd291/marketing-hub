/*
 * Branch and city pages: which branch or city has its own page on the website, and whether a new one is different enough to publish.
 * Pure: no server imports, so scripts/test-local-pages.mjs can load it.
 *
 * Google treats many near-copies that only swap the city name as doorway pages (spam), so a draft too close to another page is refused.
 */
import { slug } from "./gbp-profile-rules";

export type BranchIn = { location: string; label: string; address: string; website: string | null; /** What the link answered when last read. */ status: number | null };
export type BranchPage = { location: string; label: string; city: string; state: "linked" | "exists" | "shared" | "missing"; page: string | null };
export type CityPage = { city: string; searches: number; page: string | null };

const parts = (address: string) => address.split(",").map((x) => x.trim()).filter(Boolean);
/** Addresses are "street, city, state". */
export const cityOf = (address: string) => { const p = parts(address); return p.length > 1 ? p[p.length - 2] : p[0] ?? ""; };
/** The neighbourhood, when the address names one before the city. */
export const areaOf = (address: string) => { const p = parts(address); return p.length > 3 ? p[p.length - 3] : ""; };
const pathOf = (u: string) => { try { return decodeURIComponent(new URL(u).pathname).toLowerCase(); } catch { return "/"; } };
export const isHome = (u: string) => pathOf(u).replace(/\/+$/, "") === "";
const plainPage = (u: string) => { try { const x = new URL(u); return `${x.hostname.replace(/^www\./, "")}${x.pathname.replace(/\/+$/, "")}`.toLowerCase(); } catch { return u; } };
const sameHost = (u: string, site: string | null) => { try { return !!site && new URL(u).hostname.replace(/^www\./, "") === new URL(site).hostname.replace(/^www\./, ""); } catch { return false; } };
const NOT_LOCAL = /\/(blogs?|news|category|tag|author|product|products|shop|cart)(\/|$)/;

/** Pages whose address names the place, shortest first. Articles and shop pages don't count as a place's own page. */
export function pagesNaming(place: string, pages: string[]): string[] {
  const s = slug(place);
  return s.length < 3 ? [] : pages.filter((u) => !isHome(u) && !NOT_LOCAL.test(pathOf(u)) && `-${slug(pathOf(u))}-`.includes(`-${s}-`)).sort((a, b) => pathOf(a).length - pathOf(b).length || a.localeCompare(b));
}

export function branchPages(branches: BranchIn[], pages: string[], site: string | null): BranchPage[] {
  const cities = branches.map((b) => slug(cityOf(b.address)));
  return branches.map((b, i) => {
    const city = cityOf(b.address), area = areaOf(b.address), base = { location: b.location, label: b.label, city };
    const link = b.website && sameHost(b.website, site) && !isHome(b.website) && !(b.status && b.status >= 400) ? b.website.split(/[?#]/)[0] : null;
    if (link) return { ...base, page: link, state: branches.some((o, j) => j !== i && o.website && plainPage(o.website) === plainPage(b.website!)) ? "shared" as const : "linked" as const };
    // Two branches in one city can't both claim the city's page: the neighbourhood must match.
    const alone = cities.filter((x) => x === cities[i]).length === 1, found = (area ? pagesNaming(area, pages)[0] : undefined) ?? (alone ? pagesNaming(city, pages)[0] : undefined);
    return { ...base, page: found ?? null, state: found ? "exists" as const : "missing" as const };
  });
}

const BROAD = new Set(("india usa uk uae canada australia worldwide global export international national nationwide local online all pan-india across-india no-export asia europe " +
  "andhra-pradesh arunachal-pradesh assam bihar chhattisgarh goa gujarat haryana himachal-pradesh jharkhand karnataka kerala madhya-pradesh maharashtra manipur meghalaya mizoram nagaland odisha punjab rajasthan sikkim tamil-nadu telangana tripura uttar-pradesh uttarakhand west-bengal").split(" "));
/** Cities the client says it serves (service areas and "Markets served"), without countries, states and the branches' own cities. */
export function servedCities(texts: string[], branchCities: string[]): string[] {
  const own = new Set(branchCities.map(slug)), out = new Map<string, string>();
  for (const t of texts.flatMap((x) => x.split(/[,;\n/•()]|\band\b|&/i))) {
    const name = t.replace(/\s+/g, " ").replace(/[.:]+$/, "").trim(), s = slug(name);
    if (s.length >= 3 && name.length <= 30 && name.split(" ").length <= 3 && /^[\p{L}\p{M} .'-]+$/u.test(name) && !/^(no|not|only|serves?|we)\b/i.test(name) && !BROAD.has(s) && !own.has(s) && !out.has(s)) out.set(s, name);
  }
  return [...out.values()].slice(0, 40);
}
/** Below this many impressions in 90 days a city page has no visible demand. */
export const MIN_CITY_SEARCHES = 30;
export const cityPages = (cities: { city: string; searches: number }[], pages: string[]): CityPage[] =>
  cities.filter((c) => c.searches >= MIN_CITY_SEARCHES).map((c) => ({ ...c, page: pagesNaming(c.city, pages)[0] ?? null })).sort((a, b) => Number(!!a.page) - Number(!!b.page) || b.searches - a.searches).slice(0, 10);

/** The most wording a new page may share with another before it counts as a copy. */
export const MAX_SHARED = 0.4;
/** Share of the new text's five-word runs also found in the other text, place names and numbers ignored. */
export function sharedWording(text: string, other: string, places: string[]): number {
  const drop = new Set(places.flatMap((p) => slug(p).split("-")));
  const runs = (t: string) => { const w = t.toLowerCase().normalize("NFKC").split(/[^\p{L}\p{M}\p{N}]+/u).filter((x) => x && !/^\d+$/.test(x) && !drop.has(x)); return new Set(w.slice(0, Math.max(0, w.length - 4)).map((_, i) => w.slice(i, i + 5).join(" "))); };
  const a = runs(text), b = runs(other);
  return a.size ? [...a].filter((x) => b.has(x)).length / a.size : 0;
}
