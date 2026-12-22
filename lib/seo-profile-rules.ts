/**
 * The client profile as a keyword filter: products never sold, things never to say or claim, and competitor brands.
 * Reads the profile's own sentences ("never offer empty cartons or bottles") into short terms, and decides when the
 * profile needs a person's check before page briefs. Pure (no server imports) so scripts/test-seo-profile-rules.mjs can import it.
 */
import { PROFILE_FIELDS, type BusinessProfile } from "./business-profile";
import { PLACES, isRealKeyword, normKw, type ExcludeReason } from "./seo-sop-keywords";

// ─── Terms from the profile ─────────────────────────────
const singular = (w: string) => (w.length > 4 && /(x|ch|sh|ss)es$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);
const plain = (s: string) => normKw(s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[-–—+&]/g, " "));
const wordsOf = (s: string) => plain(s).split(" ").filter(Boolean).map(singular);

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
    // "bottle or carton manufacturers" means bottle manufacturers, not every bottle.
    const role = /\s(manufacturers?|makers?|manufacturing|making|factory|factories|suppliers?|dealers?|traders?|recycling|printing|machines?)$/i.exec(pieces[pieces.length - 1])?.[1];
    for (const [i, raw] of pieces.entries()) {
      const piece = role && i < pieces.length - 1 && !new RegExp(`\\b${role}$`, "i").test(raw.trim()) ? `${raw.trim()} ${role}` : raw;
      let t = piece.trim(), before = "";
      while (t !== before) { before = t; t = t.replace(LEAD, "").replace(TAIL, "").trim(); }
      let w = wordsOf(t);
      // "empty cartons or bottles" means empty bottles, not every bottle.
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
export type ProfileBlock = { reason: Extract<ExcludeReason, "not_sold" | "avoid_list" | "competitor">; why: string };
export type FilterInput = { name: string; website?: string | null; profile: BusinessProfile | null | undefined; services: string[] };

/** Other words searchers use for a word on the never-sell list. One way only: "coffee maker" is not a coffee manufacturer. */
const ALSO: Record<string, string[]> = { manufacturer: ["maker", "manufacturing", "manufacture", "factory", "producer", "making"], manufacturing: ["maker", "manufacturer", "manufacture", "factory", "producer", "making"], empty: ["blank", "khali", "unfilled"], wholesale: ["wholesaler"], wholesaler: ["wholesale"] };
/** Words that mean the same before or after the product: "empty bottle", "bottle empty". */
const ANY_ORDER = /^(empty|blank|used|raw|loose|wholesale|manufacturer|manufacturing)$/;
const isWord = (x: string, w: string) => x === w || !!ALSO[w]?.includes(x);
/** The term's words in order, with at most two words between them; "plastic free" and "non plastic" are not "plastic". */
function hasTerm(kw: string[], term: string[]): boolean {
  if (inOrder(kw, term)) return true;
  return term.length === 2 && term.some((w) => ANY_ORDER.test(w)) && inOrder(kw, [term[1], term[0]]);
}
function inOrder(kw: string[], term: string[]): boolean {
  for (let start = 0; start < kw.length; start++) {
    if (!isWord(kw[start], term[0])) continue;
    let at = start, ok = true;
    for (const w of term.slice(1)) { const next = kw.findIndex((x, i) => i > at && i <= at + 3 && isWord(x, w)); if (next < 0) { ok = false; break; } at = next; }
    const negated = /^(non|no|not|without|zero)$/.test(kw[start - 1] ?? "") || (kw[at + 1] === "free" && term.at(-1) !== "free") || (term.length > 1 && kw[start + 1] === "free" && term[1] !== "free");
    if (ok && !negated) return true;
  }
  return false;
}

const offerLines = (f: Pick<FilterInput, "profile" | "services">) => [...f.services, ...(f.profile?.offerings ?? "").split("\n").filter((l) => !/\b(never|no|not|don'?t)\b/i.test(l))];
/** The terms the filter works with, and those left out because the client also lists them as sold (a contradiction for a person). */
export function readAvoid(f: Pick<FilterInput, "profile" | "services">) {
  const offers = offerLines(f).map(wordsOf), all = avoidTerms(f.profile).map((t) => ({ ...t, words: t.term.split(" ") }));
  const sold = (t: { words: string[] }) => offers.some((o) => hasTerm(o, t.words));
  return { active: all.filter((t) => !sold(t)), alsoSold: all.filter(sold).map((t) => t.term) };
}

const PLAIN_WORDS = new Set("price cost rate quote buy order online shop store near me nearby best top in for of the a an and with to from by on at is are how what which where why who can do does i my wholesale bulk supplier manufacturer company provider dealer distributor distributorship dealership agency franchise trader vendor exporter service brand list custom customized customised personalized personalised branded private label small large big mini new cheap affordable premium quality delivery today hai ka ki ke kya kaise size type use benefit design wanted become opportunity business".split(" "));
/** Whether every word is something the client offers, an area or a plain search word. "plastic water bottle" is not, for a client selling paper bottles. */
export function offerMatch(f: FilterInput & { areas: string[]; segments: string[]; alternatives: string[] }): (keyword: string) => boolean {
  const names = new Set(f.services.flatMap(wordsOf)), other = new Set(f.alternatives.flatMap(wordsOf)), offers = new Set(offerLines(f).flatMap(wordsOf).filter((w) => !PLAIN_WORDS.has(w)));
  const known = new Set([...offers, ...wordsOf(f.profile?.keywords ?? "")].filter((w) => names.has(w) || !other.has(w)));
  for (const w of [...f.areas, ...f.segments, ...PLACES, f.name].flatMap(wordsOf)) known.add(w);
  return (keyword) => { const kw = wordsOf(keyword); return kw.some((w) => offers.has(w)) && kw.every((w) => known.has(w) || PLAIN_WORDS.has(w) || !isRealKeyword(w)); };
}

/** Why the client's profile rules a keyword out, or null. Built once per client, then asked per keyword. */
export function profileFilter(f: FilterInput): (keyword: string) => ProfileBlock | null {
  const avoid = readAvoid(f).active;
  const own = new Set(wordsOf([f.profile?.offerings, f.profile?.keywords, ...f.services].filter(Boolean).join(" ")));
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
  return (keyword) => {
    const raw = plain(keyword).split(" ").filter(Boolean), kw = raw.map(singular);
    const brand = brands.find((b) => namesBrand(raw, b));
    if (brand) return { reason: "competitor", why: `Names “${brand}”, a competitor in the client profile.` };
    // "paper cups vs plastic cups" compares with what isn't sold or said: a buyer still choosing.
    const compares = raw.some((w) => /^(vs|versus|alternatives?|instead|replacement|difference|compared?|comparison)$/.test(w));
    const hit = avoid.find((t) => !compares && hasTerm(kw, t.words));
    if (!hit) return null;
    return { reason: hit.reason, why: hit.reason === "not_sold" ? `“${hit.term}” is on the profile's never-sell list.` : `“${hit.term}” is on the profile's never-say list.` };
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
