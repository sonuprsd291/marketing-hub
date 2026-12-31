/**
 * Reads a search into what decides its page: the kind of search, the service and the area. Searches with the same reading
 * are one group, whatever their word order, plural, size, price word, spelling or synonym. Every word comes from the
 * client's own services, areas, name and pages; the lists here are plain English buying and question words only.
 * Pure (no server imports) so scripts/test-seo-map-rules.mjs can import it.
 */
import { sumVolumes } from "./seo-number-rules";
import { DEALER, PLACES, SAME_CITY, normKw, singular } from "./seo-sop-keywords";

export type SearchKind = "brand" | "buy" | "list" | "question" | "partner";
export const KIND_LABEL: Record<SearchKind, string> = { brand: "brand name", buy: "buying", list: "“best” and comparison", question: "question", partner: "partner and dealer" };
export type GroupContext = {
  /** The business name and its website name. */ brand: string[];
  areas: string[];
  services: { id: string; name: string }[];
  /** Words that mean the same for this client. The first of each set is used. */ synonyms?: string[][];
  /** Words seen in the client's services, pages and keywords: used to spot misspellings and joined words. */ vocabulary?: string[];
};
export type Reading = { kind: SearchKind; area: string | null; words: string[]; head: string | null; serviceId: string | null; serviceWords: string[]; key: string };

const set = (s: string) => new Set(s.split(" "));
const FILLER = set("a an and at by for from in is it its of on or our the to with your my i we me you be do does did can could should will would no not any some this that these those get need want near nearby around here local india indian per");
const BUY = set("price cost rate charge pricing quote quotation buy purchase order online shop store supplier manufacturer manufacturing maker company firm provider wholesaler wholesale exporter trader vendor seller sale service agency bulk cheap cheapest affordable budget lowest low discount offer deal available delivery size sizes small medium large mini big set pair combo");
const LIST = set("best top leading famous popular brand list vs versus comparison compare comparing review rating alternative ranking ranked");
const ASK = set("how what why when which who where whose is are can does do should will");
const LEARN = /\b(how to|guide|tips?|ideas?|meaning|benefits?|advantages?|disadvantages?|difference|types? of|what is|tutorial|explained|examples?|checklist)\b/;
const LEARN_ONLY = set("guide tip idea meaning tutorial explained example checklist");
const PRICE = /\b(prices?|costs?|rates?|charges|pricing|quotes?|quotation)\b/;
const PARTNER = /\b(partners?|partnership|resellers?|become an? \w+|agency opportunity)\b/;
const PARTNER_WORD = /^(partner|partnership|reseller|become|opportunity|distributor(ship)?|dealer(ship)?|franchise|franchisee|stockist)$/;
const UNIT = set("ml l lt ltr litre liter kg g gm gram cm mm m inch in ft feet foot sqft oz pc piece gsm ton watt w kw v volt ah hp ply seater gb tb person people pack");
const COMPANY = /\b(pvt|private|ltd|limited|llp|inc|llc|co|company|corp|corporation|the)\b/g;
const BRAND_EXTRA = set("contact number phone address login website official review rating owner email location timing hour customer care photo career about");
const COUNTRIES = set("india usa uk uae australia canada singapore nepal bangladesh pakistan china");
/** A city's other name → its usual one. */
const SAME_PLACE: Record<string, string> = Object.fromEntries(SAME_CITY.flatMap(([usual, ...rest]) => rest.map((n) => [n, usual])));
const SPELLING: Record<string, string> = { colour: "color", grey: "gray", jewellery: "jewelry", jewelery: "jewelry", tyre: "tire", centre: "center", aluminium: "aluminum", customised: "custom", customized: "custom", customise: "custom", customize: "custom", personalised: "custom", personalized: "custom", bespoke: "custom", branded: "custom", printed: "custom", logo: "custom", fibre: "fiber", mould: "mold" };

const plain = (s: string) => normKw(s.normalize("NFD").replace(/\p{M}+/gu, (m) => (/[̀-ͯ]/.test(m) ? "" : m)).replace(/[-_/.&+|:,]+/g, " ")).replace(/(^| )and(?= |$)/g, " ").replace(/\s+/g, " ").trim();
/** Ways to ask one thing: “kinds of x” is “types of x”, “choosing x” is “how to choose x”. */
const learnt = (s: string) => s.replace(/\b(?:kinds?|variet(?:y|ies)|sorts?) of\b/g, "types of").replace(/\b(?:how to (?:pick|select|buy)|(?<!how to )choosing|choose the right)\b/g, "how to choose").replace(/\bhow to how to\b/g, "how to");
const tokens = (s: string) => plain(s).split(" ").filter(Boolean).map((w) => { const x = singular(w); return SPELLING[x] ?? SPELLING[w] ?? x; });
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const phrases = (xs: string[]) => { const u = [...new Set(xs)].filter(Boolean).sort((a, b) => b.length - a.length); return u.length ? new RegExp(`(?<=^| )(${u.map(esc).join("|")})(?=$| )`, "g") : null; };

/** One letter added, missing, swapped or wrong. */
export function oneSlip(a: string, b: string) {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const x = a.slice(i), y = b.slice(i);
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}

export type Reader = ReturnType<typeof makeReader>;
export function makeReader(ctx: GroupContext) {
  const known = new Map<string, number>();
  for (const v of ctx.vocabulary ?? []) for (const w of tokens(v)) known.set(w, (known.get(w) ?? 0) + 1);
  const own = new Set(ctx.services.flatMap((s) => tokens(s.name)));
  const joined = new Map<string, string[]>();
  for (const s of ctx.services) { const t = tokens(s.name); for (let i = 0; i + 1 < t.length; i++) { joined.set(t[i] + t[i + 1], [t[i], t[i + 1]]); } }
  const same = new Map<string, string[]>(), sameLong: [RegExp, string][] = [];
  for (const g of ctx.synonyms ?? []) { const [first, ...rest] = g.map((x) => tokens(x)); for (const r of rest) if (r.length === 1) same.set(r[0], first); else if (r.length) sameLong.push([new RegExp(`(?<=^| )${esc(r.join(" "))}(?=$| )`, "g"), first.join(" ")]); }

  const place = (s: string) => SAME_PLACE[s] ?? s;
  const served = [...new Set(ctx.areas.map((a) => plain(a).replace(/^(pan|all over|across) /, "")).filter((a) => a && a.split(" ").length <= 3).map(place))];
  // One city served: naming it changes nothing, so its pages are simply the service pages.
  const only = served.length === 1 && !COUNTRIES.has(served[0]) ? served[0] : null;
  // The other name of a city served is that area too. Of a city that isn't, it may be part of a product, so it stays a word.
  const areaRe = phrases([...served, ...PLACES, ...Object.keys(SAME_PLACE).filter((n) => served.includes(SAME_PLACE[n]))].filter((p) => p !== "india"))!;
  const brands = ctx.brand.map((b) => plain(b).replace(COMPANY, " ").replace(/\s+/g, " ").trim()).filter((b) => b.length > 2 && !tokens(b).every((w) => own.has(w) || BUY.has(w)));
  // “Northfield Industrial Valves” is also searched as “northfield”: the first word, when the rest only says what is sold.
  for (const b of [...brands]) { const [first, ...rest] = b.split(" "); if (first.length >= 5 && !tokens(first).some((w) => own.has(w)) && !PLACES.includes(first) && rest.some((r) => tokens(r).some((w) => own.has(w)))) brands.push(first); }
  const brandRe = phrases(brands);

  const fix = (w: string): string[] => {
    if (joined.has(w) && !own.has(w)) return joined.get(w)!;
    if (own.has(w)) return same.get(w) ?? [w];
    if (/ing$/.test(w) && w.length > 5) { const b = w.slice(0, -3), e = `${b}e`, d = b.replace(/(.)\1$/, "$1"); const hit = [b, e, d].find((x) => own.has(x) || (known.get(x) ?? 0) > 1); if (hit) return same.get(hit) ?? [hit]; }
    if (same.has(w)) return same.get(w)!;
    if (w.length >= 5 && (known.get(w) ?? 0) <= 2) { const slip = [...own].find((o) => Math.max(o.length, w.length) >= 6 && o.length >= 5 && o[0] === w[0] && oneSlip(o, w)); if (slip) return [slip]; }
    return [w];
  };
  /** The words that matter in any text: a search, a page address or a title. */
  const topic = (text: string, keepLearn = false) => {
    let t = tokens(text); for (const [re, to] of sameLong) t = t.join(" ").replace(re, to).split(" ");
    const out: string[] = [];
    t.forEach((w, i) => {
      if (/^\d+(\.\d+)?$/.test(w)) { if (t[i + 1] && (UNIT.has(t[i + 1]) || BUY.has(t[i + 1]))) return; }
      else if (/^\d+(x\d+)+$/.test(w)) return;
      // “price per bottle”: what it is counted in, not what is bought.
      if (t[i - 1] === "per") return;
      else if (/^\d[\d.x]*[a-z]+$/.test(w) && UNIT.has(singular(w.replace(/^[\d.x]+/, "")))) return;
      if (UNIT.has(w) && i > 0 && /^[\d.x]+$/.test(t[i - 1])) return;
      if (w === "center" && t[i - 1] === "service") return;
      if (FILLER.has(w) || BUY.has(w) || LIST.has(w) || PARTNER_WORD.test(w) || (ASK.has(w)) || (!keepLearn && LEARN_ONLY.has(w))) return;
      out.push(...fix(w));
    });
    return [...new Set(out)];
  };
  const services = ctx.services.map((s) => ({ id: s.id, words: topic(s.name.replace(areaRe, " ")) })).filter((s) => s.words.length).sort((a, b) => b.words.length - a.words.length || a.id.localeCompare(b.id));
  const areaOf = (text: string) => { const m = plain(text).match(areaRe); const a = m?.map(place).find((x) => x !== only) ?? null; return a; };
  const strip = (text: string) => { let t = learnt(plain(text)).replace(areaRe, " "); if (brandRe) t = t.replace(brandRe, " "); return t.replace(/\s+/g, " ").trim(); };

  function read(keyword: string, o: { intent?: string | null; serviceId?: string | null } = {}): Reading {
    const kw = learnt(plain(keyword)), named = !!brandRe && new RegExp(brandRe.source).test(kw), area = areaOf(kw), rest = strip(kw);
    const words = topic(rest), first = rest.split(" ")[0];
    let kind: SearchKind;
    if (named && words.every((w) => BRAND_EXTRA.has(w) || (own.has(w) && brands.some((b) => tokens(b).includes(w)) && words.length === 1 && !PRICE.test(kw)))) kind = "brand";
    else if (DEALER.test(kw) || PARTNER.test(kw)) kind = "partner";
    else if (PRICE.test(kw) && !/\bhow to\b/.test(kw)) kind = "buy";
    else if (ASK.has(first) || LEARN.test(kw)) kind = "question";
    else if (rest.split(" ").some((w) => LIST.has(singular(w)))) kind = area && !/\b(brands?|vs|versus|list|compar\w+)\b/.test(kw) ? "buy" : "list";
    else kind = o.intent === "informational" ? "question" : "buy";
    const service = services.find((s) => s.words.every((w) => words.includes(w))) ?? null;
    // “paper bags for bakeries” is about bags: what stands before “for / with / to” names the thing.
    const before = topic(rest.split(/ (?:for|with|to|on|using|by|of) /)[0]).filter((w) => !/^\d/.test(w)), head = (before.length ? before : words).at(-1) ?? null;
    const known = service ?? (words.length ? null : services.find((s) => s.id === o.serviceId) ?? null);
    const sorted = kind === "brand" ? [] : [...words].sort();
    return { kind, area, words: sorted, head, serviceId: known?.id ?? o.serviceId ?? null, serviceWords: service?.words ?? [], key: `${kind}|${area ?? ""}|${kind === "brand" ? "" : sorted.join(" ") || plain(keyword)}` };
  }
  return { read, topic: (t: string) => topic(strip(t)), areaOf, only, served };
}

export type GroupRow = { keyword: string; searches: number | null; volumeKnown?: boolean; volumeKey?: string | null; impressions: number; intent?: string | null; serviceId?: string | null };
export const size = (k: { searches: number | null; impressions: number }) => (k.searches ?? 0) * 1000 + k.impressions;
export type SearchGroup<T extends GroupRow> = { key: string; reading: Reading; rows: T[]; searches: number; impressions: number };
/** Groups of searches one page answers, biggest first. The same input always gives the same groups in the same order. */
export function groupSearches<T extends GroupRow>(rows: T[], reader: Reader): SearchGroup<T>[] {
  const m = new Map<string, SearchGroup<T>>();
  for (const r of rows) {
    const reading = reader.read(r.keyword, r), g = m.get(reading.key) ?? { key: reading.key, reading, rows: [], searches: 0, impressions: 0 };
    g.rows.push(r); g.impressions += r.impressions; if (!g.reading.serviceId && reading.serviceId) g.reading = { ...g.reading, serviceId: reading.serviceId };
    m.set(reading.key, g);
  }
  for (const g of m.values()) { g.searches = sumVolumes(g.rows); g.rows.sort((a, b) => size(b) - size(a) || a.keyword.length - b.keyword.length || (a.keyword < b.keyword ? -1 : 1)); }
  return [...m.values()].sort((a, b) => b.searches - a.searches || b.impressions - a.impressions || (a.key < b.key ? -1 : 1));
}

/**
 * Word sets an AI read as the same. Only words it was given count, and two words the client uses for different services,
 * or in one search together, are never the same thing.
 */
export function cleanSynonyms(raw: unknown, words: string[], apart: string[][]): string[][] {
  const known = new Set(words), out: string[][] = [], used = new Set<string>(), list = Array.isArray(raw) ? raw : Array.isArray((raw as { sets?: unknown })?.sets) ? (raw as { sets: unknown[] }).sets : [];
  for (const g of list) {
    if (!Array.isArray(g)) continue;
    const set = [...new Set(g.filter((w): w is string => typeof w === "string").map((w) => plain(w)).filter((w) => known.has(w) && !used.has(w)))].slice(0, 5);
    if (set.length < 2 || set.some((a, i) => set.slice(i + 1).some((b) => apart.some((t) => t.includes(a) && t.includes(b))))) continue;
    set.forEach((w) => used.add(w)); out.push(set);
  }
  return out;
}
export const SYNONYM_SYSTEM = `You group words that mean the same thing when a customer searches for a business's offer. You get the services and a list of words taken from real searches. Return {"sets":[["word","word"]]}. Put words together only when swapping one for the other leaves the searcher wanting exactly the same thing from this business. Different materials, sizes, models, parts, places, uses or service types are never the same. Use only words from the list, spelled as given. Return {"sets":[]} when nothing matches.`;
