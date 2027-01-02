/** Product pages: what Google shows of a product, what is wrong with it, and where its new texts stand. Pure: no server imports, so it can be unit-tested. */
import { fieldName, stateOf, whenOf, type HistoryChange, type State } from "./change-history-rules";
import { titleChangeBlock } from "./ctr-helpers";
import { prettyDate, indiaDay } from "./dates";
import { num, plural } from "./format";
import { liveAt } from "./onpage/live-rules";
import { decode, imageKey } from "./onpage/verify";
import { freezeBlock, pageKeyOf, type FreezeRow } from "./seo-safe-rules";

export type ProductImage = { src: string; alt: string };
export type ProductPage = { url: string; title: string; meta: string; h1: string; images: ProductImage[]; /** The picture the page names as its own. */ main?: string; /** Pictures that are only decoration: they need no text. */ decorative?: string[] };
/** A product as it was read last. */
export type ProductRow = ProductPage & {
  readAt: string; /** What people find it with, the most frequent first. */ queries: string[];
  /** The last time it didn't open although it had been read before. */
  missedAt?: string;
  /** Why there is nothing to improve: it didn't open, leads to another page or is hidden from Google. */
  shut?: string;
  /** The last try to write for it, when something couldn't be written. */
  tried?: { at: string; why: string };
};

/** Product pages in a sitemap: Shopify /products/handle, WooCommerce /product/slug. */
export function productUrls(urls: string[]): string[] {
  const out = new Map<string, string>();
  for (const u of urls) {
    let x: URL;
    try { x = new URL(u); } catch { continue; }
    const m = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:collections\/[^/]+\/)?(products?)\/([^/]+)\/?$/i.exec(x.pathname);
    if (!m) continue;
    const clean = `${x.origin}/${m[1].toLowerCase()}/${m[2]}${m[1].toLowerCase() === "product" ? "/" : ""}`;
    out.set(clean.toLowerCase(), clean);
  }
  return [...out.values()];
}
/** One product under every address that leads to it: a collection, a variant or a language folder in front. */
export const productKey = (u: string) => (productUrls([u])[0] ?? u).replace(/[?#].*$/, "").replace(/\/+$/, "").replace(/^https?:\/\/(www\.)?/i, "").toLowerCase();

const attr = (tag: string, name: string) => { const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(tag); return m ? (m[2] ?? m[3] ?? "") : null; };
const plain = (s: string) => decode(s.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

/** One picture in every size a shop prints it in. */
export const picture = (src: string) => src.replace(/^https?:/, "").replace(/[?#].*$/, "").replace(/_(\d+x\d*|\d*x\d+)(?=\.)/, "").replace(/-\d+x\d+(?=\.[a-z0-9]+$)/i, "");
/** Not a picture of the product: an icon, a logo, a payment sign or an invisible counter. Whole words, so "silicone" is no icon. */
const SIGN = /\.svg(\?|$)|(^|[/_.\s-])(logos?|icons?|sprites?|badges?|payments?)(?=[/_.\s\d-]|$)|\/flags?\/|(^|\/)(pixel|spacer|blank|transparent)\.(gif|png)/i;

/** Title, meta description, H1 and product images (logos, icons and tracking pixels skipped). */
export function readProduct(url: string, html: string): ProductPage {
  const head = html.split(/<\/head>/i)[0], tags = [...head.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]);
  const tag = (by: string, name: string) => { const t = tags.find((x) => (attr(x, by) ?? "").toLowerCase() === name); return t ? plain(attr(t, "content") ?? "") : ""; };
  const at = (src: string) => { try { return new URL(decode(src), url).toString(); } catch { return src; } }, main = tag("property", "og:image");
  const body = html.replace(/<(header|footer|nav|script|style|noscript)\b[\s\S]*?<\/\1>/gi, " ");
  const seen = new Set<string>(), images: ProductImage[] = [];
  for (const [t] of body.matchAll(/<img\b[^>]*>/gi)) {
    // A picture that loads later holds its real address in data-src.
    const src = at(attr(t, "data-src") || attr(t, "src") || ""), k = picture(src);
    if (!src || src === url || src.startsWith("data:") || SIGN.test(src) || attr(t, "width") === "1" || seen.has(k)) continue;
    seen.add(k);
    images.push({ src, alt: plain(attr(t, "alt") ?? "") });
    if (images.length >= 8) break;
  }
  return { url, title: plain(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1] ?? ""), meta: tag("name", "description"), h1: plain(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1] ?? ""), images, ...(main ? { main: at(main) } : {}) };
}

// ─── What is wrong with it ──────────────────────────────
export type Part = "title" | "meta" | "alt";
/** `kind`: the names of Site problems, so one rule decides there and here whether a page is better left alone. `images`: the pictures without a text. */
export type Problem = { part: Part; kind: string; text: string; images?: string[] };

const path = (u: string) => { try { return decodeURIComponent(new URL(u).pathname); } catch { return u; } };
/** The shop's name as the theme prints it after the product's own title, such as " – Shop". It may be cut off in Google without harm. */
export function shopEnding(titles: string[]): string {
  const n = new Map<string, number>();
  for (const t of titles) { const m = /\s[|–—·•-]\s[^|–—·•]{2,60}$/.exec(t); if (m) n.set(m[0], (n.get(m[0]) ?? 0) + 1); }
  const [end, k] = [...n].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
  return k >= 3 && k >= titles.length * 0.4 ? end : "";
}
const bare = (title: string, end: string) => (end && title.endsWith(end) ? title.slice(0, -end.length).trim() : title);
/** What a person calls it. */
export const productName = (p: Pick<ProductPage, "h1" | "title" | "url">, end = "") => p.h1 || bare(p.title, end) || path(p.url);

/** What is wrong with each product's listing in Google, in plain words, by address. Best with all products: some problems only show next to the others. */
export function findProblems(rows: ProductPage[]): Map<string, Problem[]> {
  const end = shopEnding(rows.map((r) => r.title)), group = (of: (r: ProductPage) => string[]) => { const m = new Map<string, ProductPage[]>(); for (const r of rows) for (const k of new Set(of(r))) if (k) m.set(k, [...(m.get(k) ?? []), r]); return m; };
  const same = { title: group((r) => [bare(r.title, end).toLowerCase()]), meta: group((r) => [r.meta.toLowerCase()]) };
  const bareOnes = (r: ProductPage) => r.images.filter((i) => !i.alt && !r.decorative?.includes(picture(i.src))), mains = group((r) => (r.main ? [picture(r.main)] : [])), unnamed = group((r) => bareOnes(r).map((i) => picture(i.src)));
  return new Map(rows.map((p) => {
    const out: Problem[] = [], t = bare(p.title, end), add = (part: Part, kind: string, text: string) => out.push({ part, kind, text });
    const twin = (k: "title" | "meta") => { const list = (same[k].get((k === "title" ? t : p.meta).toLowerCase()) ?? []).filter((r) => r.url !== p.url); return !list.length ? null : list.length > 1 ? `as ${num(list.length)} other products` : `as “${productName(list[0], end)}”`; };
    const sameTitle = twin("title"), sameMeta = twin("meta");
    if (!p.title) add("title", "missing_title", "No title");
    else if (t.length > 65) add("title", "title_long", `Title of ${t.length} characters: Google cuts it off`);
    else if (p.title.length < 25) add("title", "title_short", "Title very short");
    if (sameTitle) add("title", "duplicate_title", `Same title ${sameTitle}`);
    if (!p.meta) add("meta", "missing_meta", "No description");
    else if (p.meta.length < 70) add("meta", "meta_short", "Description very short");
    else if (p.meta.length > 165) add("meta", "meta_long", `Description of ${p.meta.length} characters: Google cuts it off`);
    if (sameMeta) add("meta", "duplicate_meta", `Same description ${sameMeta}`);
    // A picture of another product ("you may also like") or one on several product pages is not this product's to describe.
    const own = bareOnes(p).filter((i) => { const k = picture(i.src); return (!!p.main && k === picture(p.main)) || ((mains.get(k) ?? []).every((r) => r.url === p.url) && unnamed.get(k)!.length === 1); });
    if (own.length) out.push(imageProblem(own.map((i) => i.src)));
    return [p.url, out] as const;
  }));
}
const imageProblem = (images: string[]): Problem => ({ part: "alt", kind: "images_no_alt", text: `${num(images.length)} ${plural(images.length, "image")} without a text`, images });
export const productIssues = (p: ProductPage, all: ProductPage[]): string[] => (findProblems(all.includes(p) ? all : [p, ...all]).get(p.url) ?? []).map((x) => x.text);

/** What would still be wrong with a new text: the same problem again, or another product says the same. */
export function stillWrong(rows: ProductPage[], url: string, part: "title" | "meta", text: string): string | null {
  const p = findProblems(rows.map((r) => (r.url === url ? { ...r, [part]: text } : r))).get(url)?.find((x) => x.part === part);
  return p ? small(p.text) : null;
}

// ─── A text that fits ───────────────────────────────────
/** The most a new text may have. */
export const FITS = { title: 65, meta: 160 } as const;
const LOOSE_END = /[\s,;:|–—·&+/-]+$|\s(?:and|or|for|with|of|in|on|at|to|the|a|an|by|from|your|our)$/i;
const tidy = (s: string) => { let t = s.trim(); for (let was = ""; was !== t; ) { was = t; t = t.replace(LOOSE_END, "").trim(); } return t; };
const atWord = (s: string, max: number) => (s.length <= max ? s : tidy(s.slice(0, max + 1).replace(/\s+\S*$/, "")));
/** Without the shop's name at the end, where the theme prints it anyway. */
export const withoutEnding = (title: string, end: string) => { const shop = end.replace(/^\s\S\s/, "").toLowerCase(), m = /^(.+)\s[|–—·•-]\s([^|–—·•]+)$/.exec(title); return shop && m && m[2].trim().toLowerCase() === shop ? m[1].trim() : title; };
/** A title Google shows in full. The shop's name at the end goes first, then whole words. */
export function fitTitle(raw: string, max: number = FITS.title): string {
  let t = raw.replace(/\s+/g, " ").trim();
  for (let m = null; t.length > max && (m = /^(.{30,})\s[|–—·•-]\s[^|–—·•]+$/.exec(t)); ) t = m[1].trim();
  return atWord(t, max);
}
/** A description Google shows in full: whole sentences where possible, never half a word. */
export function fitMeta(raw: string, max: number = FITS.meta): string {
  const t = raw.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const end = Math.max(...[". ", "! ", "? "].map((x) => t.slice(0, max + 1).lastIndexOf(x)));
  return end >= 70 ? t.slice(0, end + 1) : `${atWord(t, max - 1)}…`;
}

// ─── Where each product stands ──────────────────────────
/** In Google, the last 28 complete days. */
export type Seen = { impressions: number; clicks: number; position: number | null };
export type Sent = { state: State | "draft"; at: Date; changes: HistoryChange[] };
export type Product = {
  row: ProductRow; name: string; /** Null: unknown, which is not 0. */ seen: Seen | null;
  group: "fix" | "way" | "fine" | "shut";
  /** What a new text can solve now. */
  open: Problem[];
  /** The same, plus what a text that is already on its way solves. */
  problems: Problem[];
  /** Its texts that wait, are on their way, went live in the last four weeks or never showed on the page. */
  sent: Sent[];
  /** The page changed lately, so its title and description are left alone until the result can be read. */
  wait: string | null;
  /** Somebody said no to the last text, or none could be written. */
  note: string | null;
  /** So it isn't offered by itself again yet: a person ticks it. */
  rest: boolean;
};
const DAY = 864e5;
/** How long a "no" counts, how long a failed try rests, and how long a live text is shown as new. */
const REST = { no: 90, tried: 28, live: 28 };
/** On its way to the website, or waiting for somebody. */
const ON_WAY = ["draft", "failed", "approved", "queued", "manual"];
export const isOnWay = (c: Pick<HistoryChange, "status">) => ON_WAY.includes(c.status);
const spotOf = (c: Pick<HistoryChange, "url" | "field" | "target">) => `${productKey(c.url)}|${c.field}${c.field === "alt" ? `|${imageKey(c.target.src ?? "")}` : ""}`;
const day = (d: Date) => prettyDate(indiaDay(d)), small = (t: string) => (/^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t);

/** Every product that was read, with what became of its earlier texts. `seen`: null while Google's figures are unknown. `frozen`: by page. */
export function productList(rows: ProductRow[], changes: HistoryChange[], frozen: Map<string, FreezeRow>, seen: Map<string, Seen> | null, now = Date.now()): Product[] {
  const open = rows.filter((r) => !r.shut), found = findProblems(open), end = shopEnding(open.map((r) => r.title)), today = indiaDay(new Date(now)), spots = new Map<string, HistoryChange[]>(), byPage = new Map<string, HistoryChange[]>();
  for (const c of [...changes].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())) {
    spots.set(spotOf(c), [...(spots.get(spotOf(c)) ?? []), c]);
    byPage.set(productKey(c.url), [...(byPage.get(productKey(c.url)) ?? []), c]);
  }
  return rows.map((row): Product => {
    const k = productKey(row.url), read = Date.parse(row.readAt), stat = seen ? seen.get(k) ?? { impressions: 0, clicks: 0, position: null } : null, base = { row, name: productName(row, end), seen: stat };
    const at = (part: Part, src = "") => spots.get(`${k}|${part}${part === "alt" ? `|${imageKey(src)}` : ""}`) ?? [];
    /** Its newest text: still on the way, already on the website since the page was read, or a "no". */
    const stand = (list: HistoryChange[]) => { const c = list[0], live = list.find((x) => x.status === "live" || x.status === "verified"); return !c ? "none" : isOnWay(c) ? "way" : live && (live.status === "live" || (liveAt(live)?.getTime() ?? 0) > read) ? "fixed" : c.status === "rejected" || c.status === "rolled_back" ? "no" : "none"; };
    const problems: Problem[] = [], todo: Problem[] = [], no: HistoryChange[] = [], unseen = new Set<string>(); let wait: string | null = null;
    for (const p of row.shut ? [] : found.get(row.url) ?? []) {
      // Rewriting for length alone could cost a page the clicks it already gets.
      if (p.part !== "alt" && titleChangeBlock(p.kind, { recentlyChanged: false, clicks: stat?.clicks ?? 0 })) continue;
      for (const c of p.part === "alt" ? p.images!.flatMap((src) => at("alt", src)) : at(p.part)) if (c.status === "live") unseen.add(c.id);
      if (p.part === "alt") {
        const by = (w: string) => p.images!.filter((src) => stand(at("alt", src)) === w), left = [...by("none"), ...by("no")], all = [...left, ...by("way")];
        if (all.length) problems.push(imageProblem(all));
        if (left.length) { todo.push(imageProblem(left)); no.push(...by("no").map((src) => at("alt", src)[0])); }
        continue;
      }
      const list = at(p.part), s = stand(list), held = s === "none" || s === "no" ? freezeBlock(frozen.get(pageKeyOf(row.url)), p.part, row[p.part], today) : null;
      if (held) wait = held;
      if (held || s === "fixed") continue;
      problems.push(p);
      if (s === "way") continue;
      todo.push(p);
      if (s === "no" && !no.includes(list[0])) no.push(list[0]);
    }
    const sent = new Map<Sent["state"], Sent>();
    for (const c of byPage.get(k) ?? []) {
      const live = c.status === "live" || c.status === "verified", newest = spots.get(spotOf(c))!.find((x) => x.status === "live" || x.status === "verified") === c;
      if (!isOnWay(c) && !(live && newest && (unseen.has(c.id) || now - (liveAt(c)?.getTime() ?? 0) < REST.live * DAY))) continue;
      const state = c.status === "draft" ? "draft" : stateOf(c, false, now), when = state === "draft" ? c.createdAt : whenOf(c, state), s = sent.get(state);
      if (!s) sent.set(state, { state, at: when, changes: [c] }); else { s.changes.push(c); if (when > s.at) s.at = when; }
    }
    if (row.shut) return { ...base, group: "shut", open: [], problems: [], sent: [...sent.values()], wait: null, note: null, rest: true };
    const tried = row.tried && now - Date.parse(row.tried.at) < REST.tried * DAY ? row.tried : null, last = no.map((c) => ({ c, at: whenOf(c, stateOf(c)) })).sort((a, b) => b.at.getTime() - a.at.getTime())[0];
    const note = !todo.length ? null : last ? `The last ${small(fieldName(last.c.field))} was ${last.c.status === "rejected" ? "rejected" : "rolled back"} on ${day(last.at)}.` : tried ? `Last try on ${day(new Date(tried.at))}: ${tried.why}` : null;
    return { ...base, group: todo.length ? "fix" : sent.size || wait ? "way" : "fine", open: todo, problems, sent: [...sent.values()], wait, note, rest: !!tried || (!!last && now - last.at.getTime() < REST.no * DAY) };
  }).sort((a, b) => Number(a.rest) - Number(b.rest) || (b.seen?.impressions ?? 0) - (a.seen?.impressions ?? 0) || b.open.length - a.open.length || a.name.localeCompare(b.name, "en", { numeric: true }));
}
export const inGroup = (list: Product[], g: Product["group"]) => list.filter((p) => p.group === g);
/** What the Hub may offer by itself: nobody said no to it lately. */
export const offered = (list: Product[]) => list.filter((p) => p.group === "fix" && !p.rest);

// ─── In words ───────────────────────────────────────────
/** How many people saw it. Nothing when Google's figures are unknown. */
export const seenText = (s: Seen | null) => (!s ? null : !s.impressions ? "Not seen in Google in the last 4 weeks" : `Seen ${s.impressions === 1 ? "once" : `${num(s.impressions)} times`} in Google in 4 weeks, ${num(s.clicks)} ${plural(s.clicks, "click")}`);
/** What a reading found, with the numbers of the list. */
export const readText = (read: number, list: Product[], unread: number) => `Read ${num(read)} product ${plural(read, "page")}. ${num(inGroup(list, "fix").length)} ${plural(inGroup(list, "fix").length, "product")} to improve.${unread ? ` ${num(unread)} ${unread === 1 ? "is" : "are"} still to be read.` : ""}`;

/** The most one click writes for. */
export const AT_ONCE = 15;
/** `made`: drafts. `products`: how many got at least one. `left`: the ones that got less than they needed, and why. */
export type WriteResult = { made: number; products: number; left: { url: string; name: string; why: string }[] };
/** What came of it. `over`: ticked products beyond the limit of one click. */
export function writtenText(r: WriteResult, over = 0): { ok?: string; error?: string } {
  const why = r.left.slice(0, 3).map((x) => `${x.name}: ${x.why}`).join(" "), more = r.left.length > 3 ? ` ${num(r.left.length - 3)} more: see the list.` : "", rest = over ? ` ${num(over)} ticked ${plural(over, "product")} ${over === 1 ? "is" : "are"} left for the next time.` : "";
  return r.made ? { ok: `New texts for ${num(r.products)} ${plural(r.products, "product")} wait for approval.${rest}${why ? ` Not everything could be written. ${why}${more}` : ""}` } : { error: `No new text was written. ${why}${more}${rest}` };
}
