/**
 * Internal-link opportunities, the same rules for every client: only live pages, each final page once, the keyword map decides
 * the target, and links go only on whole phrases inside normal paragraphs. Pure: no server imports, so it can be unit-tested.
 */
import { decode, movedTo } from "./onpage/verify";
import { sentHome } from "./missing-page-rules";
import { enoughData } from "./seo-number-rules";
import { isArticle, isUtilityPage } from "./seo-safe-rules";
import { sentenceAt } from "./sentence";
import { aboutBan, brandFinder, type BrandFinder } from "./link-topic";

export type PQ = { query: string; page: string; impressions: number; clicks: number; position: number };
export type LinkTarget = { page: string; anchors: string[]; /** The best one; 0 = not known, or seen too little. */ position: number; impressions: number; score: number; level?: "main" | "tracked"; by?: LinkBasis; /** The page's own main keyword. */ main?: string; /** A page that sells, not an article. */ sells?: boolean };
/** Who chose the target: the approved keyword map, the page set in Rankings, or only what Google shows today. */
export type LinkBasis = "map" | "rankings" | "google";
export type LinkIdea = { id: string; source: string; target: string; /** The words as written on the page. */ anchor: string; snippet: string; /** Where the words start in the snippet. */ at: number; by: LinkBasis; sells: boolean; why: string; position: number | null; impressions: number; score: number; /** The words are in an article, not on a product or location page. */ article?: boolean };
/** A phrase that belongs to one page. */
export type Owner = { phrase: string; page: string; main: boolean; by: "map" | "rankings"; sells: boolean };

const pageKey = (u: string) => u.replace(/[?#].*$/, "").replace(/\/+$/, "").replace(/^https?:\/\/(www\.)?/i, "").toLowerCase();
export const samePage = (a: string, b: string) => pageKey(a) === pageKey(b);
const words = (s: string) => s.trim().split(/\s+/).length;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Whole-word, case-insensitive match that tolerates any whitespace between words. */
export const phraseRe = (phrase: string, flags = "i") => new RegExp(`(^|[^\\p{L}\\p{M}\\p{N}])(${phrase.trim().split(/\s+/).map(esc).join("\\s+")})(?=$|[^\\p{L}\\p{M}\\p{N}])`, `${flags}u`);

/** The best position so far. One from under 10 impressions is chance and doesn't count. */
const better = (best: number, r: PQ) => (!enoughData(r.impressions) ? best : best ? Math.min(best, r.position) : r.position);
/**
 * Pages worth pointing links at: Google already shows them for a query at positions 4–30 (links can push them up),
 * with the query as the natural link text. Brand-only queries and single words are skipped.
 */
export function linkTargets(rows: PQ[], brand: string, maxTargets = 25, level: (query: string) => "main" | "tracked" | null = () => null): LinkTarget[] {
  const brandWords = brand.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
  const bestPage = new Map<string, PQ>();
  for (const r of rows) { const b = bestPage.get(r.query); if (!b || r.impressions > b.impressions) bestPage.set(r.query, r); }
  const by = new Map<string, LinkTarget>();
  for (const r of bestPage.values()) {
    const q = r.query.toLowerCase().trim();
    // Target keywords: any page not yet #1 for them gets links, with the keyword as link text, and counts more (main ×3, tracked ×1.5).
    const lv = level(q), weight = lv === "main" ? 3 : lv === "tracked" ? 1.5 : 1;
    if (lv ? r.position < 1.5 || r.position > 50 || r.impressions < 1 : r.position < 4 || r.position > 30 || r.impressions < 20) continue;
    if (words(q) < 2 || words(q) > 6 || q.length < 8 || q.length > 60) continue;
    if (brandWords.length && brandWords.every((w) => q.includes(w))) continue;
    const t = by.get(r.page) ?? { page: r.page, anchors: [], position: 0, impressions: 0, score: 0 };
    if (lv) t.anchors.unshift(q); else if (t.anchors.length < 4) t.anchors.push(q);
    t.anchors = t.anchors.slice(0, 4);
    t.impressions += r.impressions; t.position = better(t.position, r); t.score += r.impressions * (31 - Math.min(r.position, 30)) * weight;
    if (lv && (t.level === undefined || lv === "main")) t.level = lv;
    by.set(r.page, t);
  }
  const rank = (t: LinkTarget) => (t.level === "main" ? 0 : t.level ? 1 : 2);
  return [...by.values()].sort((a, b) => rank(a) - rank(b) || b.score - a.score).slice(0, maxTargets);
}

// ─── Finding whole phrases ──────────────────────────────
/** Words that can follow a phrase without making it a longer name. Anything else ("paper water" + "bottles") means the phrase is only part of one. */
const AFTER = new Set("a an the and or but nor so yet as at by for from in into of off on onto out over per than then through to under until up via vs with within without is are was were be been being isn aren wasn has have had do does did can could will would shall should may might must cannot this that these those it its we you they he she i our your their my if when while where which who whose why how because since although though before after during between among against about across around along near here there today now also too only just even still already always often never usually really not no both either instead rather like unlike such each every any all some more most less comes come lasts last keeps keep stays stay costs cost helps help makes make gives give gets get tastes offers offer uses use needs need means mean works work goes go reduces reduce provides provide contains contain became becomes become looks feels remains".split(" "));
const BREAKS = new Set("p div br h1 h2 h3 h4 h5 h6 ul ol li table thead tbody tr td th section article blockquote figure figcaption hr dl dt dd pre".split(" "));
const NO_LINK = new Set("a h1 h2 h3 h4 h5 h6 table button li figcaption label select blockquote".split(" "));
const VOID = new Set("area base br col embed hr img input link meta source track wbr".split(" "));
const TAG = /<!--[\s\S]*?-->|<(\/?)([a-z][a-z0-9-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi;

type Flat = { text: string; from: number[]; to: number[]; free: boolean[] };
/** The words of some HTML, each character with its place in the HTML and whether a link may go there. A line break marks the end of a block. */
function flatten(html: string): Flat {
  const f: Flat = { text: "", from: [], to: [], free: [] }, open: string[] = [];
  const put = (ch: string, from: number, to: number) => {
    const c = /[^\S\n]/.test(ch) ? " " : ch, last = f.text.at(-1);
    if ((c === " " && (last === " " || last === "\n" || last === undefined)) || (c === "\n" && last === "\n")) return;
    f.text += c; for (let k = 0; k < c.length; k++) { f.from.push(from); f.to.push(to); f.free.push(!open.length); }
  };
  const words = (from: number, to: number) => {
    for (let i = from; i < to;) {
      const e = html[i] === "&" ? /^&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/i.exec(html.slice(i, Math.min(to, i + 12)))?.[0] : null;
      const n = e ? e.length : 1, ch = e ? decode(e) : html[i];
      put(ch === "\n" ? " " : ch, i, i + n); i += n;
    }
  };
  let at = 0;
  for (const m of html.matchAll(TAG)) {
    words(at, m.index); at = m.index + m[0].length;
    const tag = m[2]?.toLowerCase(); if (!tag) continue;
    if (BREAKS.has(tag)) put("\n", m.index, at);
    if (!NO_LINK.has(tag)) continue;
    if (!m[1]) open.push(tag); else { const k = open.lastIndexOf(tag); if (k >= 0) open.splice(k, 1); }
  }
  words(at, html.length);
  return f;
}

type Match = { from: number; to: number; anchor: string; snippet: string; at: number; /** The whole sentence. */ sentence: string };
/** Every place where the phrase stands on its own as plain words. `longer` = longer phrases that have their own page: a match inside one of them is not this phrase. `joined` = words that make another name with the first word ("paper" + "water" box). */
function matches(f: Flat, html: string, phrase: string, longer: string[] = [], joined: Set<string> = new Set(), /** A person chose the words, so they may be part of a longer name. */ chosen = false): Match[] {
  const out: Match[] = [], p = phrase.trim();
  if (!p) return out;
  const covered = longer.flatMap((l) => [...f.text.matchAll(phraseRe(l, "gi"))].map((m) => [m.index + m[1].length, m.index + m[1].length + m[2].length]));
  for (const m of f.text.matchAll(phraseRe(p, "gi"))) {
    const at = m.index + m[1].length, end = at + m[2].length, after = f.text.slice(end, end + 40);
    if (m[2].includes("\n") || covered.some(([a, b]) => a <= at && b >= end)) continue;
    if (f.free.slice(at, end).includes(false)) continue;
    if (/[-‑/_]$/.test(f.text.slice(0, at)) || /^[-‑/_'’][\p{L}\p{N}]/u.test(after)) continue;
    if (!chosen && joined.has(/([\p{L}\p{M}\p{N}]+) $/u.exec(f.text.slice(Math.max(0, at - 40), at))?.[1].toLowerCase() ?? "")) continue;
    const next = /^ ([\p{L}\p{M}\p{N}]+)/u.exec(after)?.[1].toLowerCase();
    if (!chosen && next && !AFTER.has(next) && !/^[a-z]{3,}ed$/.test(next)) continue;
    const from = f.from[at], to = f.to[end - 1];
    if (html.slice(from, to).includes("<")) continue; // the words are split by formatting
    out.push({ from, to, anchor: m[2], ...around(f.text, at, end) });
  }
  return out;
}
/** Only the sentence the words are in, for showing where the link goes. A very long one is cut around the words. */
function around(text: string, at: number, end: number, room = 200): { snippet: string; at: number; sentence: string } {
  const { from, to } = sentenceAt(text, at, end), start = Math.max(from, at - room), stop = Math.min(to, end + room), lead = start > from ? "…" : "";
  return { snippet: `${lead}${text.slice(start, stop).trimEnd()}${stop < to ? "…" : ""}`, at: lead.length + at - start, sentence: text.slice(from, to) };
}

/**
 * Links the phrase where it stands on its own in plain text: never inside a link, heading, table, list or button, or as part of a longer name.
 * With `snippet`, only the place that was shown to the person is linked. Null when it isn't there.
 */
export function linkPhrase(html: string, phrase: string, href: string, snippet?: string, chosen = false): string | null {
  const same = (a: string, b: string) => a.replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim() === b.replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
  const m = matches(flatten(html), html, phrase, [], new Set(), chosen).find((x) => !snippet || same(x.snippet, snippet));
  return m ? `${html.slice(0, m.from)}<a href="${href.replace(/"/g, "&quot;")}">${html.slice(m.from, m.to)}</a>${html.slice(m.to)}` : null;
}

/** Where words a person chose stand in the page's normal paragraphs, or the closest words that do. */
export function findWords(paras: string[], phrase: string): { anchor: string; snippet: string; at: number } | { closest: string | null } {
  const flats = paras.map((html) => ({ html, flat: flatten(html) })), find = (p: string) => flats.flatMap((f) => matches(f.flat, f.html, p, [], new Set(), true))[0];
  const m = find(phrase); if (m) return { anchor: m.anchor, snippet: m.snippet, at: m.at };
  const w = phrase.trim().split(/\s+/);
  const other = find(/s$/i.test(phrase.trim()) ? phrase.trim().slice(0, -1) : `${phrase.trim()}s`); if (other) return { closest: other.anchor };
  for (let n = w.length - 1; n >= 2; n--) for (let k = 0; k + n <= w.length; k++) { const c = find(w.slice(k, k + n).join(" ")); if (c) return { closest: c.anchor }; }
  return { closest: null };
}

// ─── Reading a page ─────────────────────────────────────
export type PageBody = { /** Normal paragraphs, as HTML. */ paras: string[]; /** Links in the page's own content. Menus, footers and product cards don't count. */ links: string[] };
const SKIP = new Set("nav header footer aside form button select figure figcaption table blockquote dialog template li a h1 h2 h3 h4 h5 h6".split(" "));
/** Areas around the content: their links are on every page, so they say nothing about this one. */
const FRAME = new Set("nav header footer aside form dialog template".split(" "));
const FRAME_NAME = /(^|[\s_-])(menu|navbar|navigation|breadcrumbs?|sidebar|comments?|comment-list|site-header|site-footer|location-header|location-footer)(?=$|[\s_-])/i;
const CARD_NAME = /(^|[\s_-])(cards?|teaser|excerpt|related|preview|upsells?|cross-sells|testimonials?|reviews?|swiper|slick|carousel|slider)(?=$|[\s_-])/i;
const MORE = /^(read|continue|learn|know|see|view|show|explore|discover|find|shop|buy|add|order|get)( (more|reading|now|all|details?|product|this|it|out|to cart|a quote|online|options))+\W*$/i;
const plain = (html: string) => decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

/** The page's normal paragraphs and content links. Leaves out headings, tables, lists, quotes, product cards and "Read more" previews. */
export function pageBody(raw: string): PageBody {
  const html = raw.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|noscript|svg|template|iframe)\b[\s\S]*?<\/\1>/gi, " ");
  const root = /<main\b/i.test(html) ? "main" : (html.match(/<article\b/gi) ?? []).length === 1 ? "article" : null;
  type Node = { tag: string; at: number; frame: boolean; skip: boolean; card: boolean; heading: boolean; more: boolean; paras: number; links: number };
  const stack: Node[] = [], paras: string[] = [], links: string[] = [];
  const top = () => stack.at(-1), inside = () => !root || stack.some((n) => n.tag === root);
  const close = (end: number) => {
    const n = stack.pop()!, up = top(), body = html.slice(n.at, end);
    if (/^h[1-6]$/.test(n.tag)) n.heading = true;
    if ((n.tag === "a" || n.tag === "button" || n.tag === "p") && body.length < 600 && MORE.test(plain(body)) && !(n.tag !== "p" && stack.some((x) => x.tag === "p"))) n.more = true;
    if (n.tag === "p" && !n.skip && !n.frame && inside()) { const t = plain(body); if (t.split(" ").length >= 6 && !/(…|\.\.\.|\[…\]|\[\.\.\.\]|read more|continue reading)\W*$/i.test(t)) paras.push(body); }
    // A card holds a name or a "read more" and a line or two; a real section holds more text.
    const own = paras.slice(n.paras), short = own.join("").length < 1500;
    if (!["html", "body", "main", "p"].includes(n.tag) && short && ((n.card && own.length <= 3) || (n.heading && n.more && own.length <= 2))) { paras.length = n.paras; links.length = n.links; n.heading = n.more = false; }
    if (up) { up.heading ||= n.heading; up.more ||= n.more; }
  };
  for (const m of html.matchAll(TAG)) {
    const tag = m[2]?.toLowerCase(), attrs = m[3] ?? ""; if (!tag) continue;
    if (m[1]) { const k = stack.findLastIndex((n) => n.tag === tag); if (k >= 0) while (stack.length > k) close(m.index); continue; }
    if (BREAKS.has(tag) && tag !== "br") { const k = stack.findLastIndex((n) => n.tag === "p"); if (k >= 0) while (stack.length > k) close(m.index); }
    const up = top(), name = [...attrs.matchAll(/\b(?:class|id)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)].map((x) => x[1] ?? x[2]).join(" "), page = tag === "html" || tag === "body" || tag === "main";
    const frame = !!up?.frame || FRAME.has(tag) || (!page && FRAME_NAME.test(name)) || /\brole\s*=\s*["']?(navigation|banner|contentinfo|complementary)\b/i.test(attrs);
    if (tag === "a" && !frame && inside()) { const h = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs); const u = decode(h?.[1] ?? h?.[2] ?? h?.[3] ?? "").trim(); if (u && !u.startsWith("#")) links.push(u); }
    if (VOID.has(tag) || /\/\s*$/.test(attrs) && tag !== "p") continue;
    stack.push({ tag, at: m.index + m[0].length, frame, skip: !!up?.skip || SKIP.has(tag), card: !page && CARD_NAME.test(name), heading: false, more: false, paras: paras.length, links: links.length });
  }
  while (stack.length) close(html.length);
  return { paras, links };
}

// ─── Ideas ──────────────────────────────────────────────
const flatPhrase = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
/** The same keyword in another order or number: "water bottle paper" = "paper water bottles". */
const sameWords = (a: string, b: string) => { const n = (s: string) => flatPhrase(s).split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean).map((w) => (w.length > 3 ? w.replace(/s$/, "") : w)).sort().join(" "); return n(a) === n(b); };
const usable = (q: string) => words(q) >= 2 && words(q) <= 6 && q.length >= 8 && q.length <= 60;

/** Why this page is the target, in plain words. */
export function linkWhy(t: LinkTarget, phrase: string): string {
  if (t.by === "map") return t.main && sameWords(t.main, phrase) ? "Main page for this keyword in your keyword map" : `Your keyword map gives this phrase to this page${t.main ? ` (main keyword “${t.main}”)` : ""}`;
  if (t.by === "rankings") return "The page you set for this keyword in Rankings";
  return `No page in your keyword map has this phrase. Google shows this page for it${t.position ? ` (position ${Math.round(t.position * 10) / 10})` : ""}`;
}

export type SourcePage = { url: string; paras: string[]; links: string[]; /** Its own main keyword, never linked away. */ own?: string | null; article?: boolean; /** Another brand this page is about. */ about?: string | null };
/** Ideas for one source page: targets whose words stand on their own in a paragraph, that its content doesn't link to yet. */
export function ideasForSource(source: SourcePage, targets: LinkTarget[], owners: Owner[] = [], perSource = 3, brands: BrandFinder = brandFinder([])): LinkIdea[] {
  const out: LinkIdea[] = [], flats = source.paras.map((html) => ({ html, flat: flatten(html) })), all = flats.map((f) => f.flat.text.toLowerCase()).join("\n");
  const names = [...owners.map((o) => o.phrase), ...targets.flatMap((t) => t.anchors)].map((n) => n.split(" "));
  for (const t of targets) {
    if (out.length >= perSource) break;
    // A sales page is never linked from a page about another brand, or from a sentence about a ban, a warning or another brand's product.
    if (t.sells && source.about) continue;
    if (samePage(t.page, source.url) || source.links.some((l) => samePage(l, t.page))) continue;
    for (const phrase of t.anchors) {
      if ((source.own && sameWords(phrase, source.own)) || !all.includes(phrase) || out.some((o) => flatPhrase(o.anchor) === phrase)) continue;
      const longer = owners.filter((o) => o.phrase.length > phrase.length && phraseRe(phrase).test(o.phrase) && all.includes(o.phrase)).map((o) => o.phrase);
      const head = phrase.split(" ")[0], joined = new Set(names.flatMap((n) => n.flatMap((w, k) => (n[k + 1] === head && !AFTER.has(w) ? [w] : []))));
      const m = flats.flatMap((f) => matches(f.flat, f.html, phrase, longer, joined)).find((x) => !t.sells || (!aboutBan(x.sentence) && !brands.inSentence(x.sentence, x.anchor)));
      if (!m) continue;
      out.push({ id: hash(`${source.url}|${t.page}`), source: source.url, target: t.page, anchor: m.anchor, snippet: m.snippet, at: m.at, by: t.by ?? "google", sells: !!t.sells, why: linkWhy(t, phrase), position: t.position ? Math.round(t.position * 10) / 10 : null, impressions: t.impressions, score: t.score, article: !!source.article });
      break;
    }
  }
  return out;
}

export type ReadPage = { /** Where the address ends after every forward. */ url: string; status: number; html: string };
export type ScanInput = {
  site: string; brand: string; rows: PQ[];
  /** Live pages from the sitemap, so articles Google barely shows are checked too. */
  pages: string[];
  /** Phrases with a page of their own, most trusted first. */
  owners: Owner[];
  ownKeyword?: (page: string) => string | null;
  level?: (query: string) => "main" | "tracked" | null;
  /** Names of other brands the Hub knows, and a check for the client's competitors. */
  otherBrands?: string[]; rival?: (text: string) => boolean;
  read: (url: string) => Promise<ReadPage>;
  maxSources?: number; maxReads?: number; deadline?: number; now?: () => number;
};
export type ScanResult = { items: LinkIdea[]; checked: number; /** Addresses left out because they forward to another page. */ forwarded: number; /** Left out because the page is gone or didn't open. */ gone: number };
type Facts = { body: PageBody; noindex: boolean; title: string; article: boolean };
type Live = Facts & { url: string; moved: boolean };
/** Pages for a trade or a place ("paper-bottle-distributor-in-delhi") read like articles by their length, but they are not. */
const TRADE = /(^|-)(distributors?|dealers?|suppliers?|manufacturers?|wholesalers?|exporters?|franchise)(-|$)/;
function articlePage(url: string, html: string) {
  const slug = url.replace(/[?#].*$/, "").replace(/\/+$/, "").split("/").pop()!.toLowerCase();
  if (TRADE.test(slug) && !/^(how|why|what|when|is|are|can)-/.test(slug)) return false;
  if (isArticle(url)) return true;
  // Post pages say so in the page code, whatever their address is.
  return /<body\b[^>]*\bclass\s*=\s*["'][^"']*\b(single-post|post-template)/i.test(html) || /<meta\b[^>]*article:published_time/i.test(html) || /"@type"\s*:\s*"(BlogPosting|NewsArticle)"/.test(html);
}

/** Reads the site and returns the links worth adding. Every address is followed first: a forwarded one is never a source or a target. */
export async function findLinks(i: ScanInput): Promise<ScanResult> {
  const { maxSources = 60, maxReads = 220, deadline = Infinity, now = Date.now, level = () => null } = i;
  const known = new Map<string, Live | null>(), bodies = new Map<string, Facts>();
  const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };
  const onSite = (u: string) => !i.site || host(u) === host(i.site);
  async function open(url: string): Promise<Live | null> {
    let at = url, page: ReadPage | null = null;
    for (let hop = 0; hop < 3; hop++) {
      page = await i.read(at).catch(() => null);
      if (!page || page.status < 200 || page.status >= 300) return null;
      // Some sites forward with a tag on the page instead of a server redirect.
      const tag = /<meta\b[^>]*http-equiv\s*=\s*["']?refresh\b[^>]*>/i.exec(page.html.slice(0, 20_000))?.[0], to = tag && /content\s*=\s*["']?\s*[0-5](?:\.\d+)?\s*[;,]\s*url\s*=\s*['"]?([^"'>\s]+)/i.exec(tag)?.[1];
      if (!to) break;
      try { const next = new URL(decode(to), page.url).toString(); if (samePage(next, page.url)) break; at = next; } catch { break; }
      if (hop === 2) return null;
    }
    const final = movedTo(url, page!.url);
    if (final && (sentHome(url, final) || !onSite(final))) return null;
    const live = final ?? url, key = pageKey(live);
    if (!bodies.has(key)) {
      const body = pageBody(page!.html);
      const heads = [/<title[^>]*>([\s\S]*?)<\/title>/i, /<h1\b[^>]*>([\s\S]*?)<\/h1>/i].map((re) => plain(re.exec(page!.html)?.[1] ?? "")).join(" \n ");
      bodies.set(key, { title: heads, article: articlePage(live, page!.html), noindex: (page!.html.match(/<meta\b[^>]*>/gi) ?? []).some((t) => /\bname\s*=\s*["']?(robots|googlebot)\b/i.test(t) && /noindex/i.test(t)), body: { paras: body.paras, links: body.links.map((l) => { try { return new URL(l, page!.url).toString(); } catch { return l; } }) } });
    }
    return { url: live, moved: !!final, ...bodies.get(key)! };
  }
  /** Follows addresses a few at a time; each address is read once. */
  async function follow(urls: string[], enough: () => boolean = () => false, most = maxReads) {
    const todo = [...new Map(urls.map((u) => [pageKey(u), u])).values()].filter((u) => !known.has(pageKey(u)));
    for (let k = 0; k < todo.length; k += 6) {
      if (enough() || known.size >= most || now() > deadline) break;
      await Promise.all(todo.slice(k, k + 6).map(async (u) => known.set(pageKey(u), await open(u))));
    }
  }
  const liveUrl = (u: string) => known.get(pageKey(u))?.url ?? null;

  // Pages to read: the most seen in Google first, then the rest of the sitemap with articles first.
  const seen = new Map<string, number>(); for (const r of i.rows) seen.set(r.page, (seen.get(r.page) ?? 0) + r.impressions);
  const readable = (u: string) => onSite(u) && !isUtilityPage(u) && !/\.(pdf|jpe?g|png|webp|gif|svg|xml)$/i.test(u.replace(/[?#].*$/, ""));
  const queue = [...[...seen].sort((a, b) => b[1] - a[1]).map(([p]) => p), ...[...i.pages].sort((a, b) => Number(isArticle(b)) - Number(isArticle(a)))].filter(readable);
  // Pages that own a phrase come first: without them there is no target to point at.
  await follow(i.owners.map((o) => o.page));
  const from = () => { const m = new Map<string, Live>(); for (const u of queue) { const l = known.get(pageKey(u)); if (l) m.set(pageKey(l.url), l); } return m; };
  await follow(queue, () => from().size >= maxSources);

  // One owner per phrase, always as its final page. A phrase whose page is gone belongs to nobody and is not linked elsewhere.
  const owners: Owner[] = [], taken = new Set<string>();
  for (const o of i.owners) { const phrase = flatPhrase(o.phrase); if (taken.has(phrase)) continue; taken.add(phrase); const l = known.get(pageKey(o.page)); if (l && !l.noindex) owners.push({ ...o, phrase, page: l.url, sells: o.sells && !isArticle(l.url) }); }
  const rows = i.rows.map((r) => ({ ...r, page: liveUrl(r.page) ?? r.page })), byQuery = new Map<string, PQ>();
  for (const r of rows) { const q = flatPhrase(r.query), b = byQuery.get(q); if (!b || r.impressions > b.impressions) byQuery.set(q, r); }
  const targets = new Map<string, LinkTarget>();
  for (const o of [...owners].sort((a, b) => Number(b.main) - Number(a.main) || words(b.phrase) - words(a.phrase))) {
    const key = pageKey(o.page), t = targets.get(key) ?? { page: o.page, anchors: [], position: 0, impressions: 0, score: 0, by: o.by, sells: false };
    if (o.main && !t.main) t.main = o.phrase;
    t.sells ||= o.sells;
    if (usable(o.phrase)) t.anchors.push(o.phrase);
    const r = byQuery.get(o.phrase); if (r && samePage(r.page, o.page)) { t.impressions += r.impressions; t.position = better(t.position, r); }
    t.score = t.impressions; targets.set(key, t);
  }
  const free = linkTargets(rows.filter((r) => !taken.has(flatPhrase(r.query)) && readable(r.page)), i.brand, 25, level);
  await follow(free.map((t) => t.page));
  for (const t of free) { const l = known.get(pageKey(t.page)); if (!l || l.noindex || targets.has(pageKey(l.url))) continue; targets.set(pageKey(l.url), { ...t, page: l.url, by: "google", sells: !isArticle(l.url) }); }
  const rank = (t: { by?: LinkBasis; sells?: boolean }) => (t.by === "google" ? 2 : 0) + (t.sells ? 0 : 1);
  const order = [...targets.values()].filter((t) => t.anchors.length).sort((a, b) => rank(a) - rank(b) || Number(b.level === "main") - Number(a.level === "main") || b.score - a.score);

  // A page's own keyword: the map's, else the search Google shows it for most.
  const top = new Map<string, PQ>(); for (const r of rows) { const k = pageKey(r.page), b = top.get(k); if (!b || r.impressions > b.impressions) top.set(k, r); }
  const sources = [...from().values()].slice(0, maxSources), tried = [...known.values()];
  const brands = brandFinder([i.brand, host(i.site).split(".")[0]], [...owners.map((o) => o.phrase), ...owners.map((o) => o.page.replace(/\/+$/, "").split("/").pop()!)], i.otherBrands, i.rival);
  const ideas = (s: Live) => {
    const key = pageKey(s.url), own = targets.get(key)?.main ?? i.ownKeyword?.(s.url) ?? top.get(key)?.query ?? null;
    return ideasForSource({ url: s.url, paras: s.body.paras, links: s.body.links.map((l) => liveUrl(l) ?? l), own, article: s.article, about: brands.ofPage(s.url, s.title) }, order, owners, 3, brands);
  };
  // A page may already link to the target through an old address, so its own links are followed before an idea is kept.
  const hits = sources.filter((s) => ideas(s).length);
  await follow(hits.flatMap((s) => s.body.links).filter((l) => /^https?:/i.test(l) && readable(l)), undefined, maxReads + 100);
  const items = hits.flatMap(ideas);
  // Articles first, then links the keyword map backs, then links to pages that sell.
  return { items: items.sort((a, b) => Number(!!b.article) - Number(!!a.article) || rank(a) - rank(b) || b.score - a.score).slice(0, 60), checked: sources.length, forwarded: tried.filter((l) => l?.moved).length, gone: tried.filter((l) => !l).length };
}

/** Ideas grouped by the page they link to, best first, so one tick can take a whole group. */
export function byTarget(items: LinkIdea[]): { target: string; sells: boolean; items: LinkIdea[] }[] {
  const m = new Map<string, LinkIdea[]>();
  for (const i of items) m.set(pageKey(i.target), [...(m.get(pageKey(i.target)) ?? []), i]);
  return [...m.values()].map((list) => ({ target: list[0].target, sells: list.some((i) => i.sells), items: list }));
}

function hash(s: string) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
