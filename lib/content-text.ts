/**
 * The page's own content, for word counts and page analysis. Pure, no server imports.
 *
 * Themes differ: some put the post in <main>, some in <article>, page builders in a div such as .entry-content or
 * .elementor-widget-theme-post-content, and some put only a shared block in <main>. Taking the first <main> made
 * 29 of 30 blog posts on one site read the same 78 words. So every likely content block is measured and the
 * largest wins; if even that is a small part of the page's text, the page's text (without header, footer, menus,
 * sidebars and forms) is used instead.
 */

const CONTENT_CLASS = /\b(entry-content|post-content|wp-block-post-content|elementor-widget-theme-post-content|single-content|article-content|blog-content|post-body|td-post-content|content-area|page-content)\b/i;
const strip = (html: string) => html.replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, " ");
const toText = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim();
export const countWords = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** Removes header, footer, menus, sidebars and forms (innermost first, a few rounds for nesting). */
export function withoutChrome(html: string) {
  let part = html;
  for (let i = 0; i < 3; i++) part = part.replace(/<(header|footer|nav|aside|form)\b[^>]*>(?:(?!<\1\b)[\s\S])*?<\/\1>/gi, " ");
  return part;
}

/** First opening tag to last closing tag (the old rule, kept as one candidate). */
function span(body: string, tag: string) {
  const a = body.search(new RegExp(`<${tag}\\b`, "i")), b = body.toLowerCase().lastIndexOf(`</${tag}>`);
  return a >= 0 && b > a ? body.slice(a, b) : null;
}

/** The whole element that opens at `start`, matching nested tags of the same name. */
export function element(html: string, start: number): string {
  const name = /^<([a-z][a-z0-9-]*)/i.exec(html.slice(start, start + 40))?.[1]?.toLowerCase();
  if (!name) return "";
  const re = new RegExp(`<(/?)${name}\\b[^>]*>`, "gi");
  re.lastIndex = start;
  let depth = 0;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    if (m[0].endsWith("/>")) continue;
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.slice(start, m.index + m[0].length);
  }
  return html.slice(start);
}

/** Elements whose class names mark the main content (WordPress themes and page builders). */
function contentBlocks(body: string): string[] {
  const out: string[] = [];
  for (const m of body.matchAll(/<(div|section|article|main)\b[^>]*\bclass\s*=\s*["']([^"']*)["'][^>]*>/gi)) {
    if (!CONTENT_CLASS.test(m[2])) continue;
    out.push(element(body, m.index!));
    if (out.length >= 20) break;
  }
  return out;
}

export type ContentSource = "content" | "main" | "article" | "page";
/** The HTML of the page's main content, with header, footer, menus, sidebars and forms removed. */
export function contentPart(html: string): { html: string; source: ContentSource } {
  const body = strip(html);
  const cands: { html: string; source: ContentSource; words: number }[] = [];
  const add = (h: string | null, source: ContentSource) => { if (h) { const c = withoutChrome(h); cands.push({ html: c, source, words: countWords(toText(c)) }); } };
  for (const b of contentBlocks(body)) add(b, "content");
  add(span(body, "main"), "main");
  add(span(body, "article"), "article");
  const pageHtml = withoutChrome(body), page = { html: pageHtml, source: "page" as const, words: countWords(toText(pageHtml)) };
  const best = cands.sort((a, b) => b.words - a.words)[0];
  if (!best) return { html: page.html, source: "page" };
  // The best block is a small slice of a page with plenty of text: it is template text, not the content.
  if (page.words >= 300 && best.words < page.words * 0.3) return { html: page.html, source: "page" };
  return { html: best.html, source: best.source };
}

/** Short fingerprint of a text, to spot the same template text on many pages. */
export function textHash(text: string) {
  let h = 0x811c9dc5;
  const s = text.toLowerCase();
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export function contentText(html: string): { text: string; words: number; hash: string; source: ContentSource } {
  const p = contentPart(html), text = toText(p.html);
  return { text, words: countWords(text), hash: textHash(text), source: p.source };
}

/**
 * Pages whose counted text is the same as on 2+ other pages of the site (same fingerprint and word count): the
 * count came from a shared template, so it says nothing about the page. Pages checked before fingerprints were kept
 * count as the same when 5+ of them have exactly the same word count. Returns their addresses.
 */
export function templateCounted(rows: { url: string; words: number; hash?: string | null }[], min = 3): Set<string> {
  const by = new Map<string, string[]>();
  for (const r of rows) { if (r.words <= 0) continue; const k = r.hash ? `${r.hash}:${r.words}` : `n:${r.words}`; by.set(k, [...(by.get(k) ?? []), r.url]); }
  return new Set([...by.entries()].filter(([k, u]) => u.length >= (k.startsWith("n:") ? Math.max(min, 5) : min)).flatMap(([, u]) => u));
}
