/** Index coverage rules: turns Google URL Inspection results into Indexed / Not indexed with a plain-English reason. Pure (no server imports). */

const DAY = 864e5;
export type IndexState = "indexed" | "not_indexed" | "unchecked" | "error";
export type Inspection = { verdict: string; coverage: string; robots: string; indexing: string; fetch: string; googleCanonical: string; userCanonical: string };

/** Reason groups, in the order they are shown (worst first). */
export const REASONS = {
  noindex: { label: "Blocked by noindex", advice: "The page tells Google not to index it (meta robots or X-Robots-Tag). Remove noindex if the page should rank, or drop it from the sitemap." },
  robots: { label: "Blocked by robots.txt", advice: "robots.txt stops Google crawling it. Allow the path in robots.txt, or remove the page from the sitemap." },
  not_found: { label: "Page not found (404 / soft 404)", advice: "The page is gone or looks empty. If it was removed on purpose, take it out of the sitemap or redirect it to the closest page. If not, restore it." },
  server_error: { label: "Server error (5xx)", advice: "Google got a server error. Check hosting, caching and firewall rules, then request indexing again." },
  access: { label: "Access blocked (401 / 403)", advice: "Google was refused access. Check login walls, security plugins and firewall/CDN bot rules." },
  redirect: { label: "Redirects", advice: "The sitemap lists an address that redirects. Put the final address in the sitemap instead." },
  duplicate: { label: "Duplicate / other canonical", advice: "Google treats this as a copy of another page. Make the content unique, or point the canonical at the main page and remove this one from the sitemap." },
  crawled: { label: "Crawled, not indexed", advice: "Google read the page but chose not to index it. Google gives no reason. Where the Hub's own check found a fault on the page, it is shown beside it as a guess." },
  discovered: { label: "Found, not crawled yet", advice: "Google knows the address but has not crawled it. Add internal links and keep the sitemap fresh; large sites can wait weeks." },
  unknown: { label: "Unknown to Google", advice: "Google has never seen this address. Make sure the sitemap is submitted in Search Console and link to the page from other pages." },
  bing_unknown: { label: "Unknown to Bing", advice: "Bing has no record of this address. Submit the sitemap in Bing Webmaster and send the URL to Bing (SEO › To do › Site problems → Resubmit to Bing)." },
  other: { label: "Other", advice: "See the Google status for details, then use URL Inspection in Search Console." },
  indexed: { label: "Indexed", advice: "In the search engine's index and can appear in search results." },
  indexed_warning: { label: "Indexed, with a warning", advice: "Indexed, but robots.txt blocks crawling or Google picked a different canonical. Check it." },
} as const;
export type Reason = keyof typeof REASONS;

/**
 * Bing's API tells when Bing found and last opened an address and the answer it got. It never says whether the page is in
 * Bing's index, so "indexed" is a word for Google only: for Bing the same stored state reads "Opened by Bing".
 */
const BING_REASONS: Partial<Record<Reason, { label: string; advice: string }>> = {
  indexed: { label: "Opened by Bing, no error", advice: "Bing opened the page and got a normal answer. Bing doesn't tell the Hub whether the page is in its index." },
  discovered: { label: "Found, not opened yet", advice: "Bing knows the address but has not opened it. Add internal links and submit the sitemap in Bing Webmaster." },
  server_error: { label: "Server error (5xx)", advice: "Bing got a server error. Check hosting, caching and firewall rules, then send the address to Bing again." },
  access: { label: "Access blocked (401 / 403)", advice: "Bing was refused access. Check login walls, security plugins or apps and firewall/CDN bot rules." },
  other: { label: "Other error", advice: "Bing got an error when it opened the page. Open Bing Webmaster → URL Inspection for details." },
};
export type IndexEngine = "google" | "bing";
export const reasonInfo = (engine: IndexEngine, r: Reason): { label: string; advice: string } => (engine === "bing" ? BING_REASONS[r] : undefined) ?? REASONS[r] ?? { label: r, advice: "" };
export const STATE_WORD: Record<IndexEngine, Record<IndexState, string>> = {
  google: { indexed: "Indexed", not_indexed: "Not indexed", unchecked: "Not checked yet", error: "Couldn't check" },
  bing: { indexed: "Opened by Bing", not_indexed: "Not opened", unchecked: "Not checked yet", error: "Couldn't check" },
};
export const stateWord = (engine: IndexEngine, s: string) => STATE_WORD[engine][s as IndexState] ?? s;

/** Files a search engine can list but nobody edits as a page: pictures, documents, feeds, scripts. They have no place in page results. */
const FILE_RE = /\.(jpe?g|png|gif|webp|avif|svg|ico|bmp|tiff?|pdf|docx?|xlsx?|pptx?|csv|txt|xml|xsl|rss|atom|json|js|mjs|css|map|zip|rar|7z|gz|mp[34]|m4[av]|mov|avi|webm|wav|ogg|woff2?|ttf|otf|eot|apk|exe|dmg)$/i;
export function isPageUrl(url: string): boolean {
  try { const u = new URL(url); return !FILE_RE.test(u.pathname) && !/\/feed\/?$/i.test(u.pathname) && !/[?&]feed=/i.test(u.search); } catch { return false; }
}

/** After this many days a stored answer may no longer be true. */
export const OLD_FACT_DAYS = 30;
/** "checked 3 Dec 2026", and whether that is long enough ago to doubt it. */
export function factAge(at: Date | string | null | undefined, now: Date, oldDays = OLD_FACT_DAYS): { days: number; old: boolean; text: string } | null {
  if (!at) return null;
  const d = new Date(at), days = Math.max(0, Math.floor((now.getTime() - d.getTime()) / DAY));
  if (isNaN(d.getTime())) return null;
  return { days, old: days > oldDays, text: d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) };
}

/** Indexed or not, and why. Google's verdict PASS means indexed; FAIL / NEUTRAL means not indexed. */
export function classify(r: Inspection): { state: IndexState; reason: Reason } {
  const cov = r.coverage.toLowerCase();
  const indexed = r.verdict === "PASS" || (/indexed/.test(cov) && !/not indexed/.test(cov));
  if (indexed) {
    const warn = /blocked by robots/.test(cov) || (r.googleCanonical && r.userCanonical && r.googleCanonical !== r.userCanonical);
    return { state: "indexed", reason: warn ? "indexed_warning" : "indexed" };
  }
  const fetch = r.fetch.toUpperCase(), idx = r.indexing.toUpperCase(), robots = r.robots.toUpperCase();
  let reason: Reason = "other";
  if (/noindex/.test(cov) || idx.startsWith("BLOCKED_BY_META_TAG") || idx.startsWith("BLOCKED_BY_HTTP_HEADER")) reason = "noindex";
  else if (/robots\.txt/.test(cov) || robots === "DISALLOWED" || fetch === "BLOCKED_ROBOTS_TXT") reason = "robots";
  else if (/404|not found/.test(cov) || fetch === "NOT_FOUND" || fetch === "SOFT_404") reason = "not_found";
  else if (/5xx|server error/.test(cov) || fetch === "SERVER_ERROR") reason = "server_error";
  else if (/401|403|unauthori[sz]ed|forbidden/.test(cov) || fetch === "ACCESS_DENIED" || fetch === "ACCESS_FORBIDDEN") reason = "access";
  else if (/redirect/.test(cov) || fetch === "REDIRECT_ERROR") reason = "redirect";
  else if (/duplicate|canonical|alternate/.test(cov)) reason = "duplicate";
  else if (/crawled/.test(cov)) reason = "crawled";
  else if (/discovered/.test(cov)) reason = "discovered";
  else if (/unknown/.test(cov)) reason = "unknown";
  return { state: "not_indexed", reason };
}

type Due = { url: string; state: string; checkedAt: Date | null };
/** How long a result stays fresh: not-indexed pages are rechecked sooner than indexed ones. */
export const RECHECK_DAYS: Record<string, number> = { unchecked: 0, error: 1, not_indexed: 3, indexed: 14 };
/** Pages to inspect next: never-checked first, then the stalest results that are due. */
export function pickDue<T extends Due>(rows: T[], now: Date, limit: number): T[] {
  const rank = (s: string) => (s === "unchecked" ? 0 : s === "not_indexed" ? 1 : s === "error" ? 2 : 3);
  return rows
    .filter((r) => !r.checkedAt || now.getTime() - r.checkedAt.getTime() >= (RECHECK_DAYS[r.state] ?? 7) * DAY)
    .sort((a, b) => rank(a.state) - rank(b.state) || (a.checkedAt?.getTime() ?? 0) - (b.checkedAt?.getTime() ?? 0) || a.url.localeCompare(b.url))
    .slice(0, Math.max(0, limit));
}

/** URL Inspection allows about 2,000 checks a day per site; stay under it. */
export const DAILY_QUOTA = 1800;
/** Bing Webmaster throttles heavy API use; keep URL checks modest per site per day. */
export const BING_DAILY_QUOTA = 1000;
export const quotaLeft = (checkedLast24h: number, quota = DAILY_QUOTA) => Math.max(0, quota - checkedLast24h);

/** Errors that mean "stop this run" (quota, permissions) rather than "this one page failed". */
export const isFatal = (message: string) => /quota|rate limit|too many|429|permission|forbidden|insufficient|unauthori[sz]ed|reconnect|not connected|invalid_grant|throttl|invalidapikey|notauthorized|api key/i.test(message);

export type Summary = { total: number; indexed: number; notIndexed: number; unchecked: number; errors: number; percent: number | null; reasons: { reason: Reason; count: number }[] };
export function summarize(rows: { state: string; reason: string }[]): Summary {
  const n = (s: string) => rows.filter((r) => r.state === s).length;
  const indexed = n("indexed"), notIndexed = n("not_indexed"), counts = new Map<Reason, number>();
  for (const r of rows) if (r.state === "indexed" || r.state === "not_indexed") counts.set(r.reason as Reason, (counts.get(r.reason as Reason) ?? 0) + 1);
  const order = Object.keys(REASONS) as Reason[];
  return {
    total: rows.length, indexed, notIndexed, unchecked: n("unchecked"), errors: n("error"),
    percent: indexed + notIndexed ? Math.round((indexed / (indexed + notIndexed)) * 1000) / 10 : null,
    reasons: [...counts].map(([reason, count]) => ({ reason, count })).sort((a, b) => order.indexOf(a.reason) - order.indexOf(b.reason)),
  };
}

/** Whether Search Console can inspect this URL under the property ("sc-domain:a.com" covers every subdomain; URL-prefix properties cover their prefix). */
export function inProperty(url: string, siteUrl: string) {
  try {
    const u = new URL(url);
    if (siteUrl.startsWith("sc-domain:")) { const d = siteUrl.slice(10).toLowerCase(); return u.hostname === d || u.hostname.endsWith("." + d); }
    return u.href.startsWith(siteUrl.endsWith("/") ? siteUrl : siteUrl + "/");
  } catch { return false; }
}

/** Bing (GetUrlInfo): what Bing's crawler knows about one URL. found=false when Bing has no record of it. */
export type BingInfo = { found: boolean; http: number; discovered: Date | null; crawled: Date | null };
/** Bing gives no index verdict. State "indexed" here means only: Bing opened the page and got a normal (2xx) answer; it is shown as "Opened by Bing" (STATE_WORD). */
export function classifyBing(b: BingInfo): { state: IndexState; reason: Reason } {
  if (!b.found || (!b.discovered && !b.crawled)) return { state: "not_indexed", reason: "bing_unknown" };
  if (b.http === 404 || b.http === 410) return { state: "not_indexed", reason: "not_found" };
  if (b.http >= 500) return { state: "not_indexed", reason: "server_error" };
  if (b.http === 401 || b.http === 403) return { state: "not_indexed", reason: "access" };
  if (b.http >= 300 && b.http < 400) return { state: "not_indexed", reason: "redirect" };
  if (b.http >= 400) return { state: "not_indexed", reason: "other" };
  if (!b.crawled) return { state: "not_indexed", reason: "discovered" };
  return { state: "indexed", reason: "indexed" };
}
/** Bing's .NET dates: "/Date(ms)/"; DateTime.MinValue (year 1) means "never". */
export function bingWhen(v: unknown): Date | null {
  const ms = /\/Date\((-?\d+)/.exec(String(v ?? ""))?.[1];
  if (!ms) return null;
  const d = new Date(Number(ms));
  return d.getUTCFullYear() < 1990 ? null : d;
}

/** What Search Console / Bing Webmaster report for one sitemap file (null = not submitted there). */
export type EngineSitemap = { submitted: boolean; lastRead: string | null; errors?: number; warnings?: number; pending?: boolean; status?: string; urls?: number } | null;
export type SitemapCheck = { kind: string; http: number; pages: number; children: number; bytes: number; error: string; google: EngineSitemap; bing: EngineSitemap; googleOn: boolean; bingOn: boolean; childOf: boolean };
/** Plain-English problems with one sitemap file, worst first. `childOf`: listed inside a sitemap index (then submitting the index is enough). */
export function sitemapProblems(s: SitemapCheck, now = new Date()): { level: "high" | "medium" | "low"; text: string }[] {
  const out: { level: "high" | "medium" | "low"; text: string }[] = [];
  // A firewall that refuses the Hub says nothing about the sitemap. Google reading it without errors settles the matter.
  const refused = s.kind === "error" && [401, 403, 429].includes(s.http);
  if (refused) out.push({ level: s.googleOn && s.google?.lastRead && !s.google.errors ? "low" : "medium", text: `The site refused the Hub (HTTP ${s.http}), so this file could not be checked. It may work for visitors and Google. Ask the host to allow “MarketingHubBot”.` });
  else if (s.kind === "error") out.push({ level: "high", text: s.http ? `The file doesn't open (HTTP ${s.http}).` : `The file doesn't open${s.error ? ` (${s.error})` : ""}.` });
  if (s.kind === "invalid") out.push({ level: "high", text: "Not a valid sitemap: no <urlset> or <sitemapindex>." });
  if (s.kind === "urlset" && !s.pages) out.push({ level: "medium", text: "The sitemap lists no pages." });
  if (s.kind === "index" && !s.children) out.push({ level: "medium", text: "The sitemap index lists no sitemaps." });
  if (s.pages > 50000) out.push({ level: "high", text: `Lists ${s.pages.toLocaleString("en-IN")} pages; the limit is 50,000 per file. Split it.` });
  if (s.bytes > 50 * 1024 * 1024) out.push({ level: "high", text: "Bigger than 50 MB; Google and Bing stop reading. Split it." });
  const old = (d: string | null | undefined, days: number) => !!d && now.getTime() - new Date(d).getTime() > days * 864e5;
  if (s.googleOn) {
    const g = s.google;
    if (!g?.submitted) { if (!s.childOf) out.push({ level: "medium", text: "Not submitted in Google Search Console." }); }
    else {
      if (g.errors) out.push({ level: "high", text: `Google reports ${g.errors} error${g.errors === 1 ? "" : "s"}.` });
      if (g.warnings) out.push({ level: "low", text: `Google reports ${g.warnings} warning${g.warnings === 1 ? "" : "s"}.` });
      if (!g.lastRead && !g.pending) out.push({ level: "medium", text: "Google hasn't read it yet." });
      else if (old(g.lastRead, 30)) out.push({ level: "low", text: "Google last read it over 30 days ago." });
    }
  }
  if (s.bingOn) {
    const b = s.bing;
    if (!b?.submitted) { if (!s.childOf) out.push({ level: "medium", text: "Not submitted in Bing Webmaster." }); }
    else if (b.status && !/success|pending|processing/i.test(b.status)) out.push({ level: "high", text: `Bing status: ${b.status}.` });
  }
  return out.sort((a, b) => "high medium low".indexOf(a.level) - "high medium low".indexOf(b.level));
}

/** A sitemap file plus every sitemap listed under it, at any depth (sitemap indexes). */
export function familyOf(files: { url: string; parent: string }[], url: string): string[] {
  const out = new Set([url]);
  for (let grew = true; grew;) { grew = false; for (const f of files) if (out.has(f.parent) && !out.has(f.url)) { out.add(f.url); grew = true; } }
  return [...out];
}

/** True when the page is listed in one of these sitemap files. A page can be in several (e.g. /sitemap.xml and /page-sitemap.xml); older rows only know their first. */
export function listedIn(p: { sitemap: string; sitemaps?: string[] | null }, files: Set<string>): boolean {
  return files.has(p.sitemap) || (p.sitemaps ?? []).some((s) => files.has(s));
}
