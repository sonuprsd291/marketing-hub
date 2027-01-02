/**
 * Enquiries per page for the monthly client report, so pages are judged by leads and not only by clicks.
 * An enquiry belongs to the page the person landed on first. Counts only: no names, phones or emails.
 * Pure (no server imports) so scripts/test-page-leads.mjs can import it.
 */
import { prettyDate, type Range } from "./dates";
import { num } from "./format";
import { unreadDays, type ReadDays } from "./read-days-rules";
import type { Known } from "./report-data-rules";
import { isArticle, isUtilityPage } from "./seo-safe-rules";

/** One count of enquiries for a landing page. `search` = the person came from unpaid Google (or Bing) results. */
export type PageCount = { page: string | null; search: boolean; n: number; won?: number };
export type PageClicks = { page: string; clicks: number };
/** crm = enquiries in the client's Business Suite; ga4 = key events in Google Analytics (used when the CRM has no pages). */
export type LeadSource = "crm" | "ga4";
export type PageLeadRow = { page: string; clicks: number | null; leads: number; prevLeads: number; search: number; won: number; worked: boolean };
export type PageLeads = {
  source: LeadSource; rows: PageLeadRow[];
  /** Pages with enquiries this period that didn't fit the list. */
  more: number;
  total: number; prevTotal: number; search: number;
  /** Enquiries with no landing page: calls, WhatsApp chats, IndiaMART, added by hand. */
  noPage: number;
  /** Pages people reach from Google that brought no enquiry in this period or the one before. */
  quiet: { page: string; clicks: number }[];
  /** The periods there is data for. Google Analytics: only for a report without a website section, which would tell. The CRM: only when a period was not read at all. */
  known?: Known;
  /** Which enquiries can be missing, when the CRM was not read to the end of the period ("Enquiries after 20 Dec 2026 can be missing") or not at all. Nothing is compared then. */
  missing?: string;
};

export const MAX_ROWS = 10, MAX_WORKED = 4, MAX_QUIET = 5;
/** Google clicks over both periods before "no enquiries" says something about the page and not about luck. */
export const QUIET_CLICKS = 100;
/** With fewer enquiries than this on pages, or most of them without a page, the tracking is too thin to call a page quiet. */
export const MIN_TRACKED = 5, MIN_SHARE = 0.5;

const bare = (h: string) => h.toLowerCase().replace(/^www\./, "");
/**
 * One spelling per page: the path without query, hash, index file or trailing slash. Another host (a subdomain or landing
 * page tool) keeps its name. Null for "(not set)" and for anything holding an email address.
 */
export function landingPage(raw: string | null | undefined, website?: string | null): string | null {
  const s = (raw ?? "").trim();
  if (!s || s.startsWith("(")) return null;
  let host = "", path = s;
  try {
    if (/^https?:\/\//i.test(s)) { const u = new URL(s); host = bare(u.hostname); path = u.pathname; }
    else if (!s.startsWith("/")) return null;
  } catch { return null; }
  path = path.split(/[?#]/)[0];
  try { path = decodeURIComponent(path); } catch { /* keep it as written */ }
  if (path.includes("@")) return null;
  path = path.toLowerCase().replace(/\/{2,}/g, "/").replace(/\/index\.(html?|php)$/, "/").replace(/\/+$/, "") || "/";
  let site = "";
  try { site = website ? bare(new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`).hostname) : ""; } catch { /* no usable website */ }
  return host && site && host !== site ? `${host}${path === "/" ? "" : path}` : path;
}

/** Analytics key events that are not someone getting in touch: shopping steps and plain browsing. */
const NOT_ENQUIRY = /^(purchase|refund|add_to_cart|remove_from_cart|view_cart|begin_checkout|add_payment_info|add_shipping_info|add_to_wishlist|view_item|view_item_list|select_item|select_content|view_promotion|select_promotion|page_view|session_start|first_visit|first_open|user_engagement|scroll|click|file_download|video_(start|progress|complete)|view_search_results|search|form_start|login|share)$/i;
export const isEnquiryEvent = (name: string) => !NOT_ENQUIRY.test(name.trim());

type Tally = { leads: number; search: number; won: number };
function tally(rows: PageCount[], website?: string | null) {
  const pages = new Map<string, Tally>();
  let total = 0, search = 0, noPage = 0;
  for (const r of rows) {
    total += r.n; if (r.search) search += r.n;
    const page = landingPage(r.page, website);
    if (!page) { noPage += r.n; continue; }
    const t = pages.get(page) ?? { leads: 0, search: 0, won: 0 };
    t.leads += r.n; t.won += r.won ?? 0; if (r.search) t.search += r.n;
    pages.set(page, t);
  }
  return { pages, total, search, noPage };
}
function clicksOf(rows: PageClicks[], website?: string | null) {
  const m = new Map<string, number>();
  for (const r of rows) { const p = landingPage(r.page, website); if (p) m.set(p, (m.get(p) ?? 0) + r.clicks); }
  return m;
}

/** True when at least one enquiry says which page the person landed on. */
export const hasPages = (rows: PageCount[]) => rows.some((r) => r.n > 0 && landingPage(r.page));

/**
 * The report section, or null when no enquiry can be tied to a page. `worked` = pages changed for SEO: they are listed even
 * without enquiries, so the work is judged by leads. `clicks` is null when Search Console could not be read or has nothing for the period.
 */
export function pageLeads(o: { source: LeadSource; website?: string | null; cur: PageCount[]; prev: PageCount[]; clicks: { cur: PageClicks[]; prev: PageClicks[] } | null; worked?: string[] }): PageLeads | null {
  const cur = tally(o.cur, o.website), prev = tally(o.prev, o.website);
  if (!cur.pages.size && !prev.pages.size) return null;
  const now = o.clicks?.cur.length ? clicksOf(o.clicks.cur, o.website) : null, before = o.clicks && clicksOf(o.clicks.prev, o.website);
  const worked = new Set((o.worked ?? []).map((u) => landingPage(u, o.website)).filter((p): p is string => !!p));
  const row = (page: string): PageLeadRow => {
    const t = cur.pages.get(page);
    return { page, clicks: now ? now.get(page) ?? 0 : null, leads: t?.leads ?? 0, prevLeads: prev.pages.get(page)?.leads ?? 0, search: t?.search ?? 0, won: t?.won ?? 0, worked: worked.has(page) };
  };
  const order = (a: PageLeadRow, b: PageLeadRow) => b.leads - a.leads || b.prevLeads - a.prevLeads || (b.clicks ?? 0) - (a.clicks ?? 0) || a.page.localeCompare(b.page);
  const all = [...new Set([...cur.pages.keys(), ...prev.pages.keys()])].map(row).sort(order);
  const top = all.slice(0, MAX_ROWS), shown = new Set(top.map((r) => r.page));
  const extra = [...worked].filter((p) => !shown.has(p)).map(row).sort(order).slice(0, MAX_WORKED);
  const listed = new Set([...shown, ...extra.map((r) => r.page)]);

  // A page is only called quiet when most enquiries do carry a page: otherwise its enquiries may be the ones without.
  const tracked = [cur, prev].reduce((n, t) => n + t.total - t.noPage, 0), everything = cur.total + prev.total;
  const fair = !!now && !!before && tracked >= MIN_TRACKED && tracked / everything >= MIN_SHARE;
  const quiet = !fair ? [] : [...new Set([...now.keys(), ...before.keys()])]
    .filter((p) => !cur.pages.has(p) && !prev.pages.has(p))
    .map((page) => ({ page, clicks: now.get(page) ?? 0, both: (now.get(page) ?? 0) + (before.get(page) ?? 0) }))
    .filter((p) => { const url = p.page.startsWith("/") ? `https://site.example${p.page}` : `https://${p.page}`; return p.clicks > 0 && p.both >= QUIET_CLICKS && !isUtilityPage(url) && !isArticle(url); })
    .sort((a, b) => b.both - a.both).slice(0, MAX_QUIET).map(({ page, clicks }) => ({ page, clicks }));

  return { source: o.source, rows: [...top, ...extra], more: all.filter((r) => r.leads > 0 && !listed.has(r.page)).length, total: cur.total, prevTotal: prev.total, search: cur.search, noPage: cur.noPage, quiet };
}

/**
 * Enquiries from the CRM for days nobody read are unknown, not none. `read`: the days each linked lead source was read for, null = never; `suite`: the one that knows the pages.
 * A page is not called quiet then either: its enquiries may be among the missing ones.
 */
export function withReadDays(d: PageLeads, r: { cur: Range; prev: Range }, read: (ReadDays | null)[], suite: ReadDays | undefined): PageLeads {
  const seen = (range: Range, n: number) => n > 0 || (!!suite && !unreadDays(range, suite).none), known = { now: seen(r.cur, d.total), before: seen(r.prev, d.prevTotal) };
  const to = read.flatMap((x) => x?.to ?? []).sort()[0], late = !!to && unreadDays(r.cur, { from: null, to }).late;
  const missing = read.some((x) => !x || unreadDays(r.cur, x).gap) ? "Some enquiries can be missing" : late ? `Enquiries after ${prettyDate(to)} can be missing` : null;
  return { ...d, ...(known.now && known.before ? {} : { known }), ...(missing ? { missing, quiet: [] } : {}) };
}

/** What is being counted, in words a client understands. */
export const leadWord = (s: LeadSource) => (s === "crm" ? "Enquiries" : "Goal completions");
export const leadNote = (s: LeadSource) => s === "crm"
  ? "Each enquiry is counted for the page the person landed on first."
  : "Calls, forms and similar actions counted by Google Analytics, for the page the person landed on first. One person can be counted more than once.";

export const noPageNote = (d: PageLeads) => !d.noPage ? null : d.source === "crm"
  ? `${num(d.noPage)} of ${num(d.total)} came without a page, such as calls, WhatsApp chats or ones added by hand.`
  : `${num(d.noPage)} of ${num(d.total)} had no page recorded.`;

/** The same facts for the written summary. Without data for the period before (`compared` false), or with enquiries missing, they stand on their own. */
export function pageLeadsLine(d: PageLeads, compared = true): string {
  const compare = compared && !d.missing;
  const what = leadWord(d.source), best = d.rows.filter((r) => r.leads > 0).slice(0, 5), zero = d.rows.filter((r) => r.worked && !r.leads);
  const notes = (...list: (string | false)[]) => { const said = list.filter(Boolean); return said.length ? ` (${said.join(", ")})` : ""; };
  return [
    `${what} by landing page: ${best.length ? best.map((r) => `${r.page} ${r.leads}${notes(compare && `previous ${r.prevLeads}`, r.worked && "a page we worked on")}`).join("; ") : "none could be tied to a page this period"}. Total ${d.total}${notes(compare && `previous ${d.prevTotal}`)}, ${d.search} of them from search.`,
    noPageNote(d) ?? "",
    zero.length ? `Pages we worked on with none yet: ${zero.map((r) => r.page).join(", ")}.` : "",
    d.quiet.length ? `Visited from Google but none in two periods: ${d.quiet.map((q) => `${q.page} (${q.clicks} clicks)`).join(", ")}.` : "",
    d.missing ? `${d.missing}: unknown, not 0.` : "",
  ].filter(Boolean).join(" ");
}
