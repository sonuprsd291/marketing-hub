/**
 * Which of the keywords a source found go into the sheet, and why the others don't. Judged only by the client's own
 * services, searches and areas: every topic has its own queue, the queues take turns, and other cities come last.
 * Pure (no server imports) so scripts/test-seo-rank.mjs can import it.
 */
import { DEALER, kindOf, normKw } from "./seo-sop-keywords";
import { wordKeys } from "./seo-profile-rules";

/** New keywords one run may bring into the sheet. Ones already there use no place, so the next run brings the next in line. */
export const MAX_ADD = 1000;
/** Keywords that share too little with any service only fill a run up to here. */
export const MAX_LOOSE = 400;
/** Keywords the profile rules out that go to Excluded with their rule; the rest stay on the skipped list. */
export const MAX_BLOCKED = 200;
/** Skipped keywords kept for a person to read. The counts always cover all of them. */
export const MAX_SKIPPED = 5000;

export type SkipReason = "over_limit" | "place" | "no_match" | "no_searches" | "few_impressions" | "blocked" | "list" | "not_search" | "too_long" | "removed";
export const SKIP_LABEL: Record<SkipReason, string> = {
  over_limit: "Next in line", place: "Names another city or state", no_match: "Shares too little with the services", no_searches: "Google shows no monthly searches", few_impressions: "Under 10 impressions in 90 days",
  blocked: "Ruled out by the client profile", list: "Several keywords on one line", not_search: "Only a number or size", too_long: "Longer than 80 characters or 10 words", removed: "Removed by your team",
};
/** Skipped lines a person has to rewrite first. */
export const canAdd = (r: SkipReason) => r !== "list" && r !== "not_search" && r !== "too_long";
export type Skip = { keyword: string; searches: number | null; serviceId: string | null; reason: SkipReason; /** The profile rule that blocked it. */ why?: string };

/** Words that only say how something is sold or searched for. */
const TRADE = new Set("supplier manufacturer company provider dealer distributor distributorship dealership agency franchise stockist trader vendor exporter service wholesale online shop store near me best top in for of the a an and with to price cost buy lead enquiry".split(" ").flatMap(wordKeys));
const core = (name: string) => { const all = [...new Set(wordKeys(name))], own = all.filter((w) => !TRADE.has(w) && !/^\d+$/.test(w)); return own.length ? own : all; };
const WANTS_DEALER = /\b(agency|agencies|franchise)\b/i;

export type Match = {
  serviceId: string | null; /** 3 = every main word, 2 = at least half, 1 = some, 0 = none. */ score: number;
  /** The queue it waits in: a service, one of the team's own searches, or the shared one. */ topic: string;
};
/** The queue for keywords that only share a word several topics use, like “course” or “repair”. It comes after the topics. */
const SHARED = "*";
/**
 * Every saved service is a topic, and so is every search the team typed, unless it only says more about a topic already
 * there (“… fees”, “… in delhi”). A word several topics use counts for less, so it can't decide between them.
 */
function topicsOf(services: { id: string; name: string; kind?: string | null }[], own: string[]) {
  const all = services.map((s) => ({ id: s.id as string | null, key: s.id, words: core(s.name), dealer: kindOf(s) === "distributor" }));
  for (const words of own.map(core).filter((w) => w.length).sort((a, b) => a.length - b.length)) { const t = all.find((t) => t.words.length * 2 > words.length && t.words.every((w) => words.includes(w))); all.push(t ? { id: t.id, key: t.key, words, dealer: false } : { id: null, key: `own:${words.join(" ")}`, words, dealer: false }); }
  const used = new Map<string, Set<string>>(); for (const t of all) for (const w of t.words) used.set(w, (used.get(w) ?? new Set()).add(t.key));
  return all.map((t) => { const weights = t.words.map((w) => 1 / used.get(w)!.size); return { ...t, weights, full: weights.reduce((a, b) => a + b, 0) }; });
}
/** Finds the topic a keyword belongs to, and the service with it. On a tie the service whose seeds found it wins. */
export function serviceMatcher(services: { id: string; name: string; kind?: string | null }[], own: string[] = []): (keyword: string, askedFor?: string | null) => Match {
  const topics = topicsOf(services, own);
  return (keyword, askedFor = null) => {
    const kw = new Set(wordKeys(keyword)), dealer = DEALER.test(keyword) || WANTS_DEALER.test(keyword), by = new Map<string, { id: string | null; sum: number; share: number }>();
    let score = 0;
    for (const t of topics) {
      const hit = t.words.filter((w) => kw.has(w)).length; if (!hit) continue;
      // For a business that wants dealers any dealer search is a full match, but the words decide which of its services it is for.
      const every = hit === t.words.length || (t.dealer && dealer), sum = t.words.reduce((n, w, i) => n + (kw.has(w) ? t.weights[i] : 0), 0), cur = by.get(t.key) ?? { id: t.id, sum: 0, share: 0 };
      score = Math.max(score, every ? 3 : hit * 2 >= t.words.length ? 2 : 1); by.set(t.key, { id: t.id, sum: Math.max(cur.sum, sum), share: Math.max(cur.share, every ? 1 : sum / t.full) });
    }
    const near = (a: number, b: number) => Math.abs(a - b) < 1e-9, all = [...by].map(([key, t]) => ({ key, ...t })).sort((a, b) => (near(a.sum, b.sum) ? 0 : b.sum - a.sum) || (near(a.share, b.share) ? 0 : b.share - a.share) || Number(b.id !== null && b.id === askedFor) - Number(a.id !== null && a.id === askedFor)), best = all.find((t) => t.share > 0.5 - 1e-9);
    return best ? { serviceId: best.id, score, topic: best.key } : { serviceId: askedFor ?? all[0]?.id ?? null, score, topic: SHARED };
  };
}

type Found = { keyword: string; searches: number | null };
export type Pick<T> = T & Match;
/** Exact and wider matches one after the other. The exact searches for a narrow product are few, and mustn't wait behind thousands of popular near ones. */
const inTurn = <T extends Match>(rows: T[]) => { const a = rows.filter((k) => k.score === 3), b = rows.filter((k) => k.score < 3); return rows.flatMap((_, i) => [a[i], b[i]].filter(Boolean)); };
/**
 * Splits what a source found into keywords for the sheet and skipped ones with the reason. Every topic has its own queue,
 * most searched first, and the queues take turns one keyword at a time until the places are full, so one big topic can't
 * crowd out a small one. Keywords naming another place come after all other matches. The same input always gives the same answer.
 * Known keywords are handed back apart and use no place. They do count for the caps on weak matches and ruled-out ones,
 * so pulling again and again never fills the sheet with those.
 */
export function pickKeywords<T extends Found>(lists: { serviceId: string | null; ideas: T[] }[], match: ReturnType<typeof serviceMatcher>, o: { blocked: (keyword: string) => string | null; low?: SkipReason; min?: number; max?: number; loose?: number; /** Names a place that isn't one of the client's own. */ away?: (keyword: string) => boolean; /** Already in the sheet, or taken out by a person. */ known?: (keyword: string) => boolean }) {
  const max = o.max ?? MAX_ADD, loose = Math.min(o.loose ?? MAX_LOOSE, max), byKw = new Map<string, Pick<T>>();
  for (const l of lists) for (const i of l.ideas) {
    const keyword = normKw(i.keyword), cur = byKw.get(keyword);
    if (!keyword) continue;
    if (!cur) byKw.set(keyword, { ...i, keyword, ...match(keyword, l.serviceId) });
    else if ((i.searches ?? -1) > (cur.searches ?? -1)) cur.searches = i.searches;
  }
  const size = (k: Found) => k.searches ?? -1, better = (a: Pick<T>, b: Pick<T>) => size(b) - size(a) || b.score - a.score || (a.keyword < b.keyword ? -1 : 1);
  const every = [...byKw.values()].sort(better), known = o.known ? every.filter((k) => o.known!(k.keyword)) : [], old = new Set(known), all = every.filter((k) => !old.has(k)), skip = (k: Pick<T>, reason: SkipReason, why?: string): Skip => ({ keyword: k.keyword, searches: k.searches, serviceId: k.serviceId, reason, ...(why ? { why } : {}) });
  const picked: Pick<T>[] = [], blocked: Pick<T>[] = [], skipped: Skip[] = [], taken = new Set<string>();
  const low = all.filter((k) => size(k) < (o.min ?? 1)), good = all.filter((k) => size(k) >= (o.min ?? 1)), away = new Set(o.away ? good.filter((k) => o.away!(k.keyword)) : []);
  const oldBlocked = known.filter((k) => o.blocked(k.keyword)).length, oldGood = known.filter((k) => size(k) >= (o.min ?? 1)).length - oldBlocked;
  const fill = (rows: Pick<T>[], limit: number) => {
    const queues = new Map<string, Pick<T>[]>();
    for (const k of rows) { const q = queues.get(k.topic); if (q) q.push(k); else queues.set(k.topic, [k]); }
    const lines = [...queues.values()].map((rows) => ({ rows: inTurn(rows), at: 0 }));
    while (picked.length < limit && lines.some((l) => l.at < l.rows.length)) for (const l of lines) {
      while (l.at < l.rows.length && picked.length < limit) {
        const k = l.rows[l.at++], why = o.blocked(k.keyword);
        taken.add(k.keyword);
        if (!why) { picked.push(k); break; }
        if (blocked.length < MAX_BLOCKED - oldBlocked) blocked.push(k); else skipped.push(skip(k, "blocked", why));
      }
    }
  };
  const inOrder = (rows: Pick<T>[], limit: number) => { const near = rows.filter((k) => !away.has(k)); fill(near.filter((k) => k.topic !== SHARED), limit); fill(near.filter((k) => k.topic === SHARED), limit); fill(rows.filter((k) => away.has(k)), limit); };
  inOrder(good.filter((k) => k.score >= 2), max); inOrder(good.filter((k) => k.score < 2), loose < max ? loose - oldGood : max);
  for (const k of good) if (!taken.has(k.keyword)) { const why = o.blocked(k.keyword); skipped.push(why ? skip(k, "blocked", why) : skip(k, k.score < 2 ? "no_match" : away.has(k) ? "place" : "over_limit")); }
  for (const k of low) skipped.push(skip(k, o.low ?? "no_searches"));
  return { picked, blocked, skipped, known };
}
