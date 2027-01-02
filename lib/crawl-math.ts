/*
 * The Hub's own check of a page (index coverage): what the server answers, where redirects lead, and the page facts
 * that decide indexing (title, canonical, robots, word count). Pure: no server imports, so tests can load it.
 */

import { normPage } from "./idea-dedupe";
import { isRateLimited } from "./scan-pace";
import { sentHome } from "./missing-page-rules";
import type { PageCopy, PageChange } from "./page-change-rules";

export type CrawlHop = { url: string; status: number };
export type CrawlFacts = {
  status: number; // final answer code (0 = no answer)
  finalUrl: string; // where the redirects end
  hops: CrawlHop[]; // each redirect on the way, in order
  type: string; // content type of the final answer
  title: string; description: string; h1: string; h1Count: number;
  canonical: string; // as declared on the page, made absolute
  robots: string; // meta robots plus X-Robots-Tag
  noindex: boolean;
  words: number; ms: number; bytes: number;
  /** Fingerprint of the counted text: the same on many pages = a template was counted, not the page. */
  textHash?: string;
  /** Fingerprints of the text, to see whether the page was rewritten (page-change-rules). */
  sketch?: string[];
  /** The page as the Hub last saved it, and what is different now. */
  saved?: PageCopy; changed?: PageChange;
  error: string;
};

export type CrawlVerdict = "ok" | "redirect" | "redirect_home" | "redirect_broken" | "broken" | "server_error" | "unreachable" | "noindex" | "canonical_elsewhere";

export const CRAWL: Record<CrawlVerdict, { label: string; tone: "green" | "amber" | "red" | "gray"; advice: string }> = {
  ok: { label: "Opens normally", tone: "green", advice: "" },
  redirect: { label: "Redirects", tone: "amber", advice: "Google indexes where the redirect ends, not this address. List the final address in the sitemap and point internal links straight at it." },
  redirect_home: { label: "Sent to the homepage", tone: "red", advice: "The page probably no longer exists: visitors land on the homepage instead. Google treats that as a missing page. Redirect it to the closest matching page, or let it answer 404 and take it out of the sitemap." },
  redirect_broken: { label: "Redirects to a broken page", tone: "red", advice: "The redirect ends on an error page. Point it at a live page, or remove this address from the sitemap." },
  broken: { label: "Broken (not found)", tone: "red", advice: "Google drops pages that answer 404/410. If you removed the page on purpose, take it out of the sitemap or redirect it to the closest live page. If not, restore it." },
  server_error: { label: "Server error", tone: "red", advice: "The server failed (5xx). Repeated errors make Google crawl less and drop pages. Ask the developer or host to check the logs." },
  unreachable: { label: "Didn't answer", tone: "amber", advice: "The page didn't answer in time or the connection failed. Check again later; if it keeps happening, the site may block crawlers or be overloaded." },
  noindex: { label: "Marked noindex", tone: "red", advice: "The page tells search engines not to index it. Remove the noindex tag if the page should appear in search; otherwise remove it from the sitemap." },
  canonical_elsewhere: { label: "Canonical points elsewhere", tone: "amber", advice: "The page names another address as the main version, so Google usually indexes that one instead. Fine for duplicates; for unique pages, point the canonical at the page itself." },
};

/** Address without fragment, with a lower-case host: two spellings of one URL compare equal. */
export function urlKey(raw: string): string {
  try { const u = new URL(raw); u.hash = ""; u.hostname = u.hostname.toLowerCase(); return u.toString(); } catch { return raw.trim(); }
}

/** One verdict per checked page, most serious first. */
export function crawlVerdict(url: string, c: CrawlFacts | null | undefined): CrawlVerdict | null {
  if (!c) return null;
  // "Too many requests": the site refused the Hub's speed, which says nothing about the page.
  if (isRateLimited(c.status)) return "unreachable";
  if (c.hops.length) return c.error || !c.status || c.status >= 400 ? "redirect_broken" : sentHome(url, c.finalUrl) ? "redirect_home" : "redirect";
  if (!c.status || c.error) return "unreachable";
  if (c.status >= 500) return "server_error";
  if (c.status >= 400) return "broken";
  if (c.noindex) return "noindex";
  if (c.canonical && urlKey(c.canonical) !== urlKey(c.finalUrl || url)) return "canonical_elsewhere";
  return "ok";
}

/** The page is no longer there: it answers 404/410, or its address now leads to another page. A new spelling of the same address (www, https, a slash) is still the page. */
export function movedOrGone(url: string, c: CrawlFacts | null | undefined): "forwards" | "gone" | null {
  if (!c) return null;
  if (c.status === 404 || c.status === 410) return "gone";
  return c.hops.length && c.finalUrl && normPage(c.finalUrl) !== normPage(url) ? "forwards" : null;
}

/** Filters on the index coverage page that come from the Hub's own check. */
export const CRAWL_FILTERS: Record<string, CrawlVerdict[]> = {
  redirect: ["redirect", "redirect_home", "redirect_broken"],
  broken: ["broken", "server_error", "redirect_broken"],
  home: ["redirect_home"],
  noindex: ["noindex"],
  canonical: ["canonical_elsewhere"],
};

/** Days before a page is fetched again. Problem pages are rechecked sooner. */
export const CRAWL_RECHECK_DAYS = { ok: 7, daily: 1, problem: 2 };
/** Sites up to this size are read whole every day; on larger ones only the pages that matter are. */
export const DAILY_SITE = 500;

/** Pages to fetch now: never-fetched first, then the oldest checks that are due. */
export function crawlDue<T extends { url: string; crawl: CrawlFacts | null; crawledAt: Date | null }>(rows: T[], now: Date, limit: number, daily: (url: string) => boolean = () => false): T[] {
  const due = rows.filter((r) => {
    if (!r.crawledAt) return true;
    const v = crawlVerdict(r.url, r.crawl), days = v === "ok" || v === null ? (daily(r.url) ? CRAWL_RECHECK_DAYS.daily : CRAWL_RECHECK_DAYS.ok) : CRAWL_RECHECK_DAYS.problem;
    return now.getTime() - r.crawledAt.getTime() >= days * 864e5;
  });
  return due.sort((a, b) => (a.crawledAt?.getTime() ?? 0) - (b.crawledAt?.getTime() ?? 0)).slice(0, Math.max(0, limit));
}

export type SearchNumbers = { clicks: number; impressions: number };

/**
 * Sitemap against what Google shows in search: pages in both, sitemap pages with no search impressions
 * and pages Google shows that the sitemap doesn't list.
 */
export function searchOverlap(sitemapUrls: string[], search: Map<string, SearchNumbers>) {
  const inSitemap = new Set(sitemapUrls.map(urlKey));
  let both = 0, sitemapOnly = 0, searchOnly = 0, searchOnlyImpressions = 0;
  for (const u of inSitemap) { if (search.get(u)?.impressions) both++; else sitemapOnly++; }
  for (const [u, n] of search) if (n.impressions > 0 && !inSitemap.has(u)) { searchOnly++; searchOnlyImpressions += n.impressions; }
  return { both, sitemapOnly, searchOnly, searchOnlyImpressions };
}

/** Short "→ /new-page (301)" text for a redirect, or "" when the page doesn't redirect. */
export function redirectNote(c: CrawlFacts | null | undefined, path: (u: string) => string = (u) => u): string {
  if (!c?.hops.length) return "";
  const codes = c.hops.map((h) => h.status).join(" → ");
  return `→ ${path(c.finalUrl)} (${codes}${c.hops.length > 1 ? `, ${c.hops.length} hops` : ""}${c.status >= 400 ? `, ends ${c.status}` : ""})`;
}

export type RedirectTarget = { to: string; broken: boolean };
/** Pages the Hub's own check saw redirect, keyed by urlKey: where they end up and whether that end is broken. */
export function redirectTargets(rows: { url: string; crawl: CrawlFacts | null | undefined }[]): Map<string, RedirectTarget> {
  const out = new Map<string, RedirectTarget>();
  for (const r of rows) {
    const v = crawlVerdict(r.url, r.crawl);
    if (v === "redirect" || v === "redirect_home" || v === "redirect_broken") out.set(urlKey(r.url), { to: r.crawl!.finalUrl || r.crawl!.hops.at(-1)?.url || "", broken: v === "redirect_broken" });
  }
  return out;
}
/** Where this address redirects to (by the last page check), or null when it doesn't or wasn't checked. */
export const redirectOf = (map: Map<string, RedirectTarget>, url: string) => map.get(urlKey(url)) ?? null;
