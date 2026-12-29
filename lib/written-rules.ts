/**
 * Bans written as sentences in the client profile ("Never use a mountain spring claim for our water"), checked against titles and descriptions.
 * Only what a sentence plainly rules out is used: a rule with a condition ("not without approval") needs a person, so it is shown, never judged.
 * Pure (no server imports) so scripts/test-written-rules.mjs can import it.
 */
import { PROFILE_FIELDS, type BusinessProfile, type ProfileKey } from "./business-profile";
import { oneSpelling, wordKeys } from "./seo-profile-rules";

export type WrittenBan = { /** The rule as the profile has it. */ line: string; /** The profile box it is in. */ box: string; /** Any one of these, with all of its words in the sentence, breaks it. */ terms: string[][] };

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

export function writtenBans(p: BusinessProfile, c: { name: string; services: string[] }, linesOf: (s: string | undefined) => string[], skip: (line: string) => boolean = () => false): WrittenBan[] {
  const brand = new Set(keysOf(c.name)), offer = new Set(keysOf([p.offerings, p.keywords, ...c.services].filter(Boolean).join(" ")));
  const out: WrittenBan[] = [];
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
      if (terms.length) out.push({ line, box, terms });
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
