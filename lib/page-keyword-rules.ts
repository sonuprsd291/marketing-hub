/**
 * The one answer to "what is this page's main keyword?", for every screen. The Keyword Review decides it: a keyword on an approved page is
 * the main keyword; until then it is only suggested. A keyword marked as priority in Rankings is a suggestion for its page when the review has none.
 * Pure (no server imports) so scripts/test-page-keywords.mjs can import it.
 */
import { pageKey } from "./ctr-helpers";

export type PageKeyword = { keyword: string; approved: boolean };
export type PageKeywordRow = { url: string; keyword: string; /** Left out = approved. */ approved?: boolean };
export const MAIN_KEYWORD = "Main keyword", SUGGESTED_KEYWORD = "Suggested main keyword";
export const mainKeywordLabel = (k: { approved: boolean }) => (k.approved ? MAIN_KEYWORD : SUGGESTED_KEYWORD);
const flat = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

export function pageKeywordLookup(rows: PageKeywordRow[], tracked: { keyword: string; main: boolean; page?: string | null }[] = []): (url: string | null | undefined) => PageKeyword | null {
  const by = new Map<string, PageKeyword>(), taken = new Set(rows.map((r) => flat(r.keyword)));
  for (const r of rows) { const k = pageKey(r.url), v = { keyword: r.keyword, approved: r.approved !== false }; if (!by.has(k) || (v.approved && !by.get(k)!.approved)) by.set(k, v); }
  // A keyword the review gave to one page is never suggested for another.
  for (const t of tracked) if (t.main && t.page && !taken.has(flat(t.keyword)) && !by.has(pageKey(t.page))) by.set(pageKey(t.page), { keyword: t.keyword, approved: false });
  return (url) => (url ? by.get(pageKey(url)) ?? null : null);
}

export type TargetChoice = { query: string; impressions: number; clicks: number; position: number; elsewhere: { page: string; position: number } | null; /** The page's own main keyword from the Keyword Review. */ own?: "main" | "suggested"; /** Why this one can't be used for the page. */ blocked?: string };
/**
 * The target keywords to offer for a page's title, and which one to start with: the page's own main keyword first, also when Google
 * doesn't show the page for it yet. A search that belongs to another page or breaks a client rule is listed last and never preselected.
 */
export function targetChoices(options: TargetChoice[], own: PageKeyword | null, blocked: (query: string) => string | null = () => null, branded: (query: string) => boolean = () => false): { options: TargetChoice[]; start: number } {
  const mine = own && !blocked(own.keyword) ? own : null, isMine = (q: string) => !!mine && flat(q) === flat(mine.keyword);
  const list = options.map((o) => ({ ...o, ...(isMine(o.query) ? { own: mine!.approved ? "main" as const : "suggested" as const, elsewhere: mine!.approved ? null : o.elsewhere } : {}), ...(blocked(o.query) ? { blocked: blocked(o.query)! } : {}) }));
  if (mine && !list.some((o) => o.own)) list.unshift({ query: mine.keyword, impressions: 0, clicks: 0, position: 0, elsewhere: null, own: mine.approved ? "main" : "suggested" });
  const out = [...list.filter((o) => o.own), ...list.filter((o) => !o.own && !o.blocked), ...list.filter((o) => !o.own && o.blocked)];
  const start = out[0]?.own ? 0 : out.findIndex((o) => !o.elsewhere && !o.blocked && !branded(o.query));
  return { options: out, start };
}
