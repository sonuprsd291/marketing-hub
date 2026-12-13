/** Pure technical SEO rules. No network or database access. */
export type Severity = "high" | "medium" | "low";
export type Found = { kind: string; severity: Severity; title: string; detail?: Record<string, unknown> };
export type PageFacts = { url: string; status: number; hops: number; finalUrl: string; html: string; headerNoindex?: boolean };

const text = (html: string) => html.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const dec = (v: string) => v.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/\s+/g, " ").trim();
const attr = (tag: string, name: string) => new RegExp(`${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(tag)?.slice(2, 4).find((x) => x !== undefined);

const noAlt = (t: string) => { const a = attr(t, "alt"); return a === undefined || (a.trim() === "" && !/role\s*=\s*["']presentation/i.test(t)); };
/** Same image whatever size or CDN query: host-less path without size suffix. */
export const imageKey = (src: string) => src.replace(/^https?:\/\/[^/]+/i, "").replace(/[?#].*$/, "").replace(/-\d{2,4}x\d{2,4}(?=\.\w+$)/, "").toLowerCase();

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

/**
 * The page's own content: <main> (or <article>) when the theme marks it, without header, footer, menus, sidebars
 * and forms. Counting the whole page made an empty page look like ~200 words of menu and footer text.
 */
export function mainText(html: string) {
  const body = html.replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, " ");
  const pick = (tag: string) => { const a = body.search(new RegExp(`<${tag}\\b`, "i")), b = body.toLowerCase().lastIndexOf(`</${tag}>`); return a >= 0 && b > a ? body.slice(a, b) : null; };
  let part = pick("main") ?? pick("article") ?? body;
  for (let i = 0; i < 3; i++) part = part.replace(/<(header|footer|nav|aside|form)\b[^>]*>(?:(?!<\1\b)[\s\S])*?<\/\1>/gi, " ");
  return text(part);
}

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

/** Same website (www or not): only the client's own images are checked for missing files. */
export const sameSiteHost = (a: string, b: string) => { try { return new URL(a).host.replace(/^www\./, "") === new URL(b).host.replace(/^www\./, ""); } catch { return false; } };

export function extract(html: string) {
  const head = html.slice(0, 200000);
  const title = dec(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1] ?? "");
  const metas = [...head.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]);
  const meta = (name: string) => { const t = metas.find((m) => attr(m, "name")?.toLowerCase() === name); return t ? dec(attr(t, "content") ?? "") : ""; };
  const canonical = (() => { const l = [...head.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).find((t) => attr(t, "rel")?.toLowerCase().split(/\s+/).includes("canonical")); return l ? attr(l, "href") ?? "" : ""; })();
  const imgs = [...html.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
  return {
    title, description: meta("description"), robots: meta("robots").toLowerCase(), canonical,
    h1: [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => dec(text(m[1]))).filter(Boolean),
    imagesTotal: imgs.length, imagesNoAlt: imgs.filter(noAlt).length,
    noAltSrcs: [...new Set(imgs.filter(noAlt).map((t) => imageKey(attr(t, "data-src") || attr(t, "src") || "")).filter(Boolean))],
    words: mainText(html).split(/\s+/).filter(Boolean).length,
    mixed: /\b(?:src|href)\s*=\s*["']http:\/\/(?!schemas\.|www\.w3\.org)/i.test(html),
  };
}

const sameUrl = (a: string, b: string) => { try { const x = new URL(a), y = new URL(b); return x.host.replace(/^www\./, "") === y.host.replace(/^www\./, "") && x.pathname.replace(/\/$/, "") === y.pathname.replace(/\/$/, ""); } catch { return false; } };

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
  // Timeouts, 5xx and access errors are temporary to Google: fix the server, never redirect the page away.
  if (p.status >= 400 || p.status === 0) return [{ kind: "server_error", severity: "high", title: p.status ? `Page returns HTTP ${p.status}` : "Page could not be reached (timeout or connection error)", detail: { status: p.status } }];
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
  if (!e.canonical) out.push({ kind: "missing_canonical", severity: "low", title: "No canonical tag" });
  else if (!sameUrl(e.canonical, p.finalUrl || p.url)) out.push({ kind: "canonical_mismatch", severity: "medium", title: "Canonical points to a different URL", detail: { canonical: e.canonical } });
  if (e.imagesNoAlt > 0) out.push({ kind: "images_no_alt", severity: "low", title: `${e.imagesNoAlt} of ${e.imagesTotal} images have no alt text`, detail: { missing: e.imagesNoAlt, total: e.imagesTotal } });
  // Word count is not a ranking factor; only a page with almost no text is worth a look (it may be broken or rendered by JavaScript).
  if (e.words < 50) out.push({ kind: "thin_content", severity: "high", title: `Page is almost empty (${e.words} words)`, detail: { words: e.words } });
  if (p.url.startsWith("https://") && e.mixed) out.push({ kind: "mixed_content", severity: "medium", title: "HTTPS page loads insecure (http://) resources" });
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

export function robotsIssues(robots: string | null, sitemapFound: boolean, https: boolean): Found[] {
  const out: Found[] = [];
  if (!https) out.push({ kind: "not_https", severity: "high", title: "Website is not served over HTTPS" });
  if (robots === null) out.push({ kind: "robots_missing", severity: "medium", title: "robots.txt is missing" });
  else if (/user-agent:\s*\*[\s\S]*?disallow:\s*\/\s*$/im.test(robots.split(/\n\s*\n/).find((b) => /user-agent:\s*\*/i.test(b)) ?? "")) out.push({ kind: "robots_blocks_all", severity: "high", title: "robots.txt blocks the whole site for all crawlers" });
  if (!sitemapFound) out.push({ kind: "sitemap_missing", severity: "high", title: "No XML sitemap found" });
  return out;
}

export const KIND_ADVICE: Record<string, string> = {
  http_error: "Restore the page or 301-redirect it to the closest relevant page; remove it from the sitemap and internal links.",
  server_error: "Fix the server or hosting problem. Do not redirect: Google treats timeouts and 5xx errors as temporary, and a 301 would move the page's rankings away for good.",
  redirect_chain: "Point the original URL straight to the final URL with one 301 and update internal links.",
  redirect_in_sitemap: "List only final, indexable URLs in the sitemap.",
  noindex: "Remove the noindex directive if the page should rank.",
  missing_title: "Add a unique title of 30-60 characters led by the main keyword.",
  title_long: "Shorten the title to under 60 characters so it is not cut off in results.",
  title_short: "Expand the title to 30-60 characters with the main keyword.",
  missing_meta: "Add a meta description of 120-155 characters that answers the query and invites the click.",
  meta_long: "Shorten the meta description to under 155 characters.",
  missing_h1: "Add one H1 that states the page topic.",
  multiple_h1: "Keep one H1 and turn the others into H2s.",
  missing_canonical: "Add a self-referencing canonical tag.",
  canonical_mismatch: "Make the canonical point to this page unless it is deliberately a duplicate.",
  images_no_alt: "Add short descriptive alt text to meaningful images.",
  theme_images_no_alt: "These images come from the theme (header, footer, sidebar or related-post blocks) and appear on many pages. Set their alt text once: in WordPress, Media Library → open the image → Alternative Text (theme logos: Appearance → Customize → Site Identity); on Shopify, the theme editor or Files. One change fixes every page.",
  thin_content: "Check the page shows its text without JavaScript. If it really has almost nothing, add what buyers need to know, or merge it into a related page.",
  mixed_content: "Change http:// resources to https://.",
  duplicate_title: "Give each page a unique title.",
  duplicate_meta: "Give each page a unique meta description.",
  broken_images: "The image files are gone (deleted or moved). On WordPress, use Replace missing images to upload a new picture once and put it back everywhere; or restore the files from a backup.",
  robots_missing: "Add a robots.txt that allows crawling and lists the sitemap.",
  robots_blocks_all: "Remove 'Disallow: /' for all crawlers.",
  sitemap_missing: "Generate an XML sitemap and submit it to Google and Bing.",
  not_https: "Install an SSL certificate and redirect all HTTP URLs to HTTPS.",
};

export const KIND_LABEL: Record<string, string> = {
  http_error: "Pages not found (404 / 410)", server_error: "Pages down or erroring (5xx / timeouts)", redirect_chain: "Redirect chains", redirect_in_sitemap: "Sitemap lists URLs that redirect",
  noindex: "Pages blocked from search (noindex)", missing_title: "Missing title tag", title_long: "Title too long", title_short: "Title too short",
  missing_meta: "Missing meta description", meta_long: "Meta description too long", missing_h1: "Missing H1 heading", multiple_h1: "More than one H1 heading",
  missing_canonical: "No canonical tag", canonical_mismatch: "Canonical points to a different URL", images_no_alt: "Images without alt text", theme_images_no_alt: "Theme images without alt text (on every page)",
  thin_content: "Pages with almost no text (under 50 words)", mixed_content: "Insecure (http) resources on HTTPS pages", duplicate_title: "Duplicate titles",
  broken_images: "Missing images (file not found)", duplicate_meta: "Duplicate meta descriptions", robots_missing: "robots.txt missing", robots_blocks_all: "robots.txt blocks the whole site",
  sitemap_missing: "No XML sitemap", not_https: "Site not on HTTPS", gsc_no_sitemap: "No sitemap in Search Console", gsc_sitemap_errors: "Sitemap errors in Search Console",
  gsc_not_indexed: "Google: page not indexed", gsc_canonical_differs: "Google chose a different canonical", bing_crawl_issue: "Bing crawl issues",
};
