export type PageStats = { clicks: number; impressions: number; ctr: number; position: number };
export type Verdict = "improved" | "worse" | "no_change" | "not_enough_data";

/** Judge a change by comparing the same page before and after. CTR for title/meta fixes, clicks otherwise. */
export function judgeOutcome(type: string, before: PageStats, after: PageStats): Verdict {
  if (before.impressions < 100 && after.impressions < 100) return "not_enough_data";
  const rel = (a: number, b: number) => (b === 0 ? (a > 0 ? 1 : 0) : (a - b) / b);
  const titleMeta = type === "ctr_fix" || type === "ctr_rewrite";
  const delta = titleMeta ? rel(after.ctr, before.ctr) : rel(after.clicks, before.clicks);
  const threshold = titleMeta ? 0.1 : 0.15;
  if (delta >= threshold) return "improved";
  if (delta <= -threshold) return "worse";
  return "no_change";
}

/** Day offsets (ISO dates) for the 14 days before and 14 days after a change; null until enough time passed. */
export function outcomeWindows(doneAt: string, now = new Date(), days = 14) {
  const d = new Date(doneAt);
  if (Number.isNaN(d.getTime())) return null;
  const day = (offset: number) => new Date(d.getTime() + offset * 86400000).toISOString().slice(0, 10);
  if (now.getTime() < d.getTime() + (days + 3) * 86400000) return null; // window + Search Console lag
  return { before: { start: day(-days), end: day(-1) }, after: { start: day(1), end: day(days) } };
}

export type PaidTotals = { spend: number; leads: number; clicks: number; impressions: number; revenue: number };
/** Paid change verdict: cost per result (lower is better) when both sides have enough results, else not enough data. */
export function judgePaid(before: PaidTotals, after: PaidTotals): Verdict {
  if (before.leads < 10 || after.leads < 10 || before.spend <= 0 || after.spend <= 0) return "not_enough_data";
  const b = before.spend / before.leads, a = after.spend / after.leads;
  const delta = (a - b) / b;
  if (delta <= -0.1) return "improved";
  if (delta >= 0.1) return "worse";
  return "no_change";
}
