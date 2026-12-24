/** Site-health alerts built from data the Hub already stores: sitemaps, broken pages, GA4 key events, spam in search. Pure, no server imports. */
import { sitemapProblems, type SitemapCheck } from "./index-coverage-math";

export type HealthAlert = { type: string; severity: "info" | "warning" | "critical"; message: string; evidence?: { items?: string[]; usual?: number } };

const list = (xs: string[], n = 3) => xs.slice(0, n).join(", ") + (xs.length > n ? ` and ${xs.length - n} more` : "");
const shortUrl = (u: string) => { try { const x = new URL(u); return x.pathname + x.search || "/"; } catch { return u; } };

// ─── Sitemaps ───────────────────────────────────────────
export type SitemapRow = Omit<SitemapCheck, "googleOn" | "bingOn" | "childOf"> & { url: string; parent: string };
/** One alert for every sitemap with a real problem (low-level notes such as "read over 30 days ago" are left out). */
export function sitemapAlert(files: SitemapRow[], googleOn: boolean): HealthAlert | null {
  const urls = new Set(files.map((f) => f.url));
  const bad: { url: string; level: string; text: string }[] = [];
  for (const f of files) {
    const p = sitemapProblems({ ...f, googleOn, bingOn: !!f.bing, childOf: !!f.parent && urls.has(f.parent) }).filter((x) => x.level !== "low");
    if (p.length) bad.push({ url: f.url, level: p[0].level, text: p.map((x) => x.text).join(" ") });
  }
  if (!bad.length) return null;
  const high = bad.filter((b) => b.level === "high");
  const lines = bad.slice(0, 4).map((b) => `${shortUrl(b.url)}: ${b.text}`).join(" ");
  return { type: "sitemap_problems", severity: high.length ? "warning" : "info", message: `${bad.length} sitemap${bad.length === 1 ? " has" : "s have"} problems. ${lines}${bad.length > 4 ? ` And ${bad.length - 4} more (SEO → Indexing).` : ""}` };
}

// ─── Broken pages ───────────────────────────────────────
export type PageCheckRow = { url: string; inSitemap: boolean; status: number | null; impressions: number };
/** Pages the Hub's page check found gone (404/410) that are still in the sitemap or still shown in Google. */
export function brokenPagesAlert(rows: PageCheckRow[]): HealthAlert | null {
  const gone = rows.filter((r) => r.status === 404 || r.status === 410).filter((r) => r.inSitemap || r.impressions > 0).sort((a, b) => b.impressions - a.impressions);
  if (!gone.length) return null;
  const seen = gone.filter((g) => g.impressions > 0).length;
  return { type: "broken_pages", severity: seen ? "warning" : "info", message: `${gone.length} page${gone.length === 1 ? " is" : "s are"} not found (404)${seen ? `, ${seen} still shown in Google` : ""}: ${list(gone.map((g) => shortUrl(g.url)))}. Restore them, redirect them to the closest page, or take them out of the sitemap.` };
}

// ─── GA4 key events ─────────────────────────────────────
export const GA4_MIN_SESSIONS = 500;
/** Plenty of visits but no key events (calls, WhatsApp clicks, forms) means conversion tracking is missing or broken. */
export function ga4TrackingAlert(cur: { sessions: number; conversions: number }, prev: { sessions: number; conversions: number }): HealthAlert | null {
  if (cur.sessions < GA4_MIN_SESSIONS || cur.conversions > 0) return null;
  const broke = prev.conversions > 0;
  return {
    type: "ga4_no_conversions", severity: broke ? "critical" : "warning",
    message: `${broke ? `GA4 key events dropped to 0 (${Math.round(prev.conversions)} the 30 days before)` : "GA4 records no key events"} on ${Math.round(cur.sessions).toLocaleString("en-IN")} sessions in the last 30 days. Calls, WhatsApp clicks and form submissions are not being counted. Set up click events for tel: and WhatsApp links and a form-submit event, and mark each as a key event in GA4.`,
  };
}

// ─── Spam / hacked content ──────────────────────────────
/** Words that almost never belong to a business site and often mean injected spam pages. */
const SPAM = /\b(casino|casinos|betting|slot ?gacor|slots? online|online slots?|judi|togel|bokep|poker online|jackpot|satta|matka|viagra|cialis|escort|escorts|porn|xxx|sex videos?|replica watches|essay writing service)\b/i;
/** Scripts that a site in English/Indian languages should not suddenly rank in (a sign of the "Japanese keyword hack" and similar). */
const FOREIGN = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\u0400-\u04ff]/;
/** Cheap database pre-filter (ILIKE patterns) for the same words; the regex above decides. */
export const SPAM_LIKE = ["casino", "betting", "slot", "judi", "togel", "bokep", "poker", "jackpot", "satta", "matka", "viagra", "cialis", "escort", "porn", "xxx", "sex", "replica", "essay"].map((w) => `%${w}%`);
export const spamTerm = (s: string) => SPAM.exec(s)?.[0]?.toLowerCase() ?? (FOREIGN.test(s) ? "foreign-language text" : null);

export type SearchRow = { query: string; page: string; impressions: number };
/** Spam words in the searches the site shows for, or in its own page addresses. `ownWords` = the client's business, so a casino client isn't flagged. */
export function spamAlert(rows: SearchRow[], ownWords: string): HealthAlert | null {
  const own = ownWords.toLowerCase();
  const hits = new Map<string, { term: string; impressions: number }>();
  for (const r of rows) {
    const decoded = (() => { try { return decodeURIComponent(r.page); } catch { return r.page; } })();
    const term = spamTerm(decoded) ?? spamTerm(r.query);
    if (!term || own.includes(term)) continue;
    const key = r.page || `search: ${r.query}`, h = hits.get(key);
    hits.set(key, { term, impressions: (h?.impressions ?? 0) + r.impressions });
  }
  if (!hits.size) return null;
  const top = [...hits.entries()].sort((a, b) => b[1].impressions - a[1].impressions);
  const terms = [...new Set(top.map(([, v]) => v.term))];
  return { type: "spam_content", severity: "critical", message: `Possible hacked or spam content: Google shows the site for "${list(terms)}" on ${top.length} page${top.length === 1 ? "" : "s"} (${list(top.map(([k]) => k.startsWith("search: ") ? k : shortUrl(k)))}). Check these pages and the WordPress users, plugins and recent posts, then remove the pages and ask Google to drop them.` };
}
