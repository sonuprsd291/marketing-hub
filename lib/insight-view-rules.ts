/**
 * Keyword insights on screen: the page behind each search that moved, what to look at first, and the line on each closed box.
 * Pure: no server imports, so scripts/test-insight-view.mjs can load it.
 */
import { clientAreas, readAreas } from "./area-rules";
import { countriesIn } from "./countries";
import { count, num, pct, plural } from "./format";
import { SEO_PAGE } from "./seo-pages";
import { inIndia } from "./seo-sop-keywords";
import type { Band, Breakdown, Cannibal, Mover, PageQueryRow, Split } from "./seo-insights-math";

type Shown = Map<string, PageQueryRow>;
/** The page Google showed most for each search. */
export function mainPages(rows: PageQueryRow[]): Shown {
  const out: Shown = new Map();
  for (const r of rows) { const x = out.get(r.query); if (!x || r.impressions > x.impressions || (r.impressions === x.impressions && r.clicks > x.clicks)) out.set(r.query, r); }
  return out;
}

/** Why a search is not this client's, in a few words. Null when nothing speaks against it. */
export const ruleText = (hit: { kind: string } | null | undefined) => (hit ? (hit.kind === "excluded" ? `Excluded in ${SEO_PAGE.review}` : "Ruled out by the client profile") : null);

/** A search that moved, with the page to open for it. */
export type MovedSearch = Mover & { page: string | null; /** The page Google showed before, when it now shows another one. */ was: string | null; /** Why it is no loss for this client. */ rule: string | null };
/** A page seen a few times for a search says nothing about a switch. */
const SWITCH = 20;
/** The same list with its pages. Searches the client excluded go last: nobody has to do something about those. */
export function withPages(list: Mover[], now: Shown, before: Shown, rule: (query: string) => string | null): MovedSearch[] {
  const all = list.map((m) => {
    const a = now.get(m.query), b = before.get(m.query), other = a && b && a.page !== b.page && a.impressions >= SWITCH && b.impressions >= SWITCH;
    return { ...m, page: a?.page ?? b?.page ?? null, was: other ? b.page : null, rule: rule(m.query) };
  });
  return [...all.filter((m) => !m.rule), ...all.filter((m) => m.rule)];
}

const shortPath = (u: string) => { try { const x = new URL(u); return decodeURIComponent(x.pathname + x.search) || "/"; } catch { return u; } };
/** “4.2 to 9.1”, or the one position that is known. */
export const moveText = (m: Pick<Mover, "position" | "prevPosition">) => m.position !== null && m.prevPosition !== null ? `${m.prevPosition} to ${m.position}` : m.position !== null ? `now at ${m.position}` : m.prevPosition !== null ? `was at ${m.prevPosition}` : "";
/** The line on a closed list: how many, and the one on top. */
export const movedHint = (rows: MovedSearch[], all: number) => `${num(all)} ${plural(all, "search", "searches")}${rows[0] ? ` · first: “${rows[0].query}”, ${moveText(rows[0])}` : ""}`;

/** A list shows every move of a place or more. To send someone to a page for it, it has to be a clear one. */
export const CLEAR_MOVE = { impressions: 30, places: 3, from: 20 } as const;
export type FirstLook = { kind: "dropped" | "lost" | "competing"; query: string; page: string; title: string; text: string };
const clicksLost = (m: Mover) => m.prevClicks - m.clicks;
const lostText = (m: Mover) => (clicksLost(m) > 0 ? ` It brought ${count(m.clicks, "click")}, before ${num(m.prevClicks)}.` : "");
/** What to open first: the clear drop that cost most clicks, then pages that get in each other's way. Null when neither is there. */
export function firstLook(o: { declined: MovedSearch[]; lost: MovedSearch[]; competing: Cannibal[]; rule: (query: string) => string | null }): FirstLook | null {
  const clear = (m: MovedSearch) => !m.rule && !!m.page;
  const fell = o.declined.filter((m) => clear(m) && Math.min(m.impressions, m.prevImpressions) >= CLEAR_MOVE.impressions && (m.prevPosition ?? 99) <= CLEAR_MOVE.from && ((m.change ?? 0) <= -CLEAR_MOVE.places || ((m.prevPosition ?? 99) <= 10 && (m.position ?? 0) > 10)));
  const gone = o.lost.filter((m) => clear(m) && m.prevImpressions >= CLEAR_MOVE.impressions && (m.prevPosition ?? 99) <= 10);
  const worst = [...fell, ...gone].sort((a, b) => clicksLost(b) - clicksLost(a) || b.prevImpressions - a.prevImpressions)[0];
  if (worst) {
    const at = shortPath(worst.page!);
    if (worst.position === null) return { kind: "lost", query: worst.query, page: worst.page!, title: `Google hardly shows you for “${worst.query}” any more`, text: `It was at ${worst.prevPosition}.${lostText(worst)} See whether ${at} is still there and still about this.` };
    return { kind: "dropped", query: worst.query, page: worst.page!, title: `“${worst.query}” fell from ${worst.prevPosition} to ${worst.position}`, text: `${lostText(worst).trim()} ${worst.was ? `Google now shows ${at} for it instead of ${shortPath(worst.was)}.` : `Google shows ${at} for it: see what it is missing.`}`.trim() };
  }
  const c = o.competing.find((x) => !o.rule(x.query));
  return c ? { kind: "competing", query: c.query, page: c.pages[0].page, title: `Your pages get in each other's way for “${c.query}”`, text: `${c.harm.join(" ")} ${c.reason}`.trim() } : null;
}

/** Why people search, in one line. Shares only when there are clicks to share out. */
export function wantedHint(rows: Split[]): string {
  const total = rows.reduce((n, r) => n + r.clicks, 0), brand = rows.find((r) => r.key === "brand"), share = (n: number) => pct((n / total) * 100, 0);
  const top = rows.filter((r) => r.key !== "brand" && r.key !== "other").sort((a, b) => b.clicks - a.clicks || b.keywords - a.keywords)[0];
  if (!total) return top?.keywords ? `Most of them: ${top.label.toLowerCase()}` : brand?.keywords ? "The brand name" : "";
  return [top?.clicks && `${top.label}: ${share(top.clicks)} of clicks`, brand && `typed the brand name: ${share(brand.clicks)}`].filter(Boolean).join(" · ");
}
/** Where the searches stand, in one line: the ones one step from page one are the nearest wins. */
export const standHint = (bands: Band[]) => { const n = (...keys: string[]) => bands.filter((b) => keys.includes(b.key)).reduce((a, b) => a + b.keywords, 0); return `${num(n("1-3", "4-10"))} on page one · ${num(n("11-20"))} just below it`; };
/**
 * The countries this client sells in, from its areas served. None when one of its areas can't be put in a country, or says “worldwide”:
 * then nothing is said about any country.
 */
export function ownCountries(markets: string | null | undefined, services: { areas: string[] }[] = []): string[] {
  const { areas } = clientAreas(markets, services);
  if (!areas.length || readAreas(markets).left.length) return [];
  const at = areas.map((a) => countriesIn(a)[0] ?? (inIndia(a) ? "ind" : ""));
  return at.every(Boolean) ? [...new Set(at)] : [];
}
/** Where the clicks come from. `own`: the countries the client's profile says it sells to, none when it names none. */
export function placesHint(countries: Breakdown[], devices: Breakdown[], own: string[], name: (code: string) => string): string {
  const clicked = countries.some((c) => c.clicks > 0), share = (rows: Breakdown[]) => pct(rows.reduce((n, r) => n + r.share, 0) * 100, 0), phone = devices.filter((d) => d.key.toUpperCase() === "MOBILE");
  if (!clicked) return "No clicks in this period";
  const from = own.length ? `${share(countries.filter((c) => own.includes(c.key.toLowerCase())))} of clicks from ${own.length > 2 ? "the countries the client sells to" : own.map(name).join(" and ")}` : `${name(countries[0].key)}: ${share(countries.slice(0, 1))} of clicks`;
  return [from, phone.length && `on a phone: ${share(phone)}`].filter(Boolean).join(" · ");
}
/** A country that brings clicks but no customers: the profile names where the client sells, and this isn't there. */
export const notServed = (r: Breakdown, own: string[]) => own.length > 0 && r.clicks > 0 && r.key.toLowerCase() !== "zzz" && !own.includes(r.key.toLowerCase());
/** The pages and their searches, in one line. */
export const pagesHint = (rows: { page: string; clicks: number; topKeyword: string | null }[], all: number) => `${num(all)} ${plural(all, "page")}${rows[0]?.clicks ? ` · most clicks: ${shortPath(rows[0].page)}${rows[0].topKeyword ? `, found with “${rows[0].topKeyword}”` : ""}` : ""}`;
