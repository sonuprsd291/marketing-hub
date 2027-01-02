/**
 * Does a suggestion fit this client? One check for every idea, title, refresh, article and near-win search.
 * It knows only what the client's own profile, keyword decisions and page map say; there is no shared list of banned words,
 * so the same search can be right for one client and wrong for another.
 * Pure (no server imports) so scripts/test-advice-rules.mjs can import it.
 */
import type { BusinessProfile } from "./business-profile";
import { clientRuleFor, oneSpelling, profileFilter, wordKeys, type ClientRule } from "./seo-profile-rules";
import { EXCLUDE_REASON_LABEL, normKw, type ExcludeReason } from "./seo-sop-keywords";
import { topicWords } from "./seo-safe-rules";
import { plainUrl } from "./spam-rules";
import { breaksBan, productNames, ruleApplies, writtenBans } from "./written-rules";

export type AdviceClient = {
  name: string; website: string | null; profile: BusinessProfile | null; services: string[]; rules: ClientRule[];
  /** Keyword decisions. `page` = the page approved for a kept keyword. */
  keywords: { keyword: string; verdict: string; reason: string | null; page: string | null }[];
};
export type AdviceKind = "excluded" | "never_say" | "not_sold" | "competitor" | "proof" | "language" | "other_page";
export type AdviceHit = { kind: AdviceKind; /** What broke the rule, to tell an old problem from a new one. */ what: string; text: string };
export type Suggestion = {
  /** Short text: a title, heading or description. */ title?: string | null;
  /** Long text: a brief, article or page. */ text?: string | null;
  /** Main keyword first. */ keywords?: string[]; page?: string | null;
  /** True when it would become a page of its own. */ newPage?: boolean;
};
export type Advice = {
  /** What the client has to check against. With neither, nothing could be checked and the screen says so. */
  known: { profile: boolean; keywords: boolean };
  keyword(k: string): AdviceHit | null;
  pageFor(k: string): string | null;
  check(s: Suggestion): AdviceHit[];
  /** The client's own rules that concern this search or title, each as "Avoid: …" or "Always: …". */
  remind(s: string): string[];
};

const TOP = "no\\.? ?1|number one|#1", TRADE = "brand|company|maker|manufacturer|supplier|seller|provider|agency|store|shop|clinic|exporter|dealer|distributor|platform";
/** Proof a business has to have before anyone writes about it. */
const PROOF: { what: string; re: RegExp; has: RegExp }[] = [
  { what: "testimonials", re: /\b(testimonials?|customer (?:reviews?|quotes?|stories)|client (?:reviews?|quotes?|stories)|reviews? from (?:customers|clients))\b/i, has: /\b(testimonials?|reviews?|rated|ratings?|customer stories)\b/i },
  { what: "case studies", re: /\b(case stud(?:y|ies)|success stor(?:y|ies))\b/i, has: /\b(case stud(?:y|ies)|success stor(?:y|ies)|project examples?)\b/i },
  { what: "awards", re: /\b(award[- ]winning|awards?|awarded)\b/i, has: /\baward/i },
  { what: "statistics", re: /\b(statistics|stats|\d+(?:\.\d+)?\s?% of (?:our |all )?(?:customers|clients|buyers|users|people|businesses)|(?:over|more than)?\s?\d[\d,]*\+? (?:happy|satisfied) (?:customers|clients|users))/i, has: /\d/ },
  { what: "a “leading” or “No. 1” claim", re: new RegExp(`['’]s (?:leading|most trusted|${TOP})(?!\\w)|(?<![\\w#])(?:leading|largest|biggest|most trusted|${TOP}) (?:[\\w&-]+ ){0,3}(?:${TRADE})\\b`, "i"), has: new RegExp(`\\b(?:leading|largest|biggest|most trusted|market leader)\\b|(?<![\\w#])(?:${TOP})(?!\\w)`, "i") },
];
const SCRIPTS: { name: string; re: RegExp; languages: RegExp }[] = [
  { name: "Devanagari script", re: /[\u0900-\u097f]/, languages: /hindi|marathi|nepali|sanskrit|konkani|bhojpuri|devanagari/i },
  { name: "Bengali script", re: /[\u0980-\u09ff]/, languages: /bengali|bangla|assamese/i },
  { name: "Gurmukhi script", re: /[\u0a00-\u0a7f]/, languages: /punjabi|gurmukhi/i },
  { name: "Gujarati script", re: /[\u0a80-\u0aff]/, languages: /gujarati/i },
  { name: "Tamil script", re: /[\u0b80-\u0bff]/, languages: /tamil/i },
  { name: "Telugu script", re: /[\u0c00-\u0c7f]/, languages: /telugu/i },
  { name: "Kannada script", re: /[\u0c80-\u0cff]/, languages: /kannada/i },
  { name: "Malayalam script", re: /[\u0d00-\u0d7f]/, languages: /malayalam/i },
  { name: "Arabic script", re: /[\u0600-\u06ff]/, languages: /arabic|urdu|persian|farsi/i },
  { name: "Chinese or Japanese script", re: /[\u3040-\u30ff\u3400-\u9fff]/, languages: /chinese|mandarin|cantonese|japanese/i },
  { name: "Korean script", re: /[\uac00-\ud7af]/, languages: /korean/i },
  { name: "Cyrillic script", re: /[\u0400-\u04ff]/, languages: /russian|ukrainian|bulgarian|serbian|kazakh|mongolian/i },
];
/** Claims about the body. Used only for a client whose own profile rules them out; for everyone else they are ordinary words. */
const BODY = "acne|pimples?|scars?|(?:stretch|dark|age) ?marks?|wrinkles?|fine lines|eczema|psoriasis|dandruff|hair ?(?:fall|loss)|pigmentation|inflammation|infections?|diseases?|illness(?:es)?|diabetes|blood (?:pressure|sugar)|cholesterol|acidity|acid reflux|indigestion|constipation|immunity|digestion|metabolism|pain|arthritis|asthma|allerg(?:y|ies)|anxiety|insomnia|cancer|ulcers?|migraines?|obesity|age?ing";
const EFFECT = "cur(?:es?|ed|ing)|heal(?:s|ed|ing)?|treat(?:s|ed|ing)?|prevent(?:s|ed|ing)?|reliev(?:es?|ed|ing)|remov(?:es?|ed|ing)|reduc(?:es?|ed|ing)|revers(?:es?|ed|ing)|eliminat(?:es?|ed|ing)|fad(?:es?|ed|ing)|fight(?:s|ing)?|stop(?:s|ped|ping)?|improv(?:es?|ed|ing)|boost(?:s|ed|ing)?|lower(?:s|ed|ing)?|minimi[sz](?:es?|ed|ing)|get(?:s|ting)? rid of";
const TREATS = new RegExp(`\\b(?:${EFFECT})\\b(?:[^.!?]{0,40}\\b(?:${BODY})\\b| the (?:appearance|look|signs) of\\b)|\\b(?:effective|proven|natural|home) (?:treatments?|cures?|remed(?:y|ies))\\b`, "i");
const HEALTH = /\bhealth benefits?\b|\b(?:good|better|great) for (?:your |the )?(?:health|body|heart|gut)\b|\b(?:medicinal|therapeutic|healing) (?:propert(?:y|ies)|benefits?|effects?)\b|\bdetox/i;
const BANS_HEALTH = /\b(?:health|medical|medicinal|therapeutic)\b/i, BANS_TREATS = /\b(?:cures?|curative|treatments?|treats?|heal(?:s|ing)?|diseases?)\b/i;
const QUOTED = /(?<!\w)['"‘“]([^'"‘’“”]{3,40})['"’”](?!\w)/g;
type SayRule = { what: string; re: RegExp; text: string };
const wordsRe = (s: string) => s.trim().split(/[\s-]+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\s-]+");
/** Rules a list of words can't hold: a kind of claim, a word that waits for the client's yes, a figure that must not be given. */
function sayRules(p: BusinessProfile): SayRule[] {
  const avoid = ruleLines(p.avoid), all = [...avoid, ...ruleLines(p.compliance)], out: SayRule[] = [];
  // Under "avoid" a line is a ban by itself; elsewhere it has to say so.
  const claims = [...avoid, ...ruleLines(p.compliance).filter((l) => DENIES.test(l))].filter((l) => /\bclaim/i.test(l)), health = claims.find((l) => BANS_HEALTH.test(l)), treats = claims.find((l) => BANS_TREATS.test(l)) ?? health;
  if (treats) out.push({ what: "treatment claim", re: TREATS, text: `Reads as a treatment claim, and the client profile says “${cut(treats)}”.` });
  if (health) out.push({ what: "health claim", re: HEALTH, text: `Reads as a health claim, and the client profile says “${cut(health)}”.` });
  for (const line of all) {
    const waits = /^(.*?)\bonly (?:once|after|when|if)\b/i.exec(line)?.[1];
    if (waits) for (const [, w] of waits.matchAll(QUOTED)) out.push({ what: w.toLowerCase(), re: new RegExp(`(?<![\\w-])${wordsRe(w)}(?![\\w-])`, "i"), text: `“${w}” may only be used once it is confirmed: “${cut(line)}”.` });
    const figure = /\bno ([\w-]+(?: [\w-]+)?) (?:figures?|values?)\b/i.exec(line)?.[1];
    if (figure) out.push({ what: `${figure.toLowerCase()} figure`, re: new RegExp(`\\b${wordsRe(figure)}\\b[^.!?\\d]{0,15}\\d|\\d\\s?${wordsRe(figure)}\\b`, "i"), text: `Gives a ${figure} figure, and the client profile says “${cut(line)}”.` });
  }
  return out;
}
/** "We are not an authorised centre" obeys the rule it mentions. */
const DENIES = /\b(?:not|never|no(?!\.? ?\d)|isn'?t|aren'?t|don'?t|doesn'?t|without|avoid|unlike|instead of|rather than)\b/i;
const sentences = (s: string) => s.replace(/<[^>]+>/g, " ").split(/(?<=[.!?])(?<!\b[Nn]o\.(?=\s+\d))\s+|\n+|\s[|–—]\s/).map((x) => x.trim()).filter(Boolean).slice(0, 2000);
const cut = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s.replace(/[.\s]+$/, ""));
/** Words every rule is written with. They don't say what a rule is about. */
const RULE_WORDS = new Set(topicWords("say saying said call calling called claim claims claiming use using used word words mention mentioning write writing written describe describing offer offering promise promising show showing state stating include including add adding name naming product products service services brand client customer customers company business website site page pages content text title anything only always never avoid must should").map(oneSpelling));
const ING = (w: string) => (w === "be" ? "being" : /[^aeiou]e$/.test(w) ? `${w.slice(0, -1)}ing` : /^[^aeiou]*[aeiou][^aeiouwxy]$/.test(w) ? `${w}${w.at(-1)}ing` : `${w}ing`);
const lower = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
/** A rule in one form: "Avoid: …" for what must not be done, "Always: …" for what must. `avoid` = it comes from the "never say or do" list. */
export function ruleText(line: string, avoid: boolean): string {
  const s = line.trim().replace(/[.\s]+$/, ""), doing = /^(?:please )?(?:do not|don['’]t|never|must not|should not)(?: ever)? ([a-z]+)\b(.*)$/i.exec(s), none = /^(?:avoid|no)[: ]+(.+)$/i.exec(s), always = /^always[: ]+(.+)$/i.exec(s);
  if (doing) return `Avoid: ${/ing$/i.test(doing[1]) && doing[1].length > 5 ? doing[1].toLowerCase() : ING(doing[1].toLowerCase())}${doing[2]}`;
  if (none) return `Avoid: ${lower(none[1])}`;
  if (always) return `Always: ${lower(always[1])}`;
  if (!avoid || /\bonly (?:once|after|when|if)\b/i.test(s) || /^(?:must|only)\b/i.test(s)) return `Always: ${/^(?:use|say|write|mention|show|add|state|include|call|keep|only|must)\b/i.test(s) ? lower(s) : s}`;
  return `Avoid: ${/^[A-Za-z]+ing\b/.test(s) ? lower(s) : s}`;
}
const ruleLines = (s: string | undefined) => (s ?? "").split(/[\n;]+|(?<=[.!?])\s+/).map((x) => x.trim()).filter((x) => x.length > 3);

const pagePath = (u: string | null | undefined) => { try { return u ? decodeURIComponent(new URL(u).pathname) : ""; } catch { return u ?? ""; } };

export function adviceFor(c: AdviceClient): Advice {
  const p = c.profile ?? {}, base = { name: c.name, website: c.website, services: c.services };
  const all = profileFilter({ ...base, profile: p }), spoken = profileFilter({ ...base, profile: { ...p, antiOffer: "" } }), rule = clientRuleFor(c.rules);
  const decided = new Map(c.keywords.map((k) => [normKw(k.keyword), k]));
  const proofText = [p.keyFacts, p.compliance, p.differentiators, p.pricing, p.offerings].filter(Boolean).join("\n");
  const noProof = PROOF.filter((x) => !x.has.test(proofText)), scripts = p.languages?.trim() ? SCRIPTS.filter((s) => !s.languages.test(p.languages!)) : [];
  const sayings = sayRules(p), spelt = (s: string) => topicWords(s).map(oneSpelling);
  // What the client sells is in every search and title, so sharing one of those words doesn't make a rule about it.
  const offer = new Set(spelt([c.name, p.offerings, p.keywords, ...c.services].filter(Boolean).join(" ")));
  const rules = [...ruleLines(p.avoid).map((line) => ({ line, avoid: true })), ...ruleLines(p.compliance).map((line) => ({ line, avoid: false }))].map((r) => ({ ...r, words: [...new Set(spelt(r.line))].filter((w) => !RULE_WORDS.has(w)) }));
  // Health and treatment claims, and words that wait for the client's yes, have their own checks above.
  const bans = writtenBans(p, c, ruleLines, (l) => /\bclaim/i.test(l) && (BANS_HEALTH.test(l) || BANS_TREATS.test(l)));
  const products = productNames(p, c.name);
  const keptWords = c.keywords.filter((k) => k.verdict === "keep").map((k) => wordKeys(k.keyword).map(oneSpelling));
  /** The client chose to be found for these words, so a title made for that keyword may use them. */
  const chosen = (words: string[], line: string) => { const has = new Set(wordKeys(line).map(oneSpelling)); return keptWords.some((k) => k.length > 0 && k.every((w) => has.has(w)) && words.every((w) => k.includes(w))); };
  const often = (w: string) => rules.filter((r) => r.words.includes(w)).length > 2;
  const reminders = rules.map((r) => ({ text: ruleText(r.line, r.avoid), own: r.words.filter((w) => !offer.has(w) && !often(w)), phrases: [...r.line.matchAll(QUOTED)].map((m) => spelt(m[1])).filter((x) => x.length) }));

  const keyword = (k: string): AdviceHit | null => {
    const d = decided.get(normKw(k));
    // A person's decision on this exact search wins over the general rules.
    if (d?.verdict === "keep") return null;
    if (d?.verdict === "exclude") return { kind: "excluded", what: normKw(k), text: `“${k}” is excluded in this client's Keyword Review${d.reason && d.reason in EXCLUDE_REASON_LABEL ? ` (${EXCLUDE_REASON_LABEL[d.reason as ExcludeReason].toLowerCase()})` : ""}.` };
    const b = rule(k) ?? all(k);
    return b ? { kind: b.reason === "competitor" ? "competitor" : b.reason === "not_sold" ? "not_sold" : b.reason === "avoid_list" ? "never_say" : "excluded", what: b.rule, text: b.why.startsWith(`“${k}”`) ? b.why : `“${k}”: ${b.why}` } : null;
  };
  const pageFor = (k: string) => { const d = decided.get(normKw(k)); return d?.verdict === "keep" ? d.page : null; };
  const said = (line: string, short: boolean, context = ""): AdviceHit[] => {
    const out: AdviceHit[] = [];
    if (!DENIES.test(line)) {
      // A title that is itself a keyword a person kept is fine. Every rule a line breaks is named, so one that somebody accepted never hides another.
      const broken = short ? all : spoken, named = new Set<string>();
      if (decided.get(normKw(line))?.verdict !== "keep") for (let b = broken(line); b && named.size < 4; b = broken(line, named)) { named.add(b.rule); out.push({ kind: b.reason === "competitor" ? "competitor" : b.reason === "not_sold" ? "not_sold" : "never_say", what: b.rule, text: `${b.why} Found in “${cut(line)}”.` }); }
      for (const x of sayings) if (x.re.test(line)) out.push({ kind: "never_say", what: x.what, text: `${x.text} Found in “${cut(line)}”.` });
      for (const x of noProof) if (x.re.test(line)) out.push({ kind: "proof", what: x.what, text: `Mentions ${x.what}, but the client profile has none. Found in “${cut(line)}”.` });
    }
    if (short && !out.some((h) => h.kind === "never_say")) for (const x of bans) {
      const words = breaksBan(x, line);
      if (words && !chosen(words, line) && ruleApplies(x.only, products, line, words, context)) out.push({ kind: "never_say", what: x.line.toLowerCase(), text: `Breaks the client's rule “${cut(x.line, 140)}” (“${x.box}” in the client profile). Found in “${cut(line)}”.` });
    }
    const s = scripts.find((x) => x.re.test(line));
    if (s) out.push({ kind: "language", what: s.name, text: `Written in ${s.name}, but the client's content languages are: ${cut(p.languages!, 60)}.` });
    return out;
  };
  return {
    known: { profile: Boolean(p.avoid?.trim() || p.compliance?.trim() || p.antiOffer?.trim() || p.offerings?.trim() || c.rules.length), keywords: c.keywords.some((k) => k.verdict === "keep" || k.verdict === "exclude") },
    keyword, pageFor,
    check(s) {
      const out: AdviceHit[] = [], main = s.keywords?.find((k) => k.trim());
      if (main) {
        const k = keyword(main), page = pageFor(main);
        if (k) out.push(k);
        else if (page && (s.newPage || (s.page && plainUrl(s.page) !== plainUrl(page)))) out.push({ kind: "other_page", what: normKw(main), text: `The page approved for “${main}” is ${page}. ${s.newPage ? "Improve that page instead of making a new one." : "Work on that page instead."}` });
      }
      // What the page is about: its address, its keyword and the rest of the snippet. The client's name at the end of a title says nothing.
      const lines = sentences(s.title ?? ""), own = normKw(c.name), context = [pagePath(s.page), ...(s.keywords ?? []).slice(0, 1), ...lines.filter((l) => normKw(l) !== own)].join("\n");
      for (const line of lines) out.push(...said(line, true, context));
      for (const line of sentences(s.text ?? "")) out.push(...said(line, false));
      const seen = new Set<string>();
      return out.filter((h) => !seen.has(`${h.kind}|${h.what}`) && seen.add(`${h.kind}|${h.what}`)).slice(0, 8);
    },
    remind(s) {
      const words = new Set([...spelt(s), ...wordKeys(s).map(oneSpelling)].filter((w) => w.length > 2));
      // A rule about a quoted phrase concerns only text with that phrase; any other rule needs a word of its own in common.
      return [...new Set(reminders.filter((r) => (r.phrases.length ? r.phrases.some((x) => x.every((w) => words.has(w))) : r.own.some((w) => words.has(w)))).map((r) => r.text))].slice(0, 2);
    },
  };
}

/** Problems a change adds: what the page already says today was not put there by this draft. */
export function newHits(a: Advice, after: Suggestion, before: Suggestion): AdviceHit[] {
  const old = new Set(a.check({ title: before.title, text: before.text, page: before.page }).map((h) => `${h.kind}|${h.what}`));
  return a.check(after).filter((h) => !old.has(`${h.kind}|${h.what}`));
}

/** What one title and description break. Every option is judged on its own, so a clean one can still be used. */
export const snippetHits = (a: Advice, v: { title: string; description: string; keyword?: string; page?: string }) => a.check({ title: `${v.title}\n${v.description}`, keywords: v.keyword ? [v.keyword] : [], page: v.page || null });

/** Website fields with words a visitor or Google reads. */
export const WORDED = new Set(["title", "meta", "h1", "og_title", "og_description", "alt", "content", "site_file"]);
/** The new and old words of a website draft. A page plan is a list of edits; other drafts are plain text or HTML. */
export function changeText(field: string, before: string, after: string, page?: string): { after: Suggestion; before: Suggestion } {
  if (field !== "content" && field !== "site_file") return { after: { title: after, page }, before: { title: before, page } };
  try {
    const plan = JSON.parse(after) as { edits?: { before?: string; after?: string }[] };
    if (Array.isArray(plan.edits)) return { after: { text: plan.edits.map((e) => e.after ?? "").join("\n") }, before: { text: plan.edits.map((e) => e.before ?? "").join("\n") } };
  } catch { /* plain text */ }
  return { after: { text: after }, before: { text: before } };
}
export const changeHits = (a: Advice, ch: { field: string; before: string; after: string; url?: string }) => { if (!WORDED.has(ch.field) || !ch.after) return []; const t = changeText(ch.field, ch.before, ch.after, ch.url); return newHits(a, t.after, t.before); };

export type IdeaLike = { type: string; title: string; brief?: string | null; keywords?: string[] | null; data?: Record<string, unknown> | null };
/** An idea as the check sees it. The keyword comes from the idea, or from the page work it was written for. */
export function ideaSuggestion(i: IdeaLike): Suggestion {
  const d = i.data ?? {}, page = typeof d.page === "string" ? d.page : typeof d.sourceUrl === "string" ? d.sourceUrl : null, target = typeof d.targetKeyword === "string" ? d.targetKeyword : null;
  const article = typeof d.article === "string" ? d.article : "";
  // The current title of a page being rewritten is what is there today, not a suggestion.
  const title = i.type === "ctr_rewrite" ? ((d.variants ?? []) as { title?: string; description?: string }[]).map((v) => `${v.title ?? ""}\n${v.description ?? ""}`).join("\n") : [i.title, d.title, d.metaDescription].filter((x) => typeof x === "string").join("\n");
  return { title, text: i.type === "ctr_rewrite" ? "" : `${i.brief ?? ""}\n${article}`, keywords: target ? [target] : i.keywords ?? [], page, newPage: i.type === "blog" && !page };
}
export const NO_RULES = "This client has no profile rules or keyword decisions yet, so these were not checked against any.";
