/**
 * Which of the keywords a source found go into the sheet, and why the others don't. Judged only by the client's own
 * services (and seeds): match first, then monthly searches, with the limit shared across services.
 * Pure (no server imports) so scripts/test-seo-rank.mjs can import it.
 */
import { DEALER, kindOf, normKw } from "./seo-sop-keywords";
import { wordKeys } from "./seo-profile-rules";

/** New keywords one run may bring into the sheet. Ones already there use no place, so the next run brings the next best. */
export const MAX_ADD = 1000;
/** Keywords that share too little with any service only fill a run up to here. */
export const MAX_LOOSE = 400;
/** Keywords the profile rules out that go to Excluded with their rule; the rest stay on the skipped list. */
export const MAX_BLOCKED = 200;
/** Skipped keywords kept for a person to read, best first. The counts always cover all of them. */
export const MAX_SKIPPED = 5000;

export type SkipReason = "over_limit" | "no_match" | "no_searches" | "few_impressions" | "blocked" | "list" | "not_search" | "too_long" | "removed";
export const SKIP_LABEL: Record<SkipReason, string> = {
  over_limit: "Over the limit for one run", no_match: "Shares too little with the services", no_searches: "Google shows no monthly searches", few_impressions: "Under 10 impressions in 90 days",
  blocked: "Ruled out by the client profile", list: "Several keywords on one line", not_search: "Only a number or size", too_long: "Longer than 80 characters or 10 words", removed: "Removed by your team",
};
/** Skipped lines a person has to rewrite first. */
export const canAdd = (r: SkipReason) => r !== "list" && r !== "not_search" && r !== "too_long";
export type Skip = { keyword: string; searches: number | null; serviceId: string | null; reason: SkipReason; /** The profile rule that blocked it. */ why?: string };

/** Words that only say how something is sold or searched for. */
const TRADE = new Set("supplier manufacturer company provider dealer distributor distributorship dealership agency franchise stockist trader vendor exporter service wholesale online shop store near me best top in for of the a an and with to price cost buy lead enquiry".split(" ").flatMap(wordKeys));
const core = (name: string) => { const all = [...new Set(wordKeys(name))], own = all.filter((w) => !TRADE.has(w) && !/^\d+$/.test(w)); return own.length ? own : all; };
const WANTS_DEALER = /\b(agency|agencies|franchise)\b/i;

export type Match = { serviceId: string | null; /** 3 = every main word, 2 = at least half, 1 = some, 0 = none. */ score: number };
/** Finds the service a keyword belongs to. The service whose seeds found it wins a tie; the team's own seeds count as a topic of their own. */
export function serviceMatcher(services: { id: string; name: string; kind?: string | null }[], own: string[] = []): (keyword: string, askedFor?: string | null) => Match {
  const topics = [...services.map((s) => ({ id: s.id as string | null, words: core(s.name), dealer: kindOf(s) === "distributor" })), ...own.map((s) => ({ id: null, words: core(s), dealer: false }))];
  return (keyword, askedFor = null) => {
    const kw = new Set(wordKeys(keyword)), dealer = DEALER.test(keyword) || WANTS_DEALER.test(keyword);
    let best: Match = { serviceId: askedFor, score: 0 };
    for (const t of topics) {
      const hit = t.words.filter((w) => kw.has(w)).length;
      const score = !hit ? 0 : hit === t.words.length || (t.dealer && dealer) ? 3 : hit * 2 >= t.words.length ? 2 : 1;
      if (score > best.score || (score && score === best.score && t.id === askedFor && best.serviceId !== askedFor)) best = { serviceId: t.id, score };
    }
    return best;
  };
}

type Found = { keyword: string; searches: number | null };
export type Pick<T> = T & Match;
/**
 * Splits what a source found into keywords for the sheet and skipped ones with the reason. Services take turns, each
 * with its best matches first, so one big topic can't crowd out a small one. The same input always gives the same answer.
 * Known keywords are handed back apart and use no place. They do count for the caps on weak matches and ruled-out ones,
 * so pulling again and again never fills the sheet with those.
 */
export function pickKeywords<T extends Found>(lists: { serviceId: string | null; ideas: T[] }[], match: ReturnType<typeof serviceMatcher>, o: { blocked: (keyword: string) => string | null; low?: SkipReason; min?: number; max?: number; loose?: number; /** Already in the sheet, or taken out by a person. */ known?: (keyword: string) => boolean }) {
  const max = o.max ?? MAX_ADD, loose = Math.min(o.loose ?? MAX_LOOSE, max), byKw = new Map<string, Pick<T>>();
  for (const l of lists) for (const i of l.ideas) {
    const keyword = normKw(i.keyword), cur = byKw.get(keyword);
    if (!keyword) continue;
    if (!cur) byKw.set(keyword, { ...i, keyword, ...match(keyword, l.serviceId) });
    else if ((i.searches ?? -1) > (cur.searches ?? -1)) cur.searches = i.searches;
  }
  const size = (k: Found) => k.searches ?? -1, better = (a: Pick<T>, b: Pick<T>) => b.score - a.score || size(b) - size(a) || (a.keyword < b.keyword ? -1 : 1);
  const every = [...byKw.values()].sort(better), known = o.known ? every.filter((k) => o.known!(k.keyword)) : [], old = new Set(known), all = every.filter((k) => !old.has(k)), skip = (k: Pick<T>, reason: SkipReason, why?: string): Skip => ({ keyword: k.keyword, searches: k.searches, serviceId: k.serviceId, reason, ...(why ? { why } : {}) });
  const picked: Pick<T>[] = [], blocked: Pick<T>[] = [], skipped: Skip[] = [], taken = new Set<string>();
  const low = all.filter((k) => size(k) < (o.min ?? 1)), good = all.filter((k) => size(k) >= (o.min ?? 1));
  const oldBlocked = known.filter((k) => o.blocked(k.keyword)).length, oldGood = known.filter((k) => size(k) >= (o.min ?? 1)).length - oldBlocked;
  const fill = (rows: Pick<T>[], limit: number) => {
    const queues = new Map<string | null, Pick<T>[]>();
    for (const k of rows) { const q = queues.get(k.serviceId); if (q) q.push(k); else queues.set(k.serviceId, [k]); }
    const lines = [...queues.values()].map((rows) => ({ rows, at: 0 }));
    while (picked.length < limit && lines.some((l) => l.at < l.rows.length)) for (const l of lines) {
      while (l.at < l.rows.length && picked.length < limit) {
        const k = l.rows[l.at++], why = o.blocked(k.keyword);
        taken.add(k.keyword);
        if (!why) { picked.push(k); break; }
        if (blocked.length < MAX_BLOCKED - oldBlocked) blocked.push(k); else skipped.push(skip(k, "blocked", why));
      }
    }
  };
  fill(good.filter((k) => k.score >= 2), max); fill(good.filter((k) => k.score < 2), loose < max ? loose - oldGood : max);
  for (const k of good) if (!taken.has(k.keyword)) { const why = o.blocked(k.keyword); skipped.push(why ? skip(k, "blocked", why) : skip(k, k.score >= 2 ? "over_limit" : "no_match")); }
  for (const k of low) skipped.push(skip(k, o.low ?? "no_searches"));
  return { picked, blocked, skipped, known };
}
