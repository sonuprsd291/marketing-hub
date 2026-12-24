/**
 * New pages wait for Google before any more work is put into them: which pages are new, and when to look again.
 * Pure (no server imports) so scripts/test-seo-worklists.mjs can import it.
 */
import { pageKeyOf, FREEZE_DAYS } from "./seo-safe-rules";

/** Pages listed in the first two days are the site as the Hub found it, not new pages. */
const FIRST_LOOK_DAYS = 2;
const day = (d: Date | string) => new Date(d).toISOString().slice(0, 10);
const plus = (d: string, n: number) => day(new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5));

export type NewPage = { url: string; since: string; /** Look again on this day. */ review: string; /** Google was asked about the page. False = nobody knows yet. */ checked: boolean };
/**
 * Pages that went live in the last four weeks and are not in Google yet. A page Google has indexed, or that already
 * shows in search, is not waiting. A broken or blocked page is a fault, not a wait.
 */
export function newPages(x: {
  /** The site's pages: when the Hub first saw each one, and what Google said. */
  index: { url: string; state: string; firstSeen: Date | string; ok: boolean }[];
  /** Pages put live from the Keyword Review, with the day they went live. */
  made: { url: string; on: Date | string }[];
  /** Pages that already get impressions. */
  shown: string[]; today: string;
}): NewPage[] {
  const shown = new Set(x.shown.map(pageKeyOf)), state = new Map(x.index.map((r) => [pageKeyOf(r.url), r]));
  const first = x.index.reduce((a, r) => (!a || day(r.firstSeen) < a ? day(r.firstSeen) : a), ""), out = new Map<string, NewPage>();
  const add = (url: string, since: string) => {
    const key = pageKeyOf(url), row = state.get(key), review = plus(since, FREEZE_DAYS);
    if (out.has(key) || shown.has(key) || row?.state === "indexed" || row?.ok === false || since > x.today || review <= x.today) return;
    out.set(key, { url, since, review, checked: row?.state === "not_indexed" });
  };
  for (const m of x.made) add(m.url, day(m.on));
  for (const r of x.index) if (first && day(r.firstSeen) > plus(first, FIRST_LOOK_DAYS)) add(r.url, day(r.firstSeen));
  return [...out.values()].sort((a, b) => a.review.localeCompare(b.review) || a.url.localeCompare(b.url));
}
