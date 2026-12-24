/**
 * Does a suggestion fit this client? One check for every idea, title, refresh, article and near-win search.
 * It knows only what the client's own profile, keyword decisions and page map say; there is no shared list of banned words,
 * so the same search can be right for one client and wrong for another.
 * Pure (no server imports) so scripts/test-advice-rules.mjs can import it.
 */
import type { BusinessProfile } from "./business-profile";
import { clientRuleFor, profileFilter, wordKeys, type ClientRule } from "./seo-profile-rules";
import { EXCLUDE_REASON_LABEL, normKw, type ExcludeReason } from "./seo-sop-keywords";
import { topicWords } from "./seo-safe-rules";
import { plainUrl } from "./spam-rules";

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
  /** The client's own rules that concern this search or title, in the client's words. */
  remind(s: string): string[];
};

/** Proof a business has to have before anyone writes about it. */
const PROOF: { what: string; re: RegExp; has: RegExp }[] = [
  { what: "testimonials", re: /\b(testimonials?|customer (?:reviews?|quotes?|stories)|client (?:reviews?|quotes?|stories)|reviews? from (?:customers|clients))\b/i, has: /\b(testimonials?|reviews?|rated|ratings?|customer stories)\b/i },
  { what: "case studies", re: /\b(case stud(?:y|ies)|success stor(?:y|ies))\b/i, has: /\b(case stud(?:y|ies)|success stor(?:y|ies)|project examples?)\b/i },
  { what: "awards", re: /\b(award[- ]winning|awards?|awarded)\b/i, has: /\baward/i },
  { what: "statistics", re: /\b(statistics|stats|\d+(?:\.\d+)?\s?% of (?:our |all )?(?:customers|clients|buyers|users|people|businesses)|(?:over|more than)?\s?\d[\d,]*\+? (?:happy|satisfied) (?:customers|clients|users))/i, has: /\d/ },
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
/** "We are not an authorised centre" obeys the rule it mentions. */
const DENIES = /\b(?:not|never|no|isn'?t|aren'?t|don'?t|doesn'?t|without|avoid|unlike|instead of|rather than)\b/i;
const sentences = (s: string) => s.replace(/<[^>]+>/g, " ").split(/(?<=[.!?])\s+|\n+|\s[|–—]\s/).map((x) => x.trim()).filter(Boolean).slice(0, 2000);
const cut = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s.replace(/[.\s]+$/, ""));
const ruleLines = (s: string | undefined) => (s ?? "").split(/[\n;]+|(?<=[.!?])\s+/).map((x) => x.trim()).filter((x) => x.length > 3);

export function adviceFor(c: AdviceClient): Advice {
  const p = c.profile ?? {}, base = { name: c.name, website: c.website, services: c.services };
  const all = profileFilter({ ...base, profile: p }), spoken = profileFilter({ ...base, profile: { ...p, antiOffer: "" } }), rule = clientRuleFor(c.rules);
  const decided = new Map(c.keywords.map((k) => [normKw(k.keyword), k]));
  const proofText = [p.keyFacts, p.compliance, p.differentiators, p.pricing, p.offerings].filter(Boolean).join("\n");
  const noProof = PROOF.filter((x) => !x.has.test(proofText)), scripts = p.languages?.trim() ? SCRIPTS.filter((s) => !s.languages.test(p.languages!)) : [];
  const reminders = [...ruleLines(p.avoid), ...ruleLines(p.compliance)].map((line) => ({ line, words: new Set(topicWords(line)) }));

  const keyword = (k: string): AdviceHit | null => {
    const d = decided.get(normKw(k));
    // A person's decision on this exact search wins over the general rules.
    if (d?.verdict === "keep") return null;
    if (d?.verdict === "exclude") return { kind: "excluded", what: normKw(k), text: `“${k}” is excluded in this client's Keyword Review${d.reason && d.reason in EXCLUDE_REASON_LABEL ? ` (${EXCLUDE_REASON_LABEL[d.reason as ExcludeReason].toLowerCase()})` : ""}.` };
    const b = rule(k) ?? all(k);
    return b ? { kind: b.reason === "competitor" ? "competitor" : b.reason === "not_sold" ? "not_sold" : b.reason === "avoid_list" ? "never_say" : "excluded", what: b.rule, text: `“${k}”: ${b.why}` } : null;
  };
  const pageFor = (k: string) => { const d = decided.get(normKw(k)); return d?.verdict === "keep" ? d.page : null; };
  const said = (line: string, short: boolean): AdviceHit[] => {
    const out: AdviceHit[] = [];
    if (!DENIES.test(line)) {
      const b = (short ? all : spoken)(line);
      // A title that is itself a keyword a person kept is fine.
      if (b && decided.get(normKw(line))?.verdict !== "keep") out.push({ kind: b.reason === "competitor" ? "competitor" : b.reason === "not_sold" ? "not_sold" : "never_say", what: b.rule, text: `${b.why} Found in “${cut(line)}”.` });
      for (const x of noProof) if (x.re.test(line)) out.push({ kind: "proof", what: x.what, text: `Mentions ${x.what}, but the client profile has none. Found in “${cut(line)}”.` });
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
      for (const line of sentences(s.title ?? "")) out.push(...said(line, true));
      for (const line of sentences(s.text ?? "")) out.push(...said(line, false));
      const seen = new Set<string>();
      return out.filter((h) => !seen.has(`${h.kind}|${h.what}`) && seen.add(`${h.kind}|${h.what}`)).slice(0, 8);
    },
    remind(s) {
      const words = new Set([...topicWords(s), ...wordKeys(s)].filter((w) => w.length > 2));
      return reminders.filter((r) => [...r.words].some((w) => words.has(w))).map((r) => r.line).slice(0, 2);
    },
  };
}

/** Problems a change adds: what the page already says today was not put there by this draft. */
export function newHits(a: Advice, after: Suggestion, before: Suggestion): AdviceHit[] {
  const old = new Set(a.check({ title: before.title, text: before.text }).map((h) => `${h.kind}|${h.what}`));
  return a.check(after).filter((h) => !old.has(`${h.kind}|${h.what}`));
}

/** Website fields with words a visitor or Google reads. */
export const WORDED = new Set(["title", "meta", "h1", "og_title", "og_description", "alt", "content", "site_file"]);
/** The new and old words of a website draft. A page plan is a list of edits; other drafts are plain text or HTML. */
export function changeText(field: string, before: string, after: string): { after: Suggestion; before: Suggestion } {
  if (field !== "content" && field !== "site_file") return { after: { title: after }, before: { title: before } };
  try {
    const plan = JSON.parse(after) as { edits?: { before?: string; after?: string }[] };
    if (Array.isArray(plan.edits)) return { after: { text: plan.edits.map((e) => e.after ?? "").join("\n") }, before: { text: plan.edits.map((e) => e.before ?? "").join("\n") } };
  } catch { /* plain text */ }
  return { after: { text: after }, before: { text: before } };
}
export const changeHits = (a: Advice, ch: { field: string; before: string; after: string }) => { if (!WORDED.has(ch.field) || !ch.after) return []; const t = changeText(ch.field, ch.before, ch.after); return newHits(a, t.after, t.before); };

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
