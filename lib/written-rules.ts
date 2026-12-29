/**
 * Bans written as sentences in the client profile ("Never use a mountain spring claim for our water"), checked against titles and descriptions.
 * Only what a sentence plainly rules out is used: a rule with a condition ("not without approval") needs a person, so it is shown, never judged.
 * Pure (no server imports) so scripts/test-written-rules.mjs can import it.
 */
import { PROFILE_FIELDS, type BusinessProfile, type ProfileKey } from "./business-profile";
import { oneSpelling, wordKeys } from "./seo-profile-rules";

export type WrittenBan = { /** The rule as the profile has it. */ line: string; /** The profile box it is in. */ box: string; /** Any one of these, with all of its words in the sentence, breaks it. */ terms: string[][]; /** The product names the rule is about. Empty = everything. */ only: string[] };

const SAY = "use|using|claim|claiming|say|saying|call|calling|mention|mentioning|describe|describing|state|stating|promise|promising|write|writing|advertise|advertising|show|showing|imply|implying|suggest|suggesting|present|market|refer|include|including|offer|offering|put|putting|promote|promoting|make|making|target|targeting";
/** "never use …" anywhere in a sentence. "Never frozen" is a selling point, not a ban on a word. */
const BAN = new RegExp(`\\b(?:do not|don['’]t|never|must not|mustn['’]t|should not|shouldn['’]t|cannot|can['’]t|avoid|not to)\\s+(?:ever\\s+)?(?:${SAY})\\b[\\s:]*(.*)$`, "i");
const LEAD = new RegExp(`^(?:avoid|no|never|not|do not|don['’]t)?[\\s:]*(?:(?:${SAY})\\b[\\s:]*)?`, "i");
const CONDITION = /\b(?:unless|until|without|except|only|before|after|if|when|once)\b/i;
const REASON = /\s+(?:because|since|so that|which|as (?:it|they|we|this|that|the|these|our))\b|\s[-–—]\s|[(–—:]/i;
const QUOTE = /(?<!\w)['"‘“]([^'"‘’“”]{3,40})['"’”](?!\w)/g;
const keysOf = (s: string) => wordKeys(s).map(oneSpelling);
/** Words that carry a rule but don't say what it bans. */
const PLAIN = new Set(keysOf("a an the to be is are was as of for in on at by with from and any our your their its it them they this that these those we us you about like such ever all own sound seem claim claims claiming word words wording term terms phrase phrases language say saying call calling mention use using describe describing state stating promise promising write name names naming refer label product products service services brand client customer customers company business website site page pages content text title titles description descriptions heading headings copy anything ourselves being having have has"));
/** Dropped only next to a word that says more: "a mountain source claim" is about the mountain. */
const WEAK = new Set(keysOf("source origin kind type sort style status level centre shop store"));
/** On their own these ban a manner of writing, not a word. */
const VAGUE = new Set(keysOf("long short big small new good bad many much more few other same different best better great high low full free simple strong false fake wrong misleading cap caps capital capitals uppercase exclamation mark marks emoji emojis hashtag hashtags slang jargon abbreviation abbreviations spelling"));

/** The same word in another form: "alp" is not "alps", but "himalaya" is "himalayan". */
const same = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 6 && Math.abs(a.length - b.length) <= 2 && (a.startsWith(b) || b.startsWith(a)));

export type ProductName = { name: string; /** Its words, and a short form the profile uses on its own. */ forms: string[][] };
const flat = (s: string) => s.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean);
/** The client's own product or brand names: "Name – what it is" lines under What you sell, and the client's name. */
export function productNames(p: BusinessProfile, client: string): ProductName[] {
  const found = (p.offerings ?? "").split(/\n+|(?<=[.!?])\s+/).flatMap((l) => {
    const n = /^[\s•*-]*(\p{Lu}[^–—:\n.,;]{1,40}?)(?:\s+[–—-]\s+|\s*:\s+)\S/u.exec(l)?.[1].trim();
    // A name is written with capitals throughout; "Custom boxes – …" is a description.
    return n && n.split(/\s+/).length <= 4 && n.split(/\s+/).every((w) => /^[\p{Lu}\p{N}&]/u.test(w)) ? [n] : [];
  });
  const list = [...new Map([client, ...found].map((n) => [flat(n).join(" "), n])).values()].filter((n) => flat(n).length), text = Object.values(p).filter(Boolean).join("\n");
  return list.map((name) => {
    const w = flat(name), first = name.split(/\s+/)[0], rest = name.slice(first.length).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const alone = w.length > 1 && w[0].length > 3 && !list.some((o) => o !== name && flat(o).includes(w[0])) && new RegExp(`(?<![\\p{L}])${first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])(?!\\s+${rest})`, "u").test(text);
    return { name, forms: alone ? [w, [w[0]]] : [w] };
  });
}
/** The product names in a text and where they stand, the longest name first: "Oak Kids" is not "Oak". */
export function namesIn(text: string, names: ProductName[]): { name: string; at: number }[] {
  const t = flat(text), used = new Set<number>(), out: { name: string; at: number }[] = [];
  for (const f of names.flatMap((n) => n.forms.map((words) => ({ name: n.name, words }))).sort((a, b) => b.words.length - a.words.length))
    for (let i = 0; i + f.words.length <= t.length; i++) if (f.words.every((w, j) => t[i + j] === w && !used.has(i + j))) { f.words.forEach((_, j) => used.add(i + j)); out.push({ name: f.name, at: i }); }
  return out;
}
/** Whether a rule about one product applies: not when the sentence, or else the page and the rest of the snippet, is about another one. */
export function ruleApplies(only: string[], names: ProductName[], sentence: string, words: string[], context: string): boolean {
  if (!only.length) return true;
  const here = namesIn(sentence, names);
  if (here.length) {
    // Two products in one sentence: the one next to the ruled-out word counts.
    const at = flat(sentence).findIndex((x) => keysOf(x).some((k) => words.some((w) => same(k, w)))), near = Math.min(...here.map((n) => Math.abs(n.at - at)));
    return here.some((n) => Math.abs(n.at - at) === near && only.includes(n.name));
  }
  const around = namesIn(context, names);
  return !around.length || around.some((n) => only.includes(n.name));
}
/** The names say who a rule is for. They are not what it rules out. */
const scoped = (terms: string[][], line: string, names: ProductName[]) => {
  const own = new Set(namesIn(line, names).flatMap((n) => names.find((x) => x.name === n.name)!.forms[0]).flatMap(keysOf));
  return terms.map((t) => { const left = t.filter((w) => !own.has(w)); return left.length ? left : t; });
};

export function writtenBans(p: BusinessProfile, c: { name: string; services: string[] }, linesOf: (s: string | undefined) => string[], skip: (line: string) => boolean = () => false): WrittenBan[] {
  const brand = new Set(keysOf(c.name)), offer = new Set(keysOf([p.offerings, p.keywords, ...c.services].filter(Boolean).join(" ")));
  const out: WrittenBan[] = [], products = productNames(p, c.name);
  for (const key of ["avoid", "compliance", "differentiators"] as ProfileKey[]) {
    const box = PROFILE_FIELDS.find((f) => f.key === key)!.label;
    for (const line of linesOf(p[key])) {
      const said = BAN.exec(line)?.[1];
      // Every line of the "never" box is a ban by itself; in the other boxes it has to say so.
      if (skip(line) || CONDITION.test(line) || (said === undefined && (key !== "avoid" || /^(?:always|must)\b/i.test(line)))) continue;
      const body = said ?? line.replace(LEAD, ""), quoted = [...body.matchAll(QUOTE)].map((m) => m[1]);
      const names = new Set([...body.matchAll(/(?<!^)(?<![.!?]\s)\b\p{Lu}\p{Ll}{3,}/gu)].flatMap((m) => keysOf(m[0])));
      const terms = (quoted.length ? quoted : body.split(REASON)[0].split(/,|;|\/|\b(?:or|nor)\b/i)).flatMap((part) => {
        if (quoted.length) { const w = keysOf(part); return w.length ? [w] : []; }
        const all = [...new Set(keysOf(part))].filter((w) => w.length > 1 && !PLAIN.has(w) && !brand.has(w)), strong = all.filter((w) => !WEAK.has(w)), core = strong.length ? strong : all;
        const own = core.filter((w) => !offer.has(w));
        // A rule made only of words the client sells says how to combine them, unless it is about a name.
        const words = own.length ? own : core.length > 1 || core.some((w) => names.has(w)) ? core : [];
        return !words.length || (words.length === 1 && VAGUE.has(words[0])) ? [] : [words];
      });
      if (terms.length) out.push({ line, box, terms: scoped(terms, line, products), only: [...new Set(namesIn(line, products).map((n) => n.name))] });
    }
  }
  return out;
}

const DENIED = /\b(?:not|never|no|isn['’]?t|aren['’]?t|don['’]?t|without|unlike|instead|than|vs|versus|replac(?:e|es|ing)|alternatives?|free (?:of|from))\b/i;
/** The words of this ban found in the sentence, or null. A sentence that denies them just before ("not from the mountains") keeps the rule. */
export function breaksBan(b: WrittenBan, sentence: string): string[] | null {
  const tokens = sentence.split(/\s+/).filter(Boolean), keys = tokens.map(keysOf);
  for (const term of b.terms) {
    const at = term.map((w) => keys.findIndex((k) => k.some((x) => same(x, w))));
    if (at.some((i) => i < 0)) continue;
    const first = Math.min(...at), last = Math.max(...at);
    // "plastic-free" and "no plastic" keep a rule against plastic.
    const free = keys[last].at(-1) === "free" && !term.includes("free") || /^free\b/i.test(tokens[last + 1] ?? "") && !term.includes("free");
    if (!free && !DENIED.test(tokens.slice(Math.max(0, first - 4), first).join(" "))) return term;
  }
  return null;
}
