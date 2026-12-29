/** Site-health alerts built from data the Hub already stores: sitemaps, broken pages, GA4 key events. Spam is in spam-rules.ts. Pure, no server imports. */
import { sitemapProblems, type SitemapCheck } from "./index-coverage-math";

export type HealthAlert = { type: string; severity: "info" | "warning" | "critical"; message: string; evidence?: { items?: string[]; usual?: number } };

const list = (xs: string[], n = 3) => xs.slice(0, n).join(", ") + (xs.length > n ? ` and ${xs.length - n} more` : "");
/** An address short enough for an alert. Another website keeps its name, and so does a front page, which would otherwise read "/". */
export function shortUrl(u: string, website?: string | null, max = 70): string {
  const host = (h: string) => h.replace(/^www\./, "").toLowerCase();
  let out = u;
  try { const x = new URL(u), own = website ? host(new URL(/^https?:/i.test(website) ? website : `https://${website}`).host) : null, path = x.pathname + x.search; out = own === host(x.host) && path !== "/" ? path : `${host(x.host)}${path === "/" ? "" : path}`; } catch { /* not a full address: shown as it is */ }
  return out.length > max ? `${out.slice(0, max - 1)}…` : out;
}

// ─── Sitemaps ───────────────────────────────────────────
export type SitemapRow = Omit<SitemapCheck, "googleOn" | "bingOn" | "childOf"> & { url: string; parent: string };
/** One alert for every sitemap with a real problem (low-level notes such as "read over 30 days ago" are left out). */
export function sitemapAlert(files: SitemapRow[], googleOn: boolean, website?: string | null): HealthAlert | null {
  const urls = new Set(files.map((f) => f.url));
  const bad: { url: string; level: string; text: string }[] = [];
  for (const f of files) {
    const p = sitemapProblems({ ...f, googleOn, bingOn: !!f.bing, childOf: !!f.parent && urls.has(f.parent) }).filter((x) => x.level !== "low");
    if (p.length) bad.push({ url: f.url, level: p[0].level, text: p.map((x) => x.text).join(" ") });
  }
  if (!bad.length) return null;
  const high = bad.filter((b) => b.level === "high");
  const lines = bad.slice(0, 4).map((b) => `${shortUrl(b.url, website)}: ${b.text}`).join(" ");
  return { type: "sitemap_problems", severity: high.length ? "warning" : "info", message: `${bad.length} sitemap${bad.length === 1 ? " has" : "s have"} problems. ${lines}${bad.length > 4 ? ` And ${bad.length - 4} more (SEO → Indexing).` : ""}` };
}

// ─── Broken pages ───────────────────────────────────────
export type PageCheckRow = { url: string; inSitemap: boolean; status: number | null; impressions: number; /** The address ends on the homepage: probably gone. */ home?: boolean };
/** A page taken down for good is worth a redirect only when people still find it this often in 28 days. */
export const STILL_SEARCHED = 20;
/**
 * Pages the Hub's page check found missing that are still in the sitemap or still shown in Google. 404 = missing.
 * 410 = someone chose "gone for good" (planned-removals-rules), so it is never told to be restored, only redirected
 * while people still search for it. `spam` = removed hacked pages: they must stay gone.
 */
export function brokenPagesAlert(all: PageCheckRow[], website?: string | null, spam: ReadonlySet<string> = new Set()): HealthAlert | null {
  const rows = all.filter((r) => !spam.has(r.url));
  const gone = rows.filter((r) => r.status === 404 || (r.status === 410 && r.inSitemap)).filter((r) => r.inSitemap || r.impressions > 0).sort((a, b) => b.impressions - a.impressions);
  const home = rows.filter((r) => r.home && (r.inSitemap || r.impressions > 0)).sort((a, b) => b.impressions - a.impressions);
  const homeText = home.length ? `${home.length} page${home.length === 1 ? " is" : "s are"} sent to the homepage and probably gone: ${list(home.map((g) => shortUrl(g.url, website)))}. Redirect ${home.length === 1 ? "it" : "each"} to the closest page instead.` : "";
  const wanted = rows.filter((r) => r.status === 410 && !r.inSitemap && r.impressions >= STILL_SEARCHED).sort((a, b) => b.impressions - a.impressions);
  const wantedText = wanted.length ? `${wanted.length} page${wanted.length === 1 ? " was" : "s were"} removed for good (410), but Google still showed ${wanted.length === 1 ? "it" : "them"} ${wanted.reduce((n, r) => n + r.impressions, 0).toLocaleString("en-IN")} times in 28 days: ${list(wanted.map((g) => shortUrl(g.url, website)))}. Redirect ${wanted.length === 1 ? "it" : "each"} to the closest live page to keep those visitors.` : "";
  const more = [wantedText, homeText].filter(Boolean).join(" ");
  if (!gone.length) return more ? { type: "broken_pages", severity: home.some((g) => g.impressions > 0) || wanted.length ? "warning" : "info", message: more } : null;
  const seen = gone.filter((g) => g.impressions > 0).length;
  return { type: "broken_pages", severity: seen ? "warning" : "info", message: `${gone.length} page${gone.length === 1 ? " is" : "s are"} not found (404)${seen ? `, ${seen} still shown in Google` : ""}: ${list(gone.map((g) => shortUrl(g.url, website)))}. If you removed them on purpose, press “We removed these on purpose”, then take them out of the sitemap or redirect them. If not, restore them.${more ? ` ${more}` : ""}` };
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
