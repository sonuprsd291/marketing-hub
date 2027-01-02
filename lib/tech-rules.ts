import { altAudit, imageKey, type PagePhoto } from "./alt-text";
import { isRateLimited } from "./scan-pace";
import { contentText } from "./content-text";
import { textSketch } from "./page-change-rules";
import { sentHome } from "./missing-page-rules";
import type { Platform } from "./website-type";
/** Pure technical SEO rules. No network or database access. */
export type Severity = "high" | "medium" | "low";
export type Found = { kind: string; severity: Severity; title: string; detail?: Record<string, unknown> };
export type PageFacts = { url: string; status: number; hops: number; finalUrl: string; html: string; headerNoindex?: boolean };

const text = (html: string) => html.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const dec = (v: string) => v.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/\s+/g, " ").trim();
const attr = (tag: string, name: string) => new RegExp(`${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(tag)?.slice(2, 4).find((x) => x !== undefined);

export { imageKey };

/**
 * Images without alt text that appear on many pages (logo, icons, footer, "related posts" thumbnails) come from the theme.
 * They are reported once for the whole site instead of on every page, where they would bury the real per-page problems.
 */
export function themeImages(pages: { url: string; noAlt: string[] }[], minShare = 0.3, minPages = 5): Set<string> {
  const count = new Map<string, number>();
  for (const p of pages) for (const k of new Set(p.noAlt)) count.set(k, (count.get(k) ?? 0) + 1);
  const need = Math.max(minPages, Math.ceil(pages.length * minShare));
  return new Set([...count].filter(([, n]) => n >= need).map(([k]) => k));
}

/** An image the Hub names in an issue: its full address, and on how many pages and where it was seen. */
export type IssueImage = { src: string; pages: number; example: string };
/**
 * Alt text problems of a whole scan. Images whose alt text is saved in the shop (`saved`) but left out by the theme are a theme problem, so they
 * are told apart from images without any; images repeated on many pages are reported once. Every issue names its images.
 */
export function altIssues(pages: { url: string; total: number; noAlt: PagePhoto[] }[], saved: Set<string>, home: string): { url: string; found: Found }[] {
  const own = pages.map((p) => ({ ...p, noAlt: p.noAlt.filter((i) => !saved.has(i.key)) }));
  const theme = themeImages(own.map((p) => ({ url: p.url, noAlt: p.noAlt.map((i) => i.key) })));
  const list = (from: typeof pages, want: (key: string) => boolean) => {
    const by = new Map<string, IssueImage>();
    for (const p of from) for (const i of p.noAlt) {
      if (!want(i.key)) continue;
      const old = by.get(i.key); let src = i.src;
      if (old) { old.pages++; continue; }
      try { src = new URL(i.src, p.url).toString(); } catch { /* keep as written */ }
      by.set(i.key, { src, pages: 1, example: p.url });
    }
    return [...by].sort((a, b) => b[1].pages - a[1].pages);
  };
  const s = (n: number) => `${n} image${n === 1 ? "" : "s"}`, out: { url: string; found: Found }[] = [];
  for (const p of own) {
    const mine = list([p], (k) => !theme.has(k)), shared = p.noAlt.filter((i) => theme.has(i.key)).length;
    if (mine.length) out.push({ url: p.url, found: { kind: "images_no_alt", severity: "low", title: `${mine.length} of ${p.total} images have no alt text${shared ? ` (plus ${shared} theme image${shared === 1 ? "" : "s"})` : ""}`, detail: { missing: mine.length, total: p.total, theme: shared, files: mine.slice(0, 30).map(([, f]) => f) } } });
  }
  const t = list(own, (k) => theme.has(k)), hidden = list(pages, (k) => saved.has(k));
  if (t.length) out.push({ url: home, found: { kind: "theme_images_no_alt", severity: "low", title: `${t.length} theme image${t.length === 1 ? "" : "s"} without alt text, repeated on ${t[0][1].pages} pages`, detail: { images: t.map(([k]) => k), files: t.slice(0, 60).map(([, f]) => f) } } });
  if (hidden.length) out.push({ url: home, found: { kind: "alt_not_shown", severity: "low", title: `${s(hidden.length)} with alt text saved in Shopify that the theme leaves out`, detail: { images: hidden.map(([k]) => k), files: hidden.slice(0, 60).map(([, f]) => f) } } });
  return out;
}

/** The page's own content, without header, footer, menus, sidebars and forms (see content-text.ts for how the block is chosen). */
export const mainText = (html: string) => contentText(html).text;

/** Every image address on a page, made absolute (src, data-src, lazy-load and the first srcset entry). */
export function pageImageUrls(html: string, pageUrl: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const t = m[0];
    for (const raw of [attr(t, "src"), attr(t, "data-src"), attr(t, "data-lazy-src"), attr(t, "srcset")?.split(",")[0]?.trim().split(/\s+/)[0]]) {
      if (!raw || raw.startsWith("data:")) continue;
      try { const u = new URL(raw.replace(/&amp;/g, "&"), pageUrl); if (/^https?:$/.test(u.protocol)) out.add(u.toString()); } catch { /* not a usable address */ }
    }
  }
  return [...out];
}

/** Same website (www or not). */
export const sameSiteHost = (a: string, b: string) => { try { return new URL(a).host.replace(/^www\./, "") === new URL(b).host.replace(/^www\./, ""); } catch { return false; } };

export function extract(html: string) {
  const head = html.slice(0, 200000);
  const title = dec(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1] ?? "");
  const metas = [...head.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]);
  const meta = (name: string) => { const t = metas.find((m) => attr(m, "name")?.toLowerCase() === name); return t ? dec(attr(t, "content") ?? "") : ""; };
  const canonical = (() => { const l = [...head.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).find((t) => attr(t, "rel")?.toLowerCase().split(/\s+/).includes("canonical")); return l ? dec(attr(l, "href") ?? "") : ""; })();
  const photos = altAudit(html);
  return {
    title, description: meta("description"), robots: meta("robots").toLowerCase(), canonical,
    h1: [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => dec(text(m[1]))).filter(Boolean),
    imagesTotal: photos.total, imagesNoAlt: photos.missing.length, noAltPhotos: photos.missing, noAltSrcs: photos.missing.map((p) => p.key),
    ...(() => { const t = contentText(html); return { words: t.words, textHash: t.hash, sketch: textSketch(t.text) }; })(),
    mixed: insecureResources(html).length > 0,
    appShell: appShell(html),
  };
}

/**
 * http:// files an HTTPS page loads (images, scripts, styles, frames, media). Plain links to http:// sites are not
 * mixed content: browsers only block or warn about resources the page itself loads.
 */
export function insecureResources(html: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/<(img|script|iframe|audio|video|source|embed|track)\b[^>]*>/gi)) { const v = attr(m[0], "src"); if (v && /^http:\/\//i.test(v.trim())) out.add(v.trim()); }
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) { const rel = attr(m[0], "rel")?.toLowerCase() ?? "", v = attr(m[0], "href"); if (v && /^http:\/\//i.test(v.trim()) && /\b(stylesheet|preload|icon|modulepreload)\b/.test(rel)) out.add(v.trim()); }
  return [...out];
}

/** A JavaScript app shell: the HTML is an empty mount point and scripts build the page in the browser. */
export const appShell = (html: string) =>
  /<div[^>]+id\s*=\s*["'](root|app|__next|__nuxt|___gatsby|svelte)["'][^>]*>\s*<\/div>/i.test(html) || /<noscript>[^<]*(enable|turn on)[^<]*javascript/i.test(html) || /<(app-root|ion-app)\b/i.test(html);

/**
 * The page's canonical tag, judged the way Google uses it: a strong hint, weighed with redirects, links and sitemaps.
 * A self-canonical only helps on the clean address (no query, no redirect); one pointing elsewhere is often deliberate.
 * detail.selfOk = setting it to this page's own address is safe to propose.
 */
export function canonicalFinding(url: string, finalUrl: string, hops: number, canonical: string, noindex: boolean): Found | null {
  let clean = false;
  try { const u = new URL(url); clean = hops === 0 && !u.search && !u.hash; } catch { clean = false; }
  if (!canonical) return noindex ? null : { kind: "missing_canonical", severity: "low", title: "No canonical tag", detail: { selfOk: clean } };
  let c: URL, page: URL;
  try { page = new URL(finalUrl); c = new URL(canonical, page); } catch { return { kind: "canonical_invalid", severity: "medium", title: "Canonical tag is not a valid address", detail: { canonical, selfOk: clean && !noindex } }; }
  const host = (h: string) => h.replace(/^www\./, "").toLowerCase();
  if (host(c.host) !== host(page.host)) return { kind: "canonical_other_site", severity: "high", title: `Canonical points to another website (${c.host})`, detail: { canonical: c.toString(), selfOk: clean && !noindex } };
  if (!sameUrl(c.toString(), page.toString())) return { kind: "canonical_mismatch", severity: "medium", title: `Canonical points to another page on this site (${c.pathname})`, detail: { canonical: c.toString() } };
  if (page.protocol === "https:" && c.protocol === "http:") return { kind: "canonical_insecure", severity: "medium", title: "Canonical points to the http:// version of this page", detail: { canonical: c.toString(), selfOk: true } };
  return null;
}

/** Same address for canonical purposes: same protocol, host (www or not) and path (trailing slash ignored). */
export const sameCanonical = (a: string, b: string) => { try { return new URL(a).protocol === new URL(b).protocol && sameUrl(a, b); } catch { return false; } };

const sameUrl = (a: string, b: string) => { try { const y = new URL(b), x = new URL(a, y); return x.host.replace(/^www\./, "") === y.host.replace(/^www\./, "") && x.pathname.replace(/\/$/, "") === y.pathname.replace(/\/$/, ""); } catch { return false; } };

/** 404 and 410 mean the page is gone; only those may be redirected. */
export const isGoneStatus = (status: unknown) => status === 404 || status === 410;
/** A broken-page issue that may become a 301 draft: the page must be gone, not just down. */
export function redirectableIssue(kind: string, detail: Record<string, unknown> | null | undefined) {
  if (kind === "http_error") return isGoneStatus(detail?.status);
  if (kind === "bing_crawl_issue") return isGoneStatus(detail?.httpCode);
  return false;
}

export function analyzePage(p: PageFacts): Found[] {
  const out: Found[] = [];
  if (isGoneStatus(p.status)) return [{ kind: "http_error", severity: "high", title: `Page returns HTTP ${p.status} (not found)`, detail: { status: p.status } }];
  // "Too many requests" is about the speed of the scan, not the page: visitors and Google still open it.
  if (isRateLimited(p.status)) return [];
  // Timeouts, 5xx and access errors are temporary to Google: fix the server, never redirect the page away.
  if (p.status >= 400 || p.status === 0) return [{ kind: "server_error", severity: "high", title: p.status ? `Page returns HTTP ${p.status}` : "Page could not be reached (timeout or connection error)", detail: { status: p.status } }];
  if (p.hops && sentHome(p.url, p.finalUrl || p.url)) return [{ kind: "redirect_to_home", severity: "medium", title: "Sent to the homepage: the page probably no longer exists", detail: { finalUrl: p.finalUrl } }]; // What it shows is the homepage, checked under its own address.
  if (p.hops > 1) out.push({ kind: "redirect_chain", severity: "medium", title: `Redirect chain (${p.hops} hops)`, detail: { hops: p.hops, finalUrl: p.finalUrl } });
  else if (p.hops === 1) out.push({ kind: "redirect_in_sitemap", severity: "low", title: "Sitemap lists a URL that redirects", detail: { finalUrl: p.finalUrl } });
  if (!/html/i.test(p.html.slice(0, 2000)) && !/<head|<body/i.test(p.html.slice(0, 5000))) return out;
  const e = extract(p.html);
  if (p.headerNoindex || /noindex/.test(e.robots)) out.push({ kind: "noindex", severity: "high", title: "Page is blocked from search (noindex)", detail: { robots: e.robots, header: Boolean(p.headerNoindex) } });
  if (!e.title) out.push({ kind: "missing_title", severity: "high", title: "Missing title tag" });
  else if (e.title.length > 65) out.push({ kind: "title_long", severity: "low", title: `Title too long (${e.title.length} characters)`, detail: { title: e.title } });
  else if (e.title.length < 20) out.push({ kind: "title_short", severity: "low", title: `Title too short (${e.title.length} characters)`, detail: { title: e.title } });
  if (!e.description) out.push({ kind: "missing_meta", severity: "medium", title: "Missing meta description", detail: { title: e.title } });
  else if (e.description.length > 165) out.push({ kind: "meta_long", severity: "low", title: `Meta description too long (${e.description.length} characters)`, detail: { description: e.description } });
  if (!e.h1.length) out.push({ kind: "missing_h1", severity: "medium", title: "Missing H1 heading" });
  else if (e.h1.length > 1) out.push({ kind: "multiple_h1", severity: "low", title: `${e.h1.length} H1 headings on one page`, detail: { h1: e.h1.slice(0, 4) } });
  const canon = canonicalFinding(p.url, p.finalUrl || p.url, p.hops, e.canonical, Boolean(p.headerNoindex || /noindex/.test(e.robots)));
  if (canon) out.push(canon);
  if (e.imagesNoAlt > 0) out.push({ kind: "images_no_alt", severity: "low", title: `${e.imagesNoAlt} of ${e.imagesTotal} images have no alt text`, detail: { missing: e.imagesNoAlt, total: e.imagesTotal } });
  // Word count is not a ranking factor; only a page with almost no text is worth a look (it may be broken or rendered by JavaScript).
  // An app shell has its text added by JavaScript: Google can usually render it, so it is not thin; check what Google sees instead.
  if (e.words < 50 && e.appShell) out.push({ kind: "js_rendered", severity: "medium", title: "Page text is added by JavaScript (almost none in the HTML)", detail: { words: e.words } });
  else if (e.words < 50) out.push({ kind: "thin_content", severity: "high", title: `Page is almost empty (${e.words} words)`, detail: { words: e.words } });
  if (p.url.startsWith("https://") && e.mixed) { const files = insecureResources(p.html); out.push({ kind: "mixed_content", severity: "medium", title: `HTTPS page loads ${files.length} insecure (http://) file${files.length === 1 ? "" : "s"}`, detail: { files: files.slice(0, 10) } }); }
  return out;
}

/** Duplicate titles/descriptions across pages. */
export function duplicates(pages: { url: string; title: string; description: string }[]): { url: string; found: Found }[] {
  const out: { url: string; found: Found }[] = [];
  for (const [field, kind, label] of [["title", "duplicate_title", "title"], ["description", "duplicate_meta", "meta description"]] as const) {
    const by = new Map<string, string[]>();
    for (const p of pages) { const v = p[field].toLowerCase(); if (v.length > 10) by.set(v, [...(by.get(v) ?? []), p.url]); }
    for (const [v, urls] of by) if (urls.length > 1) for (const url of urls) out.push({ url, found: { kind, severity: "medium", title: `Same ${label} as ${urls.length - 1} other page${urls.length > 2 ? "s" : ""}`, detail: { value: v.slice(0, 200), others: urls.filter((u) => u !== url).slice(0, 5) } } });
  }
  return out;
}

/**
 * robots.txt as Google reads it: 4xx (except 429) = no rules, crawl everything (fine); 5xx or 429 = Google stops crawling
 * the WHOLE site for 12 hours, then falls back on its last copy for up to 30 days. 0 = no answer (treated like 5xx).
 */
export const robotsOutage = (status: number | null | undefined) => status === 0 || status === 429 || (typeof status === "number" && status >= 500);

export function robotsIssues(robots: string | null, sitemapFound: boolean, https: boolean, status: number | null = robots === null ? 404 : 200): Found[] {
  const out: Found[] = [];
  if (!https) out.push({ kind: "not_https", severity: "high", title: "Website is not served over HTTPS" });
  if (robotsOutage(status)) out.push({ kind: "robots_server_error", severity: "high", title: status ? `robots.txt returns HTTP ${status}: Google pauses crawling the whole site` : "robots.txt does not answer: Google pauses crawling the whole site", detail: { status } });
  else if (robots === null) out.push({ kind: "robots_missing", severity: "low", title: "No robots.txt (Google crawls everything)", detail: { status } });
  else if (/user-agent:\s*\*[\s\S]*?disallow:\s*\/\s*$/im.test(robots.split(/\n\s*\n/).find((b) => /user-agent:\s*\*/i.test(b)) ?? "")) out.push({ kind: "robots_blocks_all", severity: "high", title: "robots.txt blocks the whole site for all crawlers" });
  if (!sitemapFound) out.push({ kind: "sitemap_missing", severity: "high", title: "No XML sitemap found" });
  return out;
}

export const KIND_ADVICE: Record<string, string> = {
  http_error: "If the page was removed on purpose, 301-redirect it to the closest relevant page, or take it out of the sitemap and internal links. If not, restore it.",
  server_error: "Fix the server or hosting problem. Do not redirect: Google treats timeouts and 5xx errors as temporary, and a 301 would move the page's rankings away for good.",
  redirect_chain: "Point the original URL straight to the final URL with one 301 and update internal links.",
  redirect_to_home: "Google treats a page that sends everyone to the homepage as missing. Redirect it to the closest matching page, or let it answer 404 and take it out of the sitemap.",
  missing_pages_hidden: "For an address that doesn't exist, the site should answer 404 (not found). It doesn't, so the Hub and Google can't tell which pages are gone, and broken-page results are unreliable. Ask the developer to return a real 404 page.",
  redirect_in_sitemap: "List only final, indexable URLs in the sitemap.",
  noindex: "Remove the noindex directive if the page should rank.",
  missing_title: "Add a unique title of 30-60 characters led by the main keyword.",
  title_long: "Shorten the title to under 60 characters so it is not cut off in results.",
  title_short: "Expand the title to 30-60 characters with the main keyword.",
  missing_meta: "Add a meta description of 120-155 characters that answers the query and invites the click.",
  meta_long: "Shorten the meta description to under 155 characters.",
  missing_h1: "Add one H1 that states the page topic.",
  multiple_h1: "Keep one H1 and turn the others into H2s.",
  missing_canonical: "Low priority. Google picks a canonical on its own; a self-referencing tag on the clean address is tidy but rarely changes rankings.",
  canonical_mismatch: "Often deliberate (product variants, print or filtered versions). Check: if this page should rank on its own, point the canonical at itself; if it is a copy, leave it.",
  canonical_other_site: "Usually a mistake: a staging, old or copied domain. Point it at this page unless the content really belongs to that other site.",
  canonical_insecure: "Point the canonical at the https:// address of this page.",
  canonical_invalid: "Fix the canonical tag so it holds this page's full https:// address.",
  gsc_canonical_differs: "Google ignored the declared canonical. Check for near-duplicate pages, internal links and sitemap entries that point at the address Google chose, and make them agree.",
  images_no_alt: "Add short descriptive alt text to meaningful images.",
  alt_not_shown: "Nothing to write: these product images already have alt text in Shopify. The theme prints them without it in at least one place (often product cards, thumbnails or sliders), so Google doesn't see it there. Ask the developer to output the image's alt text in that theme section.",
  theme_images_no_alt: "These images come from the theme (header, footer, sidebar or related-post blocks) and appear on many pages. Set their alt text once, where the theme or template is edited. One change fixes every page.",
  thin_content: "Check the page shows its text without JavaScript. If it really has almost nothing, add what buyers need to know, or merge it into a related page.",
  mixed_content: "Load the listed files over https:// (or from your own site). Links to other http:// sites are fine.",
  duplicate_title: "Give each page a unique title.",
  duplicate_meta: "Give each page a unique meta description.",
  broken_images: "The image files are gone (deleted or moved). Upload each picture again under the same address, or restore the files from a backup.",
  robots_missing: "Optional: Google treats a missing robots.txt as \"crawl everything\". Add one only to list the sitemap or keep crawlers out of admin and search pages.",
  robots_server_error: "Urgent: fix the server so /robots.txt returns 200 (or 404 if you have none). While it errors, Google stops crawling the whole site.",
  js_rendered: "Google can usually render JavaScript, but check: Search Console → URL Inspection → View crawled page. If the text is missing there, render the main content on the server.",
  robots_blocks_all: "Remove 'Disallow: /' for all crawlers.",
  sitemap_missing: "Generate an XML sitemap and submit it to Google and Bing.",
  not_https: "Install an SSL certificate and redirect all HTTP URLs to HTTPS.",
};

const PLATFORM_ADVICE: Record<Platform, Record<string, string>> = {
  wordpress: {
    theme_images_no_alt: "In WordPress: Media Library → open the image → Alternative Text. Theme logos: Appearance → Customize → Site Identity.",
    broken_images: "On WordPress, Replace missing images uploads a new picture once and puts it back everywhere.",
  },
  shopify: {
    theme_images_no_alt: "In Shopify: Online Store → Themes → Customize, open the section and add the alt text to its image, or edit the file under Content → Files.",
    broken_images: "In Shopify: for a product, open the product and add the picture again under Media; for theme and page images, upload it under Content → Files and pick it again in the theme editor or page.",
  },
  other: { broken_images: "On this site the developer (or the site's admin panel) puts the file back at the same address." },
};
/** What to do about a problem, with the steps for this client's platform only. */
export const kindAdvice = (kind: string, platform: Platform | null) => [KIND_ADVICE[kind], platform ? PLATFORM_ADVICE[platform][kind] : undefined].filter(Boolean).join(" ");

export const KIND_LABEL: Record<string, string> = {
  http_error: "Pages not found (404 / 410)", server_error: "Pages down or erroring (5xx / timeouts)", redirect_chain: "Redirect chains", redirect_to_home: "Pages sent to the homepage", missing_pages_hidden: "Missing pages don't answer 404", redirect_in_sitemap: "Sitemap lists URLs that redirect",
  noindex: "Pages blocked from search (noindex)", missing_title: "Missing title tag", title_long: "Title too long", title_short: "Title too short",
  missing_meta: "Missing meta description", meta_long: "Meta description too long", missing_h1: "Missing H1 heading", multiple_h1: "More than one H1 heading",
  missing_canonical: "No canonical tag", canonical_mismatch: "Canonical points to another page", canonical_other_site: "Canonical points to another website", canonical_insecure: "Canonical uses http://", canonical_invalid: "Invalid canonical tag", images_no_alt: "Images without alt text", theme_images_no_alt: "Theme images without alt text (on every page)", alt_not_shown: "Alt text saved but not shown by the theme",
  thin_content: "Pages with almost no text (under 50 words)", mixed_content: "Insecure (http) resources on HTTPS pages", duplicate_title: "Duplicate titles",
  broken_images: "Missing images (file not found)", duplicate_meta: "Duplicate meta descriptions", robots_missing: "No robots.txt (fine)", robots_server_error: "robots.txt erroring: Google stops crawling", js_rendered: "Text added by JavaScript", robots_blocks_all: "robots.txt blocks the whole site",
  sitemap_missing: "No XML sitemap", not_https: "Site not on HTTPS", gsc_no_sitemap: "No sitemap in Search Console", gsc_sitemap_errors: "Sitemap errors in Search Console",
  gsc_not_indexed: "Google: page not indexed", gsc_canonical_differs: "Google chose a different canonical", bing_crawl_issue: "Bing crawl issues",
};

const urlKey = (u: string) => { try { const x = new URL(u); return (x.host.replace(/^www\./, "") + x.pathname.replace(/\/+$/, "")).toLowerCase(); } catch { return u; } };

/**
 * Which pages to crawl when there are more than the limit: the home page, then the pages Google shows most
 * (Search Console impressions), then the rest of the sitemap in its own order. Sitemap order is arbitrary.
 */
export function crawlOrder(home: string, sitemap: string[], stats: { page: string; impressions: number }[], max: number): { urls: string[]; ranked: number } {
  const seen = new Set<string>(), out: string[] = [];
  const add = (u: string) => { const k = urlKey(u); if (!seen.has(k) && out.length < max) { seen.add(k); out.push(u); return true; } return false; };
  add(home);
  const inMap = new Map(sitemap.map((u) => [urlKey(u), u]));
  let ranked = 0;
  for (const s of [...stats].filter((s) => s.impressions > 0 && sameSiteHost(s.page, home)).sort((a, b) => b.impressions - a.impressions)) if (add(inMap.get(urlKey(s.page)) ?? s.page)) ranked++;
  for (const u of sitemap) add(u);
  return { urls: out, ranked };
}

/** Pages for Google's URL Inspection (quota 2,000 a day per site): home, then pages with problems and traffic, then top pages. */
export function inspectOrder(home: string, stats: { page: string; impressions: number }[], flagged: string[], limit: number): string[] {
  const imp = new Map(stats.map((s) => [urlKey(s.page), s.impressions]));
  const byImp = (a: string, b: string) => (imp.get(urlKey(b)) ?? 0) - (imp.get(urlKey(a)) ?? 0);
  const top = [...stats].filter((s) => s.impressions > 0).sort((a, b) => b.impressions - a.impressions).map((s) => s.page);
  const seen = new Set<string>(), out: string[] = [];
  for (const u of [home, ...[...flagged].sort(byImp), ...top]) { const k = urlKey(u); if (u.startsWith("http") && !seen.has(k) && out.length < limit) { seen.add(k); out.push(u); } }
  return out;
}
