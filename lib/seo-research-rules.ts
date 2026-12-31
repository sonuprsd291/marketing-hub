/**
 * Keyword research (steps 1–2): sorts a client's keywords into groups and says which are clear and which need a person.
 * The browser, the server and the Claude connector all use these rules, so they can't disagree. Everything here is a
 * suggestion: only a person's edit (lib/seo-research-edit.ts) decides. Every product, area and brand word comes from the
 * client's own services and profile. Pure (no server imports) so scripts/test-seo-research.mjs can import it.
 */
import { clientAreas, ownAreas } from "./area-rules";
import type { BusinessProfile } from "./business-profile";
import { fitKey, type AiCheck } from "./seo-fit-rules";
import { makeReader, type Reading } from "./seo-group-rules";
import { clientRuleFor, offerMatch, profileFilter, wordKeys, type ClientRule } from "./seo-profile-rules";
import { sumVolumes } from "./seo-number-rules";
import { CLAIM_WORDS, EXCLUDE_REASON_LABEL, OFF_PATH, PLACES, SERP_SHOWS_LABEL, kindOf, normKw, outsideOf, ownPlaces, priorityFor, type ExcludeReason, type Priority, type SerpShows, type SopIntent, type Verdict } from "./seo-sop-keywords";

export type Svc = { name: string; kind: string; segments: string[]; problems: string[]; alternatives: string[]; areas: string[]; pillarUrl: string | null; sort: number };
export type Lock = "verdict" | "reason" | "intent" | "service" | "area" | "priority" | "google" | "group" | "own" | "page";
/** One keyword as people edit it. Short names: thousands of these go to the browser. */
export type Kw = {
  k: string; /** verdict; the Hub's own exclusions count as pending */ v: Verdict; /** reason */ r: ExcludeReason | null; /** priority */ p: Priority | null; /** intent */ i: SopIntent;
  /** service */ s: string | null; /** area a person gave it ("" = none) */ a: string | null; /** group a person put it in */ g: string | null; /** what Google shows */ x: SerpShows | null;
  /** fields a person edited; own = a verdict of its own inside a group; page = left on its page on purpose */ l: Lock[]; by: string | null; at: string | null; /** let through by a person: rules leave it alone */ ok: boolean; /** page and role on the page map */ pg: string | null; ro: string | null;
};
export type State = { kws: Record<string, Kw>; groups: Record<string, { name?: string; main?: string }>; removed: Record<string, Kw>; services: Record<string, Svc>; profile: BusinessProfile; rules: ClientRule[] };
/** What nobody edits: Google's numbers and the AI's reading. */
export type Facts = { n: number | null; /** same key = Google shares one figure between them */ vk?: string | null; known: boolean; im: number; pos: number | null; src: string[]; ai: AiCheck | null; live: { shows: SerpShows; date: string } | null; /** why the site counts as on page one */ one: string | null };
export type Env = { name: string; website: string | null; brand: string[]; synonyms: string[][]; /** the team's own searches */ seeds?: string[]; facts: Record<string, Facts> };
export const NO_FACTS: Facts = { n: null, known: false, im: 0, pos: null, src: ["manual"], ai: null, live: null, one: null };

export type Suggest = { v: Verdict; r: ExcludeReason | null; p: Priority | null; why: string; from: "rule" | "google" | "ai" | "hub" };
export type Tab = "needs" | "keep" | "exclude" | "nodata" | "done";
export const TAB_LABEL: Record<Tab, string> = { needs: "Needs you", keep: "Clear keep", exclude: "Clear exclude", nodata: "No search data", done: "Decided" };
export type Group = {
  key: string; name: string; main: string; /** most searched first */ ids: string[]; searches: number; impressions: number; hasNumbers: boolean; service: string | null; area: string | null; intent: SopIntent; kind: Reading["kind"];
  verdict: Verdict | "mixed"; /** someone still has to decide (part of) it */ open: boolean; tab: Tab; sug: Suggest; /** look at Google first */ google: boolean; by: string | null; /** the AI's current reading */ ai: AiCheck | null;
};

export const svcRows = (services: State["services"]) => Object.entries(services).sort(([, a], [, b]) => a.sort - b.sort || (a.name < b.name ? -1 : 1)).map(([id, s]) => ({ id, ...s }));
const lowest = (p: Priority): Priority => (p === "hold" ? "low" : p);
/** The priority a kept keyword gets when nobody chose one. */
export const keepPriority = (i: SopIntent) => lowest(priorityFor(i));

export type Sorter = ReturnType<typeof makeSorter>;
export const vocabularyOf = (s: Pick<State, "kws">) => Object.values(s.kws).map((k) => k.k);
/** Everything that depends on the services, the profile and the rules, worked out once; each keyword is read once. */
export function makeSorter(s: Pick<State, "services" | "profile" | "rules">, env: Omit<Env, "facts">, vocabulary: string[]) {
  const services = svcRows(s.services), names = services.map((x) => x.name), { areas, typed } = clientAreas(s.profile.markets, Object.values(s.services)), outside = outsideOf(areas, typed), filter = { name: env.name, website: env.website, profile: s.profile, services: names };
  const reader = makeReader({ brand: env.brand, areas, services: services.map(({ id, name }) => ({ id, name })), synonyms: env.synonyms, vocabulary });
  const rule = clientRuleFor(s.rules), profile = profileFilter(filter), matches = services.length || s.profile.offerings ? offerMatch({ ...filter, areas: typed, segments: services.flatMap((x) => x.segments), alternatives: services.flatMap((x) => x.alternatives) }) : () => false;
  const offers = new Set([...names, s.profile.offerings ?? ""].flatMap(wordKeys)), proof = ` ${normKw([s.profile.compliance, s.profile.keyFacts, s.profile.differentiators].filter(Boolean).join(" "))} `, has = (text: string, w: string) => ` ${text} `.includes(` ${w} `);
  const readings = new Map<string, Reading>(), blocks = new Map<string, { reason: ExcludeReason; why: string } | null>();
  // Without the stored intent: editing the intent must not move a keyword to another group.
  const read = (k: string) => { let r = readings.get(k); if (!r) readings.set(k, (r = reader.read(k))); return r; };
  /** What rules a keyword out, whatever anyone or anything else thinks: the client's rules, the profile, other searches and places not served. */
  const block = (k: string) => {
    let b = blocks.get(k);
    if (b === undefined) {
      const hit = rule(k) ?? profile(k), off = hit ? undefined : OFF_PATH.find((w) => has(k, w) && !wordKeys(w).every((x) => offers.has(x))), place = hit || off ? undefined : PLACES.filter((p) => has(k, p)).sort((a, z) => z.length - a.length)[0];
      b = hit ? { reason: hit.reason, why: hit.why } : off ? { reason: "not_sold", why: `“${off}” searchers want something other than buying from this business.` } : place && outside(place) ? { reason: "location", why: `${place[0].toUpperCase()}${place.slice(1)} isn't in the areas served.` } : null;
      blocks.set(k, b);
    }
    return b;
  };
  const claim = (k: string) => CLAIM_WORDS.find((w) => has(k, w) && !proof.includes(` ${w} `));
  /** Words worth a rule: not the client's own, not a place and not a plain buying word. */
  const oddWords = (k: string) => { const own = new Set([...typed, ...(env.seeds ?? [])].flatMap(wordKeys)); return [...new Set(k.split(" "))].filter((w) => w.length > 2 && !/^\d/.test(w) && reader.topic(w).length > 0 && !wordKeys(w).some((x) => offers.has(x) || own.has(x))); };
  const trade = (k: string) => (k.match(TRADE) ?? []).some((w) => !wordKeys(w).some((x) => offers.has(x)));
  /** What rules this one keyword out. A keyword a person let through, and the client's own service in its own area, only answer to the client's “always exclude” words. */
  const ruledOut = (k: Kw, f: Facts) => (k.ok ? null : f.src.includes("area") ? rule(k.k) ?? null : block(k.k));
  /** The group a keyword belongs to. Rules are tested per keyword, so one word never condemns the searches beside it; what a person kept stays with its search. */
  const groupKey = (k: Kw, f: Facts) => { if (k.g) return k.g; const key = read(k.k).key, hit = k.v === "keep" ? null : ruledOut(k, f); return hit ? `${key}#${hit.reason}` : trade(k.k) ? `${key}#trade` : key; };
  return { read, block, ruledOut, groupKey, /** Only the client's own “always exclude” rules. */ ruled: rule, claim, matches, oddWords, services: s.services, /** A place the client serves. */ serves: (place: string) => areas.length > 0 && !outside(place), /** Own places and other ones. Never excludes. */ places: ownPlaces(areas, [env.name, ...env.brand, ...names, s.profile.offerings ?? "", ...(env.seeds ?? [])]), /** Names the client itself. */ self: (k: string) => env.brand.some((b) => has(k, normKw(b))), key: fitKey(s.profile, services), topic: reader.topic };
}
/** Maker, supplier and wholesale searches: other people than the ones who buy one. Never one group with them. */
const TRADE = /\b(manufactur\w*|makers?|factory|factories|suppliers?|wholesalers?|wholesale|exporters?|traders?|vendors?|bulk)\b/g;
export const freshAi = (f: Facts, sorter: Sorter) => (f.ai?.key === sorter.key && f.ai.sure !== undefined ? f.ai : null);

/** The service and area of a keyword: a person's choice, then its words, then the AI, then where it was found. */
export function whereOf(k: Kw, f: Facts, sorter: Sorter) {
  const r = sorter.read(k.k), ai = freshAi(f, sorter), known = (id: string | null | undefined) => (id && sorter.services[id] ? id : null);
  return { service: k.l.includes("service") ? known(k.s) : known(r.serviceId) ?? known(ai?.service) ?? known(k.s), area: k.a !== null ? k.a || null : r.area ?? ai?.area ?? null };
}

const say = (v: Verdict, why: string, from: Suggest["from"], r: ExcludeReason | null = null, p: Priority | null = null): Suggest => ({ v, r, p, why, from });
/** What the Hub suggests for keywords nobody decided, and whether that is clear enough to go past a person in bulk. */
function judge(open: { id: string; k: Kw; f: Facts }[], decided: Kw[], all: Facts[], head: Kw, headFacts: Facts, name: string, sorter: Sorter): { tab: Tab; sug: Suggest } {
  const needs = (sug: Suggest) => ({ tab: "needs" as const, sug }), clear = (sug: Suggest) => ({ tab: sug.v as "keep" | "exclude", sug });
  const out = open.map((o) => sorter.ruledOut(o.k, o.f)), hit = out.find(Boolean);
  if (hit && out.every(Boolean)) return clear(say("exclude", hit.why, "rule", hit.reason));
  if (hit) return needs(say("pending", `Part of this group is ruled out: ${hit.why}`, "rule"));
  const went = new Set(decided.map((k) => k.v));
  if (went.size === 1) {
    const v = decided[0].v, sug = say(v, `Same search as “${decided[0].k}”, which is on ${v === "keep" ? "Keep" : v === "exclude" ? "Exclude" : "Hold"}.`, "rule", decided[0].r, decided[0].p);
    return v === "hold" ? needs(sug) : clear(sug);
  }
  if (went.size) return needs(say("pending", "Similar searches have different verdicts.", "rule"));
  const priority = head.p ?? keepPriority(head.i), shows = open.map((o) => o.k.x).find(Boolean) ?? null, r = sorter.read(head.k), none = !all.some((f) => f.n || f.im), local = open.some((o) => o.f.src.includes("area") || o.k.a || (sorter.read(o.k.k).area && sorter.serves(sorter.read(o.k.k).area!))), fits = sorter.matches(head.k) && r.serviceWords.length > 0;
  if (shows === "different") return clear(say("exclude", "Google shows another product or meaning.", "google", "different_meaning"));
  if (shows === "brand_list" || shows === "news") return clear(say("exclude", `Google shows ${SERP_SHOWS_LABEL[shows].toLowerCase()}, not providers.`, "google", "brand_list"));
  if (shows === "service" || shows === "product") return clear(say("keep", `Google shows ${SERP_SHOWS_LABEL[shows].toLowerCase()}.`, "google", null, priority));
  if (none && local) return { tab: "nodata", sug: say("pending", "The client's service in an area it serves. Google has no search data for it. Keep it if you plan a page for this area.", "hub", null, "low") };
  if (none && all.every((f) => f.known)) return clear(say("exclude", "Google has no searches for it, and the site doesn't show for it.", "hub", "no_volume"));
  const ai = freshAi(headFacts, sorter) ?? open.map((o) => freshAi(o.f, sorter)).find(Boolean) ?? null, claim = sorter.claim(head.k);
  if (claim) return needs(say("pending", `Needs the claim “${claim}”, which the profile doesn't prove. Keep it only if it is true.`, "rule", "unprovable_claim", priority));
  if (shows === "article") return head.i === "informational" ? clear(say("keep", "Google shows guides: write an article that links to the service.", "google", null, head.p ?? "low")) : needs(say("pending", "Google shows articles, so a page that sells is unlikely to rank. Keep it for a guide, or exclude it.", "google", null, "low"));
  if (ai) {
    const v = ai.verdict ?? (ai.fit === "yes" ? "keep" : ai.fit === "no" ? "exclude" : "pending"), why = `AI: ${ai.why || (v === "keep" ? "someone searching this could buy from this client." : "not sure.")}`;
    if (v === "exclude" && ai.sure && fits) return needs(say("pending", `${why} But every word matches “${sorter.services[r.serviceId!]?.name ?? "your services"}”. Decide yourself.`, "ai", ai.reason, priority));
    if (ai.sure && (v === "keep" || v === "exclude")) return clear(say(v, why, "ai", v === "exclude" ? ai.reason ?? "not_sold" : null, v === "keep" ? priority : null));
    return needs(say(v, why, "ai", v === "exclude" ? ai.reason ?? "not_sold" : null, v === "keep" || v === "hold" ? priority : null));
  }
  const live = all.map((f) => f.live).find(Boolean), one = all.map((f) => f.one).find(Boolean);
  if (shows || (fits && (one || live))) return fits || shows === "directory" ? clear(say("keep", shows ? `Google shows ${SERP_SHOWS_LABEL[shows].toLowerCase()}, and every word fits.` : one ? `Every word fits, and the site is ${one}.` : `Every word fits. Google showed ${SERP_SHOWS_LABEL[live!.shows].toLowerCase()} on ${live!.date}.`, "google", null, priority)) : needs(say("pending", `Google shows ${SERP_SHOWS_LABEL[shows!].toLowerCase()}. The Hub can't tell if the client sells this.`, "google", null, priority));
  if (r.kind === "brand") return clear(say("keep", "The client's own name.", "hub", null, head.p ?? "low"));
  const svc = r.serviceId ? sorter.services[r.serviceId] : null;
  if (fits && svc && (r.kind === "buy" || r.kind === "list" || (r.kind === "partner" && kindOf(svc) === "distributor"))) return clear(say("keep", `Every word matches “${svc.name}”.`, "hub", null, priority));
  if (r.kind === "question") return needs(say("pending", "A question, not a buyer yet. Keep it for an article, or hold it.", "hub", null, "low"));
  return needs(say("pending", `The Hub can't tell if ${name === head.k ? "the client sells this" : "this group fits"}.`, "hub", null, priority));
}

/** Every keyword in its group, with the tab it belongs to. Biggest first; the same input always gives the same result. */
export function sortKeywords(s: State, sorter: Sorter, env: Env): Group[] {
  const by = new Map<string, string[]>(), size = (id: string) => { const f = env.facts[id]; return f ? (f.n ?? 0) * 1000 + f.im : 0; };
  for (const [id, k] of Object.entries(s.kws)) { const key = sorter.groupKey(k, env.facts[id] ?? NO_FACTS), l = by.get(key); if (l) l.push(id); else by.set(key, [id]); }
  const out: Group[] = [];
  for (const [key, ids] of by) {
    ids.sort((a, b) => size(b) - size(a) || s.kws[a].k.length - s.kws[b].k.length || (s.kws[a].k < s.kws[b].k ? -1 : 1));
    const own = s.groups[key], main = own?.main && ids.includes(own.main) ? own.main : ids[0], head = s.kws[main], facts = ids.map((id) => env.facts[id] ?? NO_FACTS), hf = env.facts[main] ?? NO_FACTS;
    const open = ids.filter((id) => s.kws[id].v === "pending").map((id) => ({ id, k: s.kws[id], f: env.facts[id] ?? NO_FACTS })), verdicts = new Set(ids.map((id) => s.kws[id].v)), name = own?.name || head.k;
    const { tab: clear, sug } = open.length ? judge(open, ids.map((id) => s.kws[id]).filter((k) => k.v !== "pending" && !k.l.includes("own")), facts, head, hf, name, sorter) : { tab: "done" as const, sug: say(head.v, "", "hub", head.r, head.p) };
    // A person decided part of this group: excluding the rest is never a bulk job.
    const tab = clear === "exclude" && open.length < ids.length ? "needs" as const : clear;
    const where = whereOf(head, hf, sorter), searches = sumVolumes(facts.map((f) => ({ searches: f.n, volumeKey: f.vk }))), verdict = verdicts.size === 1 ? head.v : "mixed", p = head.p ?? keepPriority(head.i);
    const google = searches > 0 && (p === "high" || p === "medium") && !ids.some((id) => s.kws[id].x) && !facts.some((f) => f.live || f.one) && (open.length ? tab === "needs" || tab === "keep" : verdict === "keep");
    out.push({ key, name, main, ids, searches, impressions: facts.reduce((n, f) => n + f.im, 0), hasNumbers: facts.some((f) => f.n !== null), ...where, intent: head.i, kind: sorter.read(head.k).kind, verdict, open: open.length > 0, tab, sug, google, by: ids.map((id) => s.kws[id]).find((k) => k.by && k.l.length)?.by ?? null, ai: freshAi(hf, sorter) });
  }
  return out.sort((a, b) => b.searches - a.searches || b.impressions - a.impressions || (a.key < b.key ? -1 : 1));
}
/** One name everywhere for what a rule excluded and nobody confirmed. It still counts as undecided. */
export const RULED_LABEL = "Excluded by rule, not confirmed";
export function byRule(s: State, groups: Group[], env: Env, sorter: Sorter): Set<string> {
  const out = new Set<string>();
  for (const g of groups) if (g.open) for (const id of g.ids) { const k = s.kws[id]; if (k.v === "pending" && (sorter.ruledOut(k, env.facts[id] ?? NO_FACTS) || (g.sug.v === "exclude" && g.sug.r === "no_volume" && g.sug.from === "hub"))) out.add(id); }
  return out;
}
export const isLeft = (g: Group) => g.open && g.tab !== "nodata";
/** Why a group in “Needs you” waits, so the team can read and decide each kind together. It suggests no verdict. */
export type Need = "place" | "business" | "other";
export const NEED_LABEL: Record<Need, string> = { place: "Names another city or state", business: "Wants another business", other: "Everything else" };
/** A person's area and intent first, then the words, then the AI's reading. */
export function needOf(g: Group, s: State, sorter: Sorter): Need {
  const k = s.kws[g.main], at = k.a === null ? sorter.places.named(k.k) : null, intent = k.l.includes("intent") ? k.i : g.ai?.intent ?? k.i;
  if (k.a !== null ? sorter.places.other(k.a) : at ? at.other : g.sug.r === "location" || (g.area !== null && sorter.places.other(g.area))) return "place";
  return g.sug.r === "competitor" || (intent === "navigational" && !sorter.self(k.k)) ? "business" : "other";
}
/** Words to offer as “always exclude” after a group is excluded. For another place that is its name, never an ordinary word beside it. */
export function ruleWords(g: Group, s: State, sorter: Sorter): string[] {
  const k = s.kws[g.main].k, at = sorter.places.named(k), area = normKw(g.area ?? ""), place = at ? (at.other ? at.place : "") : area && sorter.places.other(area) && ` ${k} `.includes(` ${area} `) ? area : "";
  return place ? [place] : sorter.oddWords(k);
}
/** The reason a group gets when a person excludes it. They can change it right after. */
export function excludeFor(g: Group, s: State, sorter: Sorter): ExcludeReason {
  const r = g.sug.r === "no_volume" ? null : g.sug.r, need = g.tab !== "needs" && r ? "other" : needOf(g, s, sorter);
  return need === "place" ? "location" : need === "business" ? "competitor" : r ?? "not_sold";
}
/** What a decided keyword would be if the rules had their way, or null. Shown beside a person's verdict, never applied. */
export const ruleSays = (k: Kw, sorter: Sorter) => (k.v === "keep" || k.v === "hold") && !k.ok ? sorter.block(k.k) : null;

// ─── Finish ─────────────────────────────────────────────
export type Gap = { service: string; area: string | null; waiting: number };
/** A whole country is not a place to have a page for. */
const NATIONWIDE = /^(?:(?:pan|all(?: over)?|across|whole(?: of)?|entire|throughout) )?(?:india|bharat|usa?|united states|uk|united kingdom|uae|australia|canada|singapore|nepal|bangladesh|country|worldwide|international|global)$|^(?:nationwide|worldwide|pan india|national)$/;
/** The same counts, under the same names, for the screen, the checklist and the Claude connector. */
export const statusCounts = (x: Summary) => ({ kept: x.kept, excluded: x.excluded, onHold: x.held, undecided: x.undecided, ofWhichExcludedByRuleNotConfirmed: x.byRule, noSearchData: x.noData });
export type Summary = { kept: number; excluded: number; held: number; noData: number; undecided: number; /** of those: ruled out, waiting for a person */ byRule: number; keptGroups: number; heldGroups: number; excludedGroups: number; left: number; reasons: [string, number][]; covered: { service: string; area: string | null; groups: number; searches: number }[]; gaps: Gap[] };
/** Kept, excluded, held, and every service in every area it serves that has no kept keyword. */
export function summarise(s: State, groups: Group[], sorter: Sorter, env: Env): Summary {
  const ks = Object.values(s.kws), n = (v: Verdict) => ks.filter((k) => k.v === v).length, reasons = new Map<string, number>(), cells = new Map<string, { groups: number; searches: number; waiting: number }>();
  for (const k of ks) if (k.v === "exclude") { const l = EXCLUDE_REASON_LABEL[k.r ?? "other"]; reasons.set(l, (reasons.get(l) ?? 0) + 1); }
  const norm = (a: string | null) => (a ? normKw(a) : ""), at = (svc: string | null, a: string | null) => { const id = `${svc ?? ""}|${norm(a)}`; let c = cells.get(id); if (!c) cells.set(id, (c = { groups: 0, searches: 0, waiting: 0 })); return c; };
  // A keyword answers for every service its words name, in every area they name, whatever its service and area fields say.
  const svcs = svcRows(s.services).map((x) => ({ ...x, words: sorter.topic(x.name), partner: kindOf(x) === "distributor", places: [...new Set(ownAreas(x.areas))].filter((a) => !NATIONWIDE.test(normKw(a))).map((a) => ({ name: a, key: sorter.read(`${normKw(x.name)} ${normKw(a)}`).area ?? a })) }));
  for (const g of groups) {
    const kept = g.ids.filter((id) => s.kws[id].v === "keep"), mine = new Set<string>();
    for (const id of kept.length ? kept : g.open || g.verdict === "hold" ? [g.main] : []) {
      const k = s.kws[id], r = sorter.read(k.k), w = whereOf(k, env.facts[id] ?? NO_FACTS, sorter), text = ` ${k.k} `;
      const mark = (svc: string | null, a: string | null) => { const cell = `${svc ?? ""}|${norm(a)}`; if (mine.has(cell)) return; mine.add(cell); const c = at(svc, a); if (kept.length) { c.groups++; c.searches += g.searches; } else c.waiting++; };
      mark(w.service, w.area);
      for (const x of svcs) if (x.id === w.service || (x.words.length > 0 && x.words.every((y) => r.words.includes(y)) && x.partner === (r.kind === "partner"))) { if (!w.area && !r.area) mark(x.id, null); for (const p of x.places) if ([w.area, r.area].some((a) => a && norm(a) === norm(p.key)) || text.includes(` ${normKw(p.name)} `)) mark(x.id, p.key); }
    }
  }
  const covered: Summary["covered"] = [], gaps: Gap[] = [];
  for (const svc of svcs) for (const p of [null, ...svc.places]) { const c = at(svc.id, p?.key ?? null), area = p?.name ?? null; if (c.groups) covered.push({ service: svc.name, area, groups: c.groups, searches: c.searches }); else gaps.push({ service: svc.name, area, waiting: c.waiting }); }
  const noData = groups.filter((g) => g.tab === "nodata").reduce((x, g) => x + g.ids.filter((id) => s.kws[id].v === "pending").length, 0);
  return { kept: n("keep"), excluded: n("exclude"), held: n("hold"), noData, undecided: n("pending") - noData, byRule: byRule(s, groups, env, sorter).size, keptGroups: groups.filter((g) => g.verdict === "keep").length, excludedGroups: groups.filter((g) => g.verdict === "exclude").length, heldGroups: groups.filter((g) => g.verdict === "hold").length, left: groups.filter(isLeft).length, reasons: [...reasons].sort((a, b) => b[1] - a[1]), covered, gaps };
}

// ─── AI: what to send, what to show it, how good it was ─
/** Groups the rules can't settle and the AI hasn't read against this profile. Ruled-out and tagged ones never cost anything. */
export const aiQueue = (s: State, groups: Group[], env: Env, sorter: Sorter) => groups.filter((g) => g.open && g.tab !== "nodata" && (g.sug.from === "ai" || g.sug.from === "hub") && g.sug.r !== "no_volume" && g.ids.some((id) => s.kws[id].v === "pending" && !freshAi(env.facts[id] ?? NO_FACTS, sorter)));
const verdictOfAi = (a: AiCheck) => a.verdict ?? (a.fit === "yes" ? "keep" : a.fit === "no" ? "exclude" : "hold");
/** Past decisions of this client's team as examples: the ones where the AI was wrong first, then a mix of keeps and excludes. */
export function pickExamples(s: State, groups: Group[], env: Env, max = 20, skip: Set<string> = new Set()) {
  const rows = groups.filter((g) => !g.open && (g.verdict === "keep" || g.verdict === "exclude" || g.verdict === "hold") && !skip.has(g.key)).map((g) => { const k = s.kws[g.main], ai = env.facts[g.main]?.ai ?? null; return { keyword: k.k, verdict: g.verdict as Verdict, reason: k.r, wrong: !!ai && ai.sure !== undefined && verdictOfAi(ai) !== g.verdict, at: k.at ?? "", from: k.r === "no_volume" ? 1 : 0 }; }).filter((r) => !r.from);
  const recent = (a: typeof rows[number], b: typeof rows[number]) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0), wrong = rows.filter((r) => r.wrong).sort(recent).slice(0, Math.ceil(max / 2)), rest = rows.filter((r) => !wrong.includes(r)).sort(recent), out = [...wrong], lanes = (["keep", "exclude", "hold"] as const).map((v) => rest.filter((r) => r.verdict === v));
  for (let i = 0; out.length < max && lanes.some((l) => i < l.length); i++) for (const l of lanes) if (l[i] && out.length < max) out.push(l[i]);
  return out.map(({ keyword, verdict, reason, wrong: corrected }) => ({ keyword, verdict, reason, corrected }));
}
export type Tried = { keyword: string; searches: number; human: Verdict; ai: "keep" | "exclude" | "hold"; sure: boolean; why: string };
export type TestResult = { groups: number; match: number; rate: number; sure: number; sureMatch: number; sureRate: number; /** Lost leads: the AI was sure, and a person kept it. */ wrongExcludes: Tried[]; wrongKeeps: Tried[]; noAnswer: number };
export function scoreAi(rows: Tried[], noAnswer = 0): TestResult {
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0), ok = rows.filter((r) => r.human === r.ai), sure = rows.filter((r) => r.sure), sureOk = sure.filter((r) => r.human === r.ai), big = (a: Tried, b: Tried) => b.searches - a.searches;
  return { groups: rows.length, match: ok.length, rate: pct(ok.length, rows.length), sure: sure.length, sureMatch: sureOk.length, sureRate: pct(sureOk.length, sure.length), wrongExcludes: sure.filter((r) => r.ai === "exclude" && r.human !== "exclude").sort(big), wrongKeeps: sure.filter((r) => r.ai === "keep" && r.human === "exclude").sort(big), noAnswer };
}
