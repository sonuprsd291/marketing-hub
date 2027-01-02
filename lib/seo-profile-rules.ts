/**
 * The client profile as a keyword filter: products never sold, things never to say or claim, and competitor brands.
 * Reads the profile's own sentences ("never offer used widgets or gadgets") into short terms, and decides when the
 * profile needs a person's check before page briefs. Pure (no server imports) so scripts/test-seo-profile-rules.mjs can import it.
 */
import { PROFILE_FIELDS, type BusinessProfile } from "./business-profile";
import { PLACES, isRealKeyword, normKw, otherNames, singular, type ExcludeReason } from "./seo-sop-keywords";

// ─── Terms from the profile ─────────────────────────────
const plain = (s: string) => normKw(s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[-–—+&]/g, " "));
const wordsOf = (s: string) => plain(s).split(" ").filter(Boolean).map(singular);
/** A word with its ending taken off, so "repairing" meets "repair" and "cookie" meets "cookies". */
const key = (w: string) => { const s = singular(w).replace(/ie$/, "y"); return (/ing$/.test(s) && s.length >= 7 ? s.slice(0, -3) : s).replace(/(?<=\w{4})e$/, ""); };
/** The words of a phrase in a form that can be compared: singular, without -ing. */
export const wordKeys = (s: string) => wordsOf(s).map(key);
/** One spelling for British and American English, only to compare words: "authorised centre" meets "authorized center". */
export const oneSpelling = (w: string) => w.replace(/^(cent|lit|met|fib|theat)re$/, "$1er").replace(/^(col|flav|fav|hon|lab|od|behavi|neighb|hum|vap|harb)our/, "$1or").replace(/(?<=[a-z]{4})is(e|ed|er|ing|ation)$/, "iz$1").replace(/(?<=[a-z]{3})ys(e|ed|er|ing)$/, "yz$1");

const LEAD = /^(?:(?:please|always|absolutely|strictly|never|no|not|don'?t|do not|avoid|any|to|the|our|a|an|we|be|as|or|and)\s+|(?:say(?:ing)?|mention(?:ing)?|claim(?:ing)?|us(?:e|ing)|sell(?:ing)?|offer(?:ing)?|promot(?:e|ing)|suppl(?:y|ying)|mak(?:e|ing)|provid(?:e|ing)|writ(?:e|ing)|target(?:ing)?)\s+)/i;
/** "Never call the product Tetra Pak" is about wording: people still search for it, and a page can answer them. */
const NAMING = /\b(?:call|describ|refer|label)(?:e|ing|ring|ling)?\s+(?:to\s+)?(?:(?:the|our|your)\s+)?(?:products?|packs?|it|them|this|us|ourselves)\b/i;
const TAIL = /\s+(?:offers?|claims?|enquir(?:y|ies)|inquir(?:y|ies)|searches|keywords?|buyers?|requests?|wording|language)$/i;
/** Words that on their own describe a search or a rule, never a product or claim to drop. */
const TOO_WIDE = new Set("price pricing cost rate quality statistic number moq discount offer claim name competitor best supplier manufacturer company india online product service brand word topic promise".split(" "));

function termsIn(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.replace(/\([^)]*\)/g, " ").split(/[\n;,.:]+|\s[–—]\s/)) {
    const part = raw.replace(/\b(?:unless|until|except|without|because|when|if)\b.*$/i, "").replace(/[“”"'‘]/g, (m) => (m === "'" ? m : "")).trim();
    if (NAMING.test(part)) continue;
    let prefix: string[] = [];
    const pieces = part.split(/\s*\/\s*|\s+(?:or|and|nor)\s+/i);
    // "widget or gadget makers" means widget makers, not every widget.
    const role = /\s(manufacturers?|makers?|manufacturing|making|factory|factories|suppliers?|dealers?|traders?|recycling|printing|machines?)$/i.exec(pieces[pieces.length - 1])?.[1];
    for (const [i, raw] of pieces.entries()) {
      const piece = role && i < pieces.length - 1 && !new RegExp(`\\b${role}$`, "i").test(raw.trim()) ? `${raw.trim()} ${role}` : raw;
      let t = piece.trim(), before = "";
      while (t !== before) { before = t; t = t.replace(LEAD, "").replace(TAIL, "").trim(); }
      let w = wordsOf(t);
      // "used widgets or gadgets" means used gadgets, not every gadget.
      if (w.length === 1 && prefix.length) w = [...prefix, ...w]; else prefix = w.slice(0, -1);
      if (!w.length || w.length > 4 || (w.length === 1 && (w[0].length < 3 || TOO_WIDE.has(w[0]))) || !isRealKeyword(w.join(" "))) continue;
      out.push(w.join(" "));
    }
  }
  return out;
}
/** "Never claim …", "do not offer …" sentences inside a field that also holds other notes. */
const rulesIn = (text: string) => [...text.matchAll(/\b(?:never|do not|don'?t)\s+(?:say|mention|claim|use|sell|offer|promote|supply)\s+([^.;\n]+)/gi)].map((m) => m[1]).join("\n");

export type AvoidTerm = { term: string; reason: Extract<ExcludeReason, "not_sold" | "avoid_list"> };
/** What the profile says never to sell, say or claim, as short terms. */
export function avoidTerms(p: BusinessProfile | null | undefined): AvoidTerm[] {
  const seen = new Set<string>(), out: AvoidTerm[] = [];
  const add = (reason: AvoidTerm["reason"], terms: string[]) => { for (const term of terms) if (!seen.has(term)) { seen.add(term); out.push({ term, reason }); } };
  add("not_sold", termsIn(p?.antiOffer ?? ""));
  add("avoid_list", [...termsIn(p?.avoid ?? ""), ...termsIn(rulesIn(p?.compliance ?? ""))]);
  return out.slice(0, 80);
}

const LEGAL = new Set("pvt private ltd limited llp llc inc co company corp corporation the and group".split(" "));
/** Competitor names and domains: "Brand A / Brand B (Rajkot); brandc.com" → brand a, brand b, brandc. Descriptions ("local bottlers") are left out. */
export function competitorBrands(p: BusinessProfile | null | undefined): string[] {
  const out = new Set<string>();
  for (const raw of (p?.competitors ?? "").replace(/https?:\/\//gi, "").replace(/\([^)]*\)/g, " ").split(/[\n;,|]+|\s\/\s/)) {
    const t = raw.trim().replace(/\.$/, "");
    const host = /^(?:www\.)?([a-z0-9-]+)(?:\.[a-z0-9-]+)+(?:\/\S*)?$/i.exec(t);
    const w = host ? [host[1].toLowerCase().replace(/-/g, "")] : plain(t).split(" ").filter((x) => x && !LEGAL.has(x));
    if (!w.length || w.length > 4 || w.join("").length < 3 || w.some((x) => /^(on|from|like|other|local|various|any|etc|sellers?|suppliers?|manufacturers?|competitors?|none)$/.test(x))) continue;
    out.add(w.join(" "));
  }
  return [...out].slice(0, 40);
}

// ─── The filter ─────────────────────────────────────────
export type ProfileBlock = { reason: ExcludeReason; why: string; /** The term that blocked it. */ rule: string };
export type FilterInput = { name: string; website?: string | null; profile: BusinessProfile | null | undefined; services: string[] };

/** The same trade in another word. One way only: a client's "coffee maker" is not a coffee manufacturer. */
const MAKES = ["maker", "manufacturing", "manufacture", "manufacturer", "factory", "producer", "making"];
const ALSO: Record<string, string[]> = { manufacturer: MAKES, manufacturing: MAKES, wholesale: ["wholesaler"], wholesaler: ["wholesale"] };
/** Who sells it. "Wholesale" or "bulk" say how it is sold, so those terms block the client's own product too. */
const SELLS = ["supplier", "company", "provider", "trader", "vendor", "exporter", "dealer"];
const NEGATES = /^(non|no|not|without|zero)$/;
/** Words written together or apart: "note book" and "notebook" are the same. */
function joined(kw: string[], term: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < kw.length; i++) {
    const split = term.findIndex((w, t) => t + 1 < term.length && w + term[t + 1] === kw[i]);
    if (split >= 0) out.push(term[split], term[split + 1]);
    else if (kw[i + 1] && term.includes(kw[i] + kw[i + 1])) out.push(kw[i] + kw[++i]);
    else out.push(kw[i]);
  }
  return out;
}
/** Every word of the term, in any order, singular or plural, with at most two other words between neighbours. "plastic free" and "non plastic" are not "plastic". */
function hasTerm(raw: string[], term: string[]): boolean {
  const kw = joined(raw, term), same = (x: string, w: string) => oneSpelling(x) === oneSpelling(w) || !!ALSO[w]?.includes(x) || (term.length > 1 && key(x) === key(w));
  for (let start = 0; start < kw.length; start++) {
    const left = [...term], at: number[] = [];
    for (let i = start; i < kw.length && left.length && (!at.length || i <= at[at.length - 1] + 3); i++) { const hit = left.findIndex((w) => same(kw[i], w)); if (hit >= 0) { left.splice(hit, 1); at.push(i); } else if (!at.length) break; }
    if (left.length || !at.length) continue;
    if (!NEGATES.test(kw[at[0] - 1] ?? "") && (term.includes("free") || !at.some((i) => kw[i + 1] === "free"))) return true;
  }
  return false;
}

const offerLines = (f: Pick<FilterInput, "profile" | "services">) => [...f.services, ...(f.profile?.offerings ?? "").split("\n").filter((l) => !/\b(never|no|not|don'?t)\b/i.test(l))];
const PLAIN_WORDS = new Set("price cost rate quote buy order online shop store near me nearby best top in for of the a an and with to from by on at is are how what which where why who can do does i my wholesale bulk supplier manufacturer company provider dealer distributor distributorship dealership agency franchise trader vendor exporter service brand list custom customized customised personalized personalised branded private label small large big mini new cheap affordable premium quality delivery today hai ka ki ke kya kaise size type use benefit design wanted become opportunity business".split(" "));
/** The terms the filter works with, those left out because the client also lists them as sold (a contradiction for a person), and single words too common to block on. */
export function readAvoid(f: Pick<FilterInput, "profile" | "services">) {
  const offers = offerLines(f).map(wordsOf), all = avoidTerms(f.profile).map((t) => ({ ...t, words: t.term.split(" ") }));
  const common = (t: (typeof all)[number]) => t.reason === "not_sold" && t.words.length === 1 && PLAIN_WORDS.has(t.words[0]), sold = (t: { words: string[] }) => offers.some((o) => hasTerm(o, t.words));
  return { active: all.filter((t) => !common(t) && !sold(t)), alsoSold: all.filter((t) => !common(t) && sold(t)).map((t) => t.term), tooCommon: all.filter(common).map((t) => t.term) };
}

/** Whether every word is something the client offers, an area or a plain search word. "plastic water bottle" is not, for a client selling paper bottles. */
export function offerMatch(f: FilterInput & { areas: string[]; segments: string[]; alternatives: string[] }): (keyword: string) => boolean {
  const names = new Set(f.services.flatMap(wordsOf)), other = new Set(f.alternatives.flatMap(wordsOf)), offers = new Set(offerLines(f).flatMap(wordsOf).filter((w) => !PLAIN_WORDS.has(w)));
  const known = new Set([...offers, ...wordsOf(f.profile?.keywords ?? "")].filter((w) => names.has(w) || !other.has(w)));
  for (const w of [...f.areas, ...otherNames(f.areas), ...f.segments, ...PLACES, f.name].flatMap(wordsOf)) known.add(w);
  return (keyword) => { const kw = wordsOf(keyword); return kw.some((w) => offers.has(w)) && kw.every((w) => known.has(w) || PLAIN_WORDS.has(w) || !isRealKeyword(w)); };
}

/** Why the client's profile rules a keyword out, or null. Built once per client, then asked per keyword. `except`: rules already named, to hear the next one. */
export function profileFilter(f: FilterInput): (keyword: string, except?: Set<string>) => ProfileBlock | null {
  const avoid = readAvoid(f).active;
  const own = new Set(wordsOf([f.profile?.offerings, f.profile?.keywords, ...f.services].filter(Boolean).join(" ")));
  // "bottle manufacturers" is never sold, but "paper bottle manufacturers" looks for the client's own paper bottles.
  const names = f.services.map((s) => wordsOf(s).filter((w) => !PLAIN_WORDS.has(w))), role = (w: string) => MAKES.includes(w) || SELLS.includes(w);
  const ownProduct = (kw: string[], term: string[]) => { const what = term.filter((w) => !role(w)); return what.length > 0 && what.length < term.length && names.some((n) => n.length > what.length && what.every((w) => n.includes(w)) && n.every((w) => kw.includes(w))); };
  const mine = [plain(f.name).replace(/ /g, ""), (f.website ?? "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(".")[0].replace(/-/g, "")].filter((x) => x.length >= 3);
  const brands = competitorBrands(f.profile).filter((b) => !mine.includes(b.replace(/ /g, "")));
  const namesBrand = (raw: string[], brand: string) => {
    const joined = brand.replace(/ /g, "");
    // One word is the name itself. Spaced out, it needs a word the client doesn't use: "water box" is a product even when a rival is called Waterbox.
    for (let i = 0; i < raw.length; i++) for (let j = i, run = ""; j < raw.length && run.length < joined.length; j++) {
      run += raw[j];
      if (run === joined && (i === j ? !own.has(singular(raw[i])) : raw.slice(i, j + 1).some((w) => !own.has(singular(w))))) return true;
    }
    return false;
  };
  return (keyword, except) => {
    const raw = plain(keyword).split(" ").filter(Boolean), kw = raw.map(singular);
    const brand = brands.find((b) => !except?.has(b) && namesBrand(raw, b));
    if (brand) return { reason: "competitor", why: `Names “${brand}”, a competitor in the client profile.`, rule: brand };
    // "paper cups vs plastic cups" compares with what isn't sold or said: a buyer still choosing.
    const compares = raw.some((w) => /^(vs|versus|alternatives?|instead|replacement|difference|compared?|comparison)$/.test(w));
    const hit = avoid.find((t) => !compares && !except?.has(t.term) && hasTerm(kw, t.words) && !ownProduct(kw, t.words));
    if (!hit) return null;
    return { reason: hit.reason, why: hit.reason === "not_sold" ? `“${hit.term}” is on the profile's never-sell list.` : `“${hit.term}” is on the profile's never-say list.`, rule: hit.term };
  };
}

/** “Always exclude this for this client”: a word or phrase a person chose while deciding keywords. */
export type ClientRule = { word: string; reason: ExcludeReason; by: string; at: string };
/** The rule a keyword falls under: the rule's words, next to each other and in that order, singular or plural. */
export function clientRuleFor(rules: ClientRule[] | null | undefined): (keyword: string) => ProfileBlock | null {
  const list = (rules ?? []).map((r) => ({ ...r, words: wordKeys(r.word).map(oneSpelling) })).filter((r) => r.words.length);
  return (keyword) => {
    if (!list.length) return null;
    const kw = wordKeys(keyword).map(oneSpelling), hit = list.find((r) => kw.some((_, i) => r.words.every((w, j) => kw[i + j] === w)));
    return hit ? { reason: hit.reason, why: `“${hit.word}” is always excluded for this client.`, rule: hit.word } : null;
  };
}

// ─── Profile review before briefs ───────────────────────
export const PROFILE_REVIEW_DAYS = 90;
/** Changes whenever the profile text changes. */
export function profileKey(p: BusinessProfile | null | undefined): string {
  const text = PROFILE_FIELDS.map((f) => `${f.key}:${(p?.[f.key] ?? "").replace(/\s+/g, " ").trim()}`).join("|");
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return `${h.toString(36)}-${text.length}`;
}
export type ProfileReview = { at: string; by: string; key: string };
/** Whether a person confirmed this version of the profile recently enough to write briefs from it. */
export function reviewState(r: ProfileReview | null | undefined, p: BusinessProfile | null | undefined, now = Date.now()): { ok: boolean; why: string } {
  if (!r?.at) return { ok: false, why: "Nobody has checked this client's profile yet." };
  if (r.key !== profileKey(p)) return { ok: false, why: `The profile changed after ${r.by} checked it.` };
  if (now - Date.parse(r.at) > PROFILE_REVIEW_DAYS * 864e5) return { ok: false, why: `${r.by} checked the profile more than ${PROFILE_REVIEW_DAYS} days ago.` };
  return { ok: true, why: `Checked by ${r.by}.` };
}
