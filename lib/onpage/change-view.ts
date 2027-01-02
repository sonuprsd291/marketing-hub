/** What a change to page text really does, including changes the words don't show (a new link, bold). Pure: no server imports. */
import type { SeoChange } from "../db/schema";
import { decode, norm } from "./verify";
import { parsePlan, type BlocksPlan } from "./blocks";
import { FIELDS } from "./fields";
import { sentenceAt } from "../sentence";

type Look = { href: string; strong: boolean; em: boolean };
export type Seg = Look & { text: string; /** This is the part that changes. */ mark: boolean };
export type Note = { kind: "link-added" | "link-changed" | "link-removed" | "format"; words: string; href?: string; /** The address before. */ was?: string; /** "bold", "no longer bold"… */ look?: string };
export type ChangeView = { /** Only links or formatting change; the words stay the same. */ sameText: boolean; now: Seg[]; next: Seg[]; notes: Note[]; /** Only the sentences that change are shown. */ cut: boolean };

type Chars = { text: string; look: Look[] };
/** The words of some HTML with the link and formatting of every character. */
function chars(html: string): Chars {
  const out: Chars = { text: "", look: [] }; let href = "", strong = 0, em = 0;
  const put = (t: string) => { for (const raw of t) { const c = /[^\S\n]/.test(raw) ? " " : raw, last = out.text.at(-1); if (/\s/.test(c) && (last === undefined || last === "\n" || (last === " " && c === " "))) continue; for (const u of c.split("")) { out.text += u; out.look.push({ href, strong: strong > 0, em: em > 0 }); } } };
  let at = 0;
  for (const m of html.matchAll(/<!--[\s\S]*?-->|<(\/?)([a-z][a-z0-9-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi)) {
    put(decode(html.slice(at, m.index)).replace(/\n/g, " ")); at = m.index + m[0].length;
    const tag = m[2]?.toLowerCase(), d = m[1] ? -1 : 1;
    if (tag === "a") { const h = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(m[3] ?? ""); href = m[1] ? "" : decode(h?.[1] ?? h?.[2] ?? ""); }
    else if (tag === "strong" || tag === "b") strong = Math.max(0, strong + d);
    else if (tag === "em" || tag === "i") em = Math.max(0, em + d);
    else if (tag === "br" || (m[1] && /^(p|li|h[1-6]|div)$/.test(tag ?? ""))) put("\n");
  }
  put(decode(html.slice(at)).replace(/\n/g, " "));
  while (/\s$/.test(out.text)) { out.text = out.text.slice(0, -1); out.look.pop(); }
  return out;
}
const addr = (u: string) => u.trim().replace(/\/+$/, "");
const sameLook = (a: Look, b: Look) => a.href === b.href && a.strong === b.strong && a.em === b.em;
function segs(c: Chars, from: number, to: number, mark: (i: number) => boolean): Seg[] {
  const out: Seg[] = [];
  for (let i = from; i < to; i++) { const last = out.at(-1), k = mark(i); if (last && last.mark === k && sameLook(last, c.look[i])) last.text += c.text[i]; else out.push({ ...c.look[i], text: c.text[i], mark: k }); }
  return out;
}
/** Neighbouring characters for which `of` gives the same non-empty answer. */
function runs(n: number, of: (i: number) => string): { from: number; to: number; key: string }[] {
  const out: { from: number; to: number; key: string }[] = [];
  for (let i = 0; i < n; i++) { const key = of(i), last = out.at(-1); if (!key) continue; if (last && last.to === i && last.key === key) last.to = i + 1; else out.push({ from: i, to: i + 1, key }); }
  return out;
}
const linkRuns = (c: Chars) => runs(c.text.length, (i) => c.look[i].href).map((r) => ({ ...r, words: c.text.slice(r.from, r.to).trim() }));

/** Before and after of one piece of text. When only a link or formatting changes, only the sentences that change are kept. */
export function changeView(before: string, after: string): ChangeView {
  const a = chars(before), b = chars(after), notes: Note[] = [];
  if (a.text === b.text && a.text) {
    const n = a.text.length, words = (r: { from: number; to: number }) => a.text.slice(r.from, r.to).trim();
    for (const r of runs(n, (i) => (addr(a.look[i].href) === addr(b.look[i].href) ? "" : `${a.look[i].href}\n${b.look[i].href}`))) { const [was, href] = r.key.split("\n"); notes.push(!was ? { kind: "link-added", words: words(r), href } : !href ? { kind: "link-removed", words: words(r), was } : { kind: "link-changed", words: words(r), href, was }); }
    for (const [k, name] of [["strong", "bold"], ["em", "italic"]] as const) for (const r of runs(n, (i) => (a.look[i][k] === b.look[i][k] ? "" : b.look[i][k] ? name : `no longer ${name}`))) if (words(r)) notes.push({ kind: "format", words: words(r), look: r.key });
    const differs = (i: number) => addr(a.look[i].href) !== addr(b.look[i].href) || a.look[i].strong !== b.look[i].strong || a.look[i].em !== b.look[i].em;
    const at = a.look.findIndex((_, i) => differs(i)), end = a.look.findLastIndex((_, i) => differs(i)) + 1;
    const s = at < 0 ? { from: 0, to: n } : sentenceAt(a.text, at, end);
    return { sameText: true, notes, cut: s.from > 0 || s.to < n, now: segs(a, s.from, s.to, differs), next: segs(b, s.from, s.to, differs) };
  }
  // The words change too: a link counts as new when the same words didn't open the same address before.
  const old = linkRuns(a), fresh = linkRuns(b), has = (list: typeof old, x: (typeof old)[number]) => list.some((o) => addr(o.key) === addr(x.key) && norm(o.words) === norm(x.words));
  const added = fresh.filter((x) => !has(old, x)), gone = old.filter((x) => !fresh.some((o) => addr(o.key) === addr(x.key)));
  for (const x of added) { const was = old.find((o) => norm(o.words) === norm(x.words)); if (was) notes.push({ kind: "link-changed", words: x.words, href: x.key, was: was.key }); else if (!old.some((o) => addr(o.key) === addr(x.key))) notes.push({ kind: "link-added", words: x.words, href: x.key }); }
  for (const x of gone) if (!notes.some((n) => n.kind === "link-changed" && n.was === x.key)) notes.push({ kind: "link-removed", words: x.words, was: x.key });
  const inside = (list: typeof old) => (i: number) => list.some((x) => i >= x.from && i < x.to);
  return { sameText: false, notes, cut: false, now: segs(a, 0, a.text.length, inside(gone)), next: segs(b, 0, b.text.length, inside(added.filter((x) => notes.some((n) => n.href === x.key)))) };
}

/** Pairs of before and after in a draft: the text blocks, or the sentences of a link that is added by hand. */
export function changePairs(r: Pick<SeoChange, "field" | "before" | "after" | "source">): { before: string; after: string }[] {
  if (r.field !== "content") return [];
  const plan = parsePlan(r.after);
  if (plan) return plan.edits.map((e) => ({ before: e.before, after: e.html }));
  if (r.source !== "internal_links") return [];
  const now = r.before.split("\n\n");
  return [...r.after.matchAll(/<p>([\s\S]*?)<\/p>/g)].map((m, i) => ({ before: esc(now[i] ?? ""), after: m[1] }));
}
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

export type ContentKind = "link" | "link-change" | "link-remove" | "format" | "text";
/** The one thing a content change does, for naming its button and its result. */
export function contentKind(r: Pick<SeoChange, "field" | "before" | "after" | "source">): { kind: ContentKind; n: number } {
  const plan: BlocksPlan | null = parsePlan(r.after), views = changePairs(r).map((p) => changeView(p.before, p.after)), notes = views.flatMap((v) => v.notes);
  if (!views.length || plan?.insert || views.some((v) => !v.sameText) || !notes.length) return { kind: "text", n: views.length };
  const all = (k: Note["kind"]) => notes.every((n) => n.kind === k);
  return { kind: all("link-added") ? "link" : all("link-removed") ? "link-remove" : notes.every((n) => n.kind !== "format") ? "link-change" : "format", n: notes.length };
}
const s = (n: number) => (n === 1 ? "" : "s"), low = (t: string) => (/^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t);

/** The approve button, named after what it does. */
export function approveLabel(r: Pick<SeoChange, "field" | "before" | "after" | "source" | "route">): string {
  if (r.route === "manual" || !r.route) return "Approve as manual task";
  if (r.field === "content") { const { kind, n } = contentKind(r); return `Approve and ${{ link: `add link${s(n)}`, "link-change": `change link${s(n)}`, "link-remove": `remove link${s(n)}`, format: "update formatting", text: "update text" }[kind]}`; }
  if (r.field === "redirect") return "Approve and add redirect";
  if (r.field === "noindex") return "Approve and change indexing";
  return `Approve and ${r.before && r.field !== "schema" ? "update" : "add"} ${low(FIELDS[r.field].label.replace(/ \(.*\)$/, ""))}`;
}
/** What to confirm before it goes to the website. */
export function approveConfirm(r: Pick<SeoChange, "field" | "before" | "after" | "source" | "route">): string | undefined {
  if (r.route === "manual" || !r.route) return undefined;
  if (r.field === "schema") return "Add this structured data to the live page? What the theme and other plugins print stays, and you can undo it.";
  if (r.field !== "content") return `Send this ${low(FIELDS[r.field].label)} to the website?`;
  const { kind, n } = contentKind(r);
  return kind === "link" ? `Add ${n === 1 ? "this link" : `these ${n} links`} on the live page? The words and layout stay as they are, and you can undo it.` : kind === "text" ? "Change the text of these blocks on the live page? Images, buttons and layout stay as they are, and you can undo it." : "Make this change on the live page? The words and layout stay as they are, and you can undo it.";
}
/** What happened after approval, in one line. */
export function doneLine(r: Pick<SeoChange, "field" | "before" | "after" | "source" | "status">): string {
  const { kind, n } = r.field === "content" ? contentKind(r) : { kind: "text" as const, n: 1 }, label = FIELDS[r.field].label.replace(/ \(.*\)$/, "");
  const what = r.field === "content" ? { link: n === 1 ? "Link" : `${n} links`, "link-change": n === 1 ? "Link change" : `${n} link changes`, "link-remove": n === 1 ? "Link removal" : `${n} link removals`, format: "Formatting", text: "Page text" }[kind] : label;
  const done = r.field === "content" ? { link: `${what} added`, "link-change": `Link${s(n)} changed`, "link-remove": `Link${s(n)} removed`, format: "Formatting updated", text: "Page text updated" }[kind] : r.field === "redirect" ? "Redirect added" : `${label} ${r.before ? "updated" : "added"}`;
  if (r.status === "verified") return kind === "format" && r.field === "content" ? `${done} on the live page` : `${done} and checked on the live page`;
  if (r.status === "live") return `${done}. The live page doesn't show it yet, so it is checked again every 15 minutes`;
  if (r.status === "manual") return `${what} approved. It waits for someone to make it on the website`;
  return `${what} approved. It goes live with the next pull request`;
}

/** The links a change adds, with the words that open them, so the live page can be checked for exactly those. */
export function addedLinks(after: string, target: Record<string, string> = {}): { words: string; href: string }[] {
  const plan = parsePlan(after);
  if (plan) return plan.edits.flatMap((e) => changeView(e.before, e.html).notes).flatMap((n) => (n.href ? [{ words: n.words, href: n.href }] : []));
  return target.hrefs ? [...after.matchAll(/<a\b[^>]*href\s*=\s*"([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => ({ href: decode(m[1]), words: decode(m[2].replace(/<[^>]+>/g, "")) })) : [];
}
/** The links a text-block change takes away. */
export const removedLinks = (after: string) => (parsePlan(after)?.edits ?? []).flatMap((e) => changeView(e.before, e.html).notes).flatMap((n) => (n.kind === "link-removed" ? [{ words: n.words, href: n.was! }] : []));
