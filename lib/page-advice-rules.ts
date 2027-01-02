/** Checks page advice before anyone sees it: nothing the page already has, and nothing the keyword map gives to another page. Pure: no server imports. */
import { addressOf, normText, type PageOutline } from "./page-analysis-rules";

export type PhraseOwner = { phrase: string; page: string };
const key = (s: string) => normText(s).split(" ").filter(Boolean).map((w) => (w.length > 3 ? w.replace(/s$/, "") : w)).sort().join(" ");
/** The page a search is given to. The first owner of a phrase wins. */
function firstOwner(owners: PhraseOwner[]) { const by = new Map<string, string>(); for (const o of owners) { const k = key(o.phrase); if (k && !by.has(k)) by.set(k, o.page); } return (query: string) => by.get(key(query)) ?? null; }
/** The other page a search belongs to, or null when it is free or this page's own. */
export function ownerLookup(owners: PhraseOwner[], page: string) { const of = firstOwner(owners); return (query: string): string | null => { const p = of(query); return p && addressOf(p) !== addressOf(page) ? p : null; }; }
/** The search is given to this very page. */
export function ownedHere(owners: PhraseOwner[], page: string) { const of = firstOwner(owners); return (query: string): boolean => { const p = of(query); return !!p && addressOf(p) === addressOf(page); }; }
export const pathOf = (u: string) => { try { return decodeURIComponent(new URL(u).pathname); } catch { return u; } };
export const linkEdit = (phrase: string, page: string) => `Link “${phrase}” to ${pathOf(page)} instead of covering it here: your keyword map gives it to that page.`;

const QUOTED = /(?<![\p{L}\p{N}])['"‘“]([^'"‘’“”]{2,60})['"’”](?![\p{L}\p{N}])/gu, LINK = /\b(hyper)?link(s|ed|ing)?\b/i;
const ABOUT = "(?:on|about|for|covering|covers?|answer(?:s|ing)?|explain(?:s|ing)?|defin(?:e|es|ing)|target(?:s|ing)?|titled)";
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Already true on the page: the words it wants linked are links, or the table it means has its links. */
export function alreadyDone(line: string, o: Pick<PageOutline, "pageLinks" | "tableRows">): boolean {
  if (!LINK.test(line)) return false;
  const texts = o.pageLinks.map((l) => normText(l.text)), paths = [...line.matchAll(/(?<![\w:/.])\/[a-z0-9][a-z0-9/_-]*/gi)].map((m) => m[0].replace(/\/+$/, "").toLowerCase());
  const first = line.split(/(?<=[.!?])\s/)[0];
  if (/\btables?\b/i.test(first) && LINK.test(first) && o.tableRows.rows > 1 && o.tableRows.linked / o.tableRows.rows >= 0.7) return true;
  if (paths.length) return paths.every((p) => o.pageLinks.some((l) => pathOf(l.href).replace(/\/+$/, "").toLowerCase() === p));
  const quoted = [...first.matchAll(QUOTED)].map((m) => normText(m[1]));
  return quoted.length > 0 && LINK.test(first) && quoted.every((q) => texts.includes(q));
}

/** Leaves out what is done, and turns "add a section on X" into a link when X belongs to another page. `edits` = the lines are edits, not gaps. */
export function checkAdvice(lines: string[], o: Pick<PageOutline, "pageLinks" | "tableRows">, owners: PhraseOwner[], page: string, edits: boolean): string[] {
  const of = ownerLookup(owners, page), theirs = [...new Map(owners.filter((x) => of(x.phrase)).map((x) => [x.phrase.toLowerCase(), x])).values()].sort((a, b) => b.phrase.length - a.phrase.length), out: string[] = [];
  const linked = (p: string) => o.pageLinks.some((l) => addressOf(l.href) === addressOf(p));
  for (const line of lines) {
    if (alreadyDone(line, o)) continue;
    const quoted = [...line.matchAll(QUOTED)], hits: PhraseOwner[] = [];
    let rest = line;
    for (const q of quoted) { const p = of(q[1]); if (!p) continue; hits.push({ phrase: q[1], page: p }); rest = rest.replace(new RegExp(`(?:,? (?:and|or) |, )?${esc(q[0])}(?=(,? (?:and|or) |, )?)`), ""); }
    const plain = theirs.find((t) => !hits.some((h) => normText(h.phrase) === normText(t.phrase)) && new RegExp(`\\b${ABOUT}\\s+(?:the\\s+|what\\s+is\\s+)?${t.phrase.trim().split(/\s+/).map(esc).join("\\s+")}(?=$|[.,;:)]| and | or )`, "iu").test(line));
    if (plain) hits.push({ phrase: plain.phrase, page: of(plain.phrase)! });
    // A line that only says to link, or to name the words, is not advice to cover them.
    const covers = edits ? /\b(add|create|write|include|cover|answer|expand|build|insert|give)\b/i.test(line) && /\b(faqs?|sections?|headings?|h[1-4]s?|paragraphs?|questions?|answers?|define|definition|blocks?|explain)\b/i.test(line) : /\b(no|not|missing|lacks?|only|partial|partly|without|never|needs?)\b/i.test(line);
    if (!hits.length || !covers) { out.push(line); continue; }
    if (!plain && quoted.length > hits.length) out.push(rest.replace(/\b(for|on|about|and|or)\s*(,|and|or)\s+/gi, "$1 ").replace(/^\s*(,|and|or)\s+/i, "").replace(/\s+([.,;:])/g, "$1").replace(/\s{2,}/g, " ").trim());
    if (edits) for (const h of hits) if (!linked(h.page)) out.push(linkEdit(h.phrase, h.page));
  }
  return [...new Set(out)];
}

/** Google's last recorded visit is older than the page, so its numbers are about the old version. */
export function readBehind(changed: string | null | undefined, lastVisit: Date | string | null | undefined): { changed: string; visit: string } | null {
  if (!changed || !lastVisit) return null;
  const visit = new Date(lastVisit).toISOString().slice(0, 10), on = changed.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(on) && visit < on ? { changed: on, visit } : null;
}
/** The newest of several days a page may have changed on. */
export const newestDay = (days: (string | null | undefined)[]) => days.flatMap((d) => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? [d.slice(0, 10)] : [])).sort().at(-1) ?? null;

const quoted = (s: string) => [...s.matchAll(/“([^”]+)”|(?<!\p{L})'([^']+)'(?!\p{L})/gu)].map((m) => (m[1] ?? m[2]).toLowerCase());
/** One list of edits: a finding is left out when every search it names already has an edit above it. */
export function editList(edits: string[], findings: string[]): string[] {
  const out = [...new Set(edits)], named = new Set(out.flatMap(quoted));
  return [...new Set([...out, ...findings.filter((f) => { const q = quoted(f); return !q.length || q.some((x) => !named.has(x)); })])];
}
