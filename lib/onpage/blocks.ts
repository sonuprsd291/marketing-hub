/**
 * Content refresh by text block. The DBS SEO Connector plugin (1.3+) lists a page's headings, paragraphs and
 * list items; the AI rewrites the words inside some of them; the plugin swaps only that text, so images,
 * buttons, columns and styles stay exactly as designed. Pure: no server imports.
 */
import { decode, norm } from "./verify";

export type BlockKind = "heading" | "paragraph" | "item" | "text";
export type PageBlock = { id: string; kind: BlockKind; level?: number; html: string; text: string };
export type PageStructure = { object: string; id?: number; front: boolean; title?: string; builder: string; editable: boolean; reason: string; hash: string; blocks: PageBlock[]; kept: number; canInsert?: boolean };
export type PageType = "home" | "article" | "product" | "page";
export type BlockEdit = { id: string; kind: BlockKind; level?: number; before: string; html: string; why?: string };
export type SectionItem = { kind: "heading" | "paragraph"; level?: number; html: string };
export type BlocksPlan = { mode: "blocks"; hash: string; builder: string; pageType: PageType; kept: number; total: number; edits: BlockEdit[]; insert?: { after: string; afterText: string; items: SectionItem[] } };

export const PAGE_TYPE_LABEL: Record<PageType, string> = { home: "Home page", article: "Blog article", product: "Product page", page: "Page" };
export const BUILDER_LABEL: Record<string, string> = { gutenberg: "WordPress blocks", classic: "Classic editor", elementor: "Elementor" };
export const BLOCK_LABEL: Record<BlockKind, string> = { heading: "Heading", paragraph: "Paragraph", item: "List item", text: "Text" };

export function pageTypeOf(s: Pick<PageStructure, "object" | "front">, url: string): PageType {
  let path = "/";
  try { path = new URL(url).pathname; } catch { /* keep "/" */ }
  if (s.front || s.object === "home" || path === "/" || path === "") return "home";
  if (s.object === "product") return "product";
  if (s.object === "post") return "article";
  return "page";
}

/** How much the AI may change, by page type. Sent to the AI and enforced by cleanPlan. */
export const TYPE_RULES: Record<PageType, { prompt: string; lo: number; hi: number; insert: number }> = {
  article: { lo: 0.5, hi: 2.5, insert: 12, prompt: "This is a blog article. You may expand thin paragraphs, sharpen headings and add ONE new section at the end of the relevant part (for example short answers to real questions from the search queries that the article does not answer yet) if the data calls for it." },
  page: { lo: 0.7, hi: 1.35, insert: 3, prompt: "This is a website page (service, about, landing or similar). Keep it a page: make light edits only, each block within about 30% of its current length. Do not change the meaning of offers, guarantees or calls to action. Add a new section only if a search query clearly asks for something the page is missing, and then at most one short heading with one or two paragraphs." },
  home: { lo: 0.75, hi: 1.3, insert: 0, prompt: "This is the HOME page. Make light, careful edits only: clearer headings and opening lines, each block within about 25% of its current length. Never add sections, never change offers, prices, contact details, names or calls to action." },
  product: { lo: 0.75, hi: 1.3, insert: 0, prompt: "This is a PRODUCT page. Make light edits to the description only, each block within about 25% of its current length. Never change prices, sizes, materials, specifications, delivery or return terms, and never add sections." },
};

const INLINE = ["a", "strong", "em", "b", "i", "br", "span", "mark", "code", "sub", "sup"];
const BLOCKY = [...INLINE, "p", "ul", "ol", "li"];
/** Keeps only safe formatting tags; links keep href only. The plugin sanitises again. */
export function cleanHtml(html: string, kind: BlockKind): string {
  const ok = kind === "text" ? BLOCKY : INLINE;
  return html
    .replace(/<(script|style|iframe|object|embed|form|svg)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<\/?([a-z][a-z0-9]*)\b([^>]*)>/gi, (m, tag: string, attrs: string) => {
      const t = tag.toLowerCase();
      if (!ok.includes(t)) return "";
      if (m.startsWith("</")) return `</${t}>`;
      if (t === "a") { const h = /\bhref\s*=\s*("([^"]*)"|'([^']*)')/i.exec(attrs); const href = h ? (h[2] ?? h[3] ?? "") : ""; return /^(https?:|\/|#|mailto:|tel:)/i.test(href.trim()) ? `<a href="${href.replace(/"/g, "&quot;")}">` : "<a>"; }
      return `<${t}>`;
    })
    .trim();
}
export const textOf = (html: string) => decode(html.replace(/<br\s*\/?>/gi, " ").replace(/<\/(p|li)>/gi, " ").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();

/** Numbers, prices, phone numbers and e-mail addresses in a text (compared without spaces and separators). */
export function facts(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/[\w.+-]+@[\w-]+\.[\w.]+/g)) out.add(m[0].toLowerCase());
  for (const m of text.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, " ").matchAll(/\+?\d[\d\s,./:-]*\d|\d/g)) out.add(m[0].replace(/[\s,./:-]/g, ""));
  return [...out];
}
const hrefs = (html: string) => [...html.matchAll(/\bhref\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1].trim());
const hasFact = (text: string, f: string) => f.includes("@") ? text.toLowerCase().includes(f) : text.replace(/[\s,./:-]/g, "").includes(f);

export type AiBlocksOutput = { edits?: { id?: string; html?: string; why?: string }[]; newSection?: { after?: string; items?: { kind?: string; level?: number; html?: string }[] } | null };

/**
 * Turns the AI's answer into a safe plan: only real block ids, no lost links, numbers or contact details,
 * lengths kept within the page type's limits, and a new section only where the page type allows it.
 */
export function cleanPlan(s: PageStructure, pageType: PageType, ai: AiBlocksOutput): { plan: BlocksPlan; dropped: string[]; newFacts: string[] } {
  const rules = TYPE_RULES[pageType], byId = new Map(s.blocks.map((b) => [b.id, b])), dropped: string[] = [], newFacts = new Set<string>();
  const pageFacts = facts(s.blocks.map((b) => b.text).join(" ")), seen = new Map<string, BlockEdit>();
  for (const e of ai.edits ?? []) {
    const b = e.id ? byId.get(e.id) : undefined;
    if (!b || typeof e.html !== "string") { if (e.id) dropped.push(`${e.id}: not a text block on this page`); continue; }
    const html = cleanHtml(e.html, b.kind), text = textOf(html);
    if (!text || norm(text) === norm(b.text)) continue;
    const lost = facts(b.text).filter((f) => !hasFact(text, f));
    if (lost.length) { dropped.push(`"${b.text.slice(0, 60)}": would remove ${lost.join(", ")}`); continue; }
    const lostLinks = hrefs(b.html).filter((h) => !hrefs(html).includes(h));
    if (lostLinks.length) { dropped.push(`"${b.text.slice(0, 60)}": would remove a link`); continue; }
    const len = b.text.length, max = Math.max(len * rules.hi, len + 40), min = len * rules.lo;
    if (text.length > max || text.length < min) { dropped.push(`"${b.text.slice(0, 60)}": too big a change for a ${PAGE_TYPE_LABEL[pageType].toLowerCase()}`); continue; }
    for (const f of facts(text)) if (!pageFacts.includes(f)) newFacts.add(f);
    seen.set(b.id, { id: b.id, kind: b.kind, ...(b.level ? { level: b.level } : {}), before: b.html, html, ...(e.why ? { why: String(e.why).slice(0, 300) } : {}) });
  }
  let insert: BlocksPlan["insert"];
  const items = (ai.newSection?.items ?? []).map((i) => ({ kind: i.kind === "heading" ? "heading" as const : "paragraph" as const, ...(i.kind === "heading" ? { level: Math.min(4, Math.max(2, Number(i.level) || 2)) } : {}), html: cleanHtml(String(i.html ?? ""), "paragraph") })).filter((i) => textOf(i.html).length >= 3);
  if (items.length) {
    if (!s.canInsert) dropped.push(`New section left out: sections can't be added automatically on ${BUILDER_LABEL[s.builder] ?? s.builder} pages.`);
    else if (!rules.insert) dropped.push(`New section left out: the ${PAGE_TYPE_LABEL[pageType].toLowerCase()} keeps its current sections.`);
    else {
      const after = ai.newSection?.after && byId.has(ai.newSection.after) ? ai.newSection.after : s.blocks[s.blocks.length - 1]?.id ?? "";
      const kept = items.slice(0, rules.insert);
      for (const i of kept) for (const f of facts(textOf(i.html))) if (!pageFacts.includes(f)) newFacts.add(f);
      insert = { after, afterText: byId.get(after)?.text.slice(0, 120) ?? "", items: kept };
    }
  }
  const edits = s.blocks.filter((b) => seen.has(b.id)).map((b) => seen.get(b.id)!);
  return { plan: { mode: "blocks", hash: s.hash, builder: s.builder, pageType, kept: s.kept, total: s.blocks.length, edits, ...(insert ? { insert } : {}) }, dropped, newFacts: [...newFacts] };
}

export function parsePlan(v: unknown): BlocksPlan | null {
  let p: unknown = v;
  if (typeof v === "string") { if (!v.trimStart().startsWith("{")) return null; try { p = JSON.parse(v); } catch { return null; } }
  const x = p as BlocksPlan | null;
  return x && typeof x === "object" && x.mode === "blocks" && typeof x.hash === "string" && Array.isArray(x.edits) ? x : null;
}
export const isBlocksValue = (v: string) => parsePlan(v) !== null;

/** What the plugin's content_blocks field expects. */
export const pluginPayload = (p: BlocksPlan) => JSON.stringify({ hash: p.hash, edits: p.edits.map((e) => ({ id: e.id, html: e.html })), ...(p.insert ? { insert: { after: p.insert.after, items: p.insert.items } } : {}) });

/** A distinctive piece of new text, used to recognise the change on the live page. */
export function planMarker(p: BlocksPlan): string {
  const texts = [...p.edits.map((e) => textOf(e.html)), ...(p.insert?.items.map((i) => textOf(i.html)) ?? [])];
  const best = texts.sort((a, b) => b.length - a.length)[0] ?? "";
  return best.slice(0, 160);
}

/** Readable markdown of the whole page after the change (for copying and for manual updates). */
export function planMarkdown(s: Pick<PageStructure, "blocks">, p: BlocksPlan): string {
  const edits = new Map(p.edits.map((e) => [e.id, e]));
  const md = (kind: BlockKind, html: string, level?: number) => { const t = textOf(html); return kind === "heading" ? `${"#".repeat(Math.max(2, level ?? 2))} ${t}` : kind === "item" ? `- ${t}` : t; };
  const out: string[] = [];
  for (const b of s.blocks) {
    const e = edits.get(b.id);
    out.push(md(b.kind, e ? e.html : b.html, b.level));
    if (p.insert?.after === b.id) for (const i of p.insert.items) out.push(md(i.kind, i.html, i.level));
  }
  return out.join("\n\n");
}

/** Applies a reviewer's edits from the draft form: edit:<id> (new text), skip:<id> (leave as is), ins:<n> (new section items). */
export function editPlan(p: BlocksPlan, get: (k: string) => string | null): BlocksPlan {
  const edits: BlockEdit[] = [];
  for (const e of p.edits) {
    if (get(`skip:${e.id}`) === "on") continue;
    const v = get(`edit:${e.id}`);
    const html = v === null ? e.html : cleanHtml(e.kind === "text" ? v : v.replace(/\s*\n\s*/g, " "), e.kind);
    if (!textOf(html)) throw new Error(`The block "${textOf(e.before).slice(0, 50)}" can't be empty. Tick "Keep as is" to leave it unchanged.`);
    if (norm(html) !== norm(e.before)) edits.push({ ...e, html });
  }
  let insert = p.insert;
  if (insert) {
    if (get("skip:insert") === "on") insert = undefined;
    else {
      const items = insert.items.map((i, n) => { const v = get(`ins:${n}`); return { ...i, html: v === null ? i.html : cleanHtml(v, "paragraph") }; }).filter((i) => textOf(i.html));
      insert = items.length ? { ...insert, items } : undefined;
    }
  }
  if (!edits.length && !insert) throw new Error("Nothing is left to change. Keep at least one edited block.");
  return { ...p, edits, ...(insert ? { insert } : { insert: undefined }) };
}

/**
 * The page was saved after the draft was written (its hash differs). If every block the draft changes still holds
 * the same words and links (found by id, or by its exact text if blocks moved), the draft is moved onto the current
 * version; otherwise the reason names the blocks that changed, so someone re-runs the refresh instead.
 */
export function rebasePlan(p: BlocksPlan, s: PageStructure): { plan: BlocksPlan } | { reason: string } {
  if (s.hash === p.hash) return { plan: p };
  if (!s.editable || !s.hash) return { reason: s.reason || "The page's text can no longer be read." };
  if (s.builder !== p.builder) return { reason: `The page is now built with ${BUILDER_LABEL[s.builder] ?? s.builder}, not ${BUILDER_LABEL[p.builder] ?? p.builder}.` };
  const same = (b: PageBlock, kind: BlockKind, html: string) => b.kind === kind && norm(b.text) === norm(textOf(html)) && hrefs(b.html).join(" ") === hrefs(html).join(" ");
  const find = (id: string, kind: BlockKind, html: string) => {
    const at = s.blocks.find((b) => b.id === id);
    if (at && same(at, kind, html)) return at.id;
    const hits = s.blocks.filter((b) => same(b, kind, html));
    return hits.length === 1 ? hits[0].id : null;
  };
  const changed: string[] = [], used = new Set<string>(), edits: BlockEdit[] = [];
  for (const e of p.edits) {
    const id = find(e.id, e.kind, e.before);
    if (!id || used.has(id)) { changed.push(`"${textOf(e.before).slice(0, 60)}"`); continue; }
    used.add(id);
    edits.push({ ...e, id });
  }
  let insert = p.insert;
  if (insert) {
    const key = norm(insert.afterText), at = s.blocks.find((b) => b.id === insert!.after);
    const after = at && norm(at.text.slice(0, 120)) === key ? at.id : (() => { const hits = s.blocks.filter((b) => norm(b.text.slice(0, 120)) === key); return hits.length === 1 ? hits[0].id : null; })();
    if (!after || !key) changed.push(`the place for the new section ("${insert.afterText.slice(0, 60)}")`);
    else insert = { ...insert, after };
  }
  if (changed.length) return { reason: `This page was edited after the draft was written, and ${changed.length === 1 ? "this part has" : "these parts have"} changed: ${changed.join(", ")}. Run the content refresh again so it edits the current version.` };
  return { plan: { ...p, hash: s.hash, total: s.blocks.length, kept: s.kept, edits, insert } };
}
