/**
 * The 14-day result of finished ad work: cost per result before and after it, Meta and Google Ads added up. Only like is compared with like: an account
 * with data on one side alone would tip the sum by itself, so then there is no verdict and the result says what is missing.
 * Pure: no server imports, so scripts/test-paid-outcome.mjs can load it.
 */
import { num } from "./format";
import type { Totals } from "./metrics";
import { blank } from "./report-data-rules";
import { gapNote, type Channel } from "./screen-number-rules";
import { judgePaid, type PaidTotals, type Verdict } from "./seo-outcome-math";

/** `gap`: what is missing, in one sentence. Null: nothing is. Left out: saved before anyone looked for it. */
export type PaidResult = { before: PaidTotals; after: PaidTotals; verdict: Verdict | "no_verdict"; gap?: string | null };

/** From sentFor(): the 14 days after the work are `cur`, the 14 before it `prev`. `shop`: the results are purchases, not leads. */
export function paidResult({ cur, prev, each }: { cur: Totals; prev: Totals; each: Channel[] }, shop: boolean): PaidResult {
  const pick = (t: Totals): PaidTotals => ({ spend: t.spend, clicks: t.clicks, impressions: t.impressions, revenue: t.revenue, leads: shop ? t.purchases : t.leads });
  const before = pick(prev), after = pick(cur), empty = [blank(prev) && "before", blank(cur) && "after"].filter(Boolean);
  const gap = empty.length ? `No ad data in the 14 days ${empty.join(" or ")}` : gapNote(each, " in the 14 days after") ?? null;
  return { before, after, verdict: gap ? "no_verdict" : judgePaid(before, after), gap };
}

/**
 * Is finished work measured now? Once, and again while something is missing that a sync can still bring: each one loads all days from `since` on again.
 * A result saved before gaps were looked for is measured once more. `firstDay`: the first of the 14 days before the work.
 */
export const toMeasure = (saved: Pick<PaidResult, "gap"> | undefined, firstDay: string, since: string) => (saved?.gap ? firstDay >= since : saved?.gap !== null);

const VERDICT: Record<string, string> = { improved: "Improved", worse: "Got worse", no_change: "No clear change", not_enough_data: "Too little data", no_verdict: "No verdict" };
/** The line on the task. A side without data gets a dash, never a 0. Sums of different accounts are left out: next to each other they would read as a change. */
export function paidResultText({ before, after, verdict, gap }: PaidResult) {
  const results = (t: PaidTotals) => (blank(t) ? "—" : num(t.leads, 1)), cost = (t: PaidTotals) => (t.leads ? Math.round(t.spend / t.leads) : "—");
  const numbers = !gap || blank(before) !== blank(after) ? [`results ${results(before)} → ${results(after)}`, `cost per result ${cost(before)} → ${cost(after)}`] : [];
  return { verdict: VERDICT[verdict] ?? verdict, details: [...(gap ? [gap] : []), ...numbers].join(" · ") };
}
