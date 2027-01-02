import { ctrText } from "./seo-number-rules";

export type PageStats = { clicks: number; impressions: number; ctr: number; position: number };
export type Verdict = "improved" | "worse" | "no_change" | "not_enough_data";

export type SiteTotals = { clicks: number; impressions: number };
export type SitePeriods = { before: SiteTotals; after: SiteTotals };

/** Google needs days to weeks to show a change, so the first week after it is not counted. */
export const OUTCOME_GAP_DAYS = 7;
/** Before and after need this much data between them for any verdict. */
export const MIN_CLICKS_TOTAL = 40, MIN_IMPRESSIONS = 100, MIN_IMPRESSIONS_CTR = 300;
/** 95% two-sided: a difference this large is unlikely to be luck. */
export const Z_CLEAR = 1.96;

/** The whole site's after ÷ before, so seasons, festivals and Google updates are not credited to the change. 1 when unknown. */
export const siteTrend = (before?: number, after?: number) => (before && after && before > 0 && after > 0 ? after / before : 1);

/** How far the page's clicks after are from what it would have got moving with the site (z-score; positive = better). */
export function clicksZ(before: number, after: number, trend = 1) {
  const n = before + after;
  if (!n) return 0;
  const p = trend / (1 + trend);
  return (after - n * p) / Math.sqrt(n * p * (1 - p));
}

/** Two-proportion z-score of the CTR change, after allowing for the site's own CTR trend. */
export function ctrZ(before: PageStats, after: PageStats, trend = 1) {
  if (!before.impressions || !after.impressions) return 0;
  const p1 = Math.min(0.99, (before.clicks / before.impressions) * trend), p2 = after.clicks / after.impressions;
  const se = Math.sqrt((p1 * (1 - p1)) / before.impressions + (p2 * (1 - p2)) / after.impressions);
  return se > 0 ? (p2 - p1) / se : 0;
}

export type Judgement = { verdict: Verdict; basis: "ctr" | "clicks"; z: number; expected: number; trend: number; note?: string };

/**
 * Judge a change on the same page before and after, against the rest of the site.
 * Title/description changes are judged on CTR while the position held steady (within 1 place);
 * if the position moved, CTR would change anyway, so clicks are used. Everything else is judged on clicks.
 * "improved"/"worse" only when the difference is clear (95%); small samples are "not_enough_data".
 */
export function judgeDetail(type: string, before: PageStats, after: PageStats, site?: SitePeriods | null): Judgement {
  const titleMeta = type === "ctr_fix" || type === "ctr_rewrite";
  const clickTrend = siteTrend(site?.before.clicks, site?.after.clicks);
  const ctrTrend = site && site.before.impressions > 0 && site.after.impressions > 0 && site.before.clicks > 0
    ? siteTrend(site.before.clicks / site.before.impressions, site.after.clicks / site.after.impressions) : 1;
  const steady = Math.abs(after.position - before.position) < 1;
  const verdictOf = (z: number): Verdict => (z >= Z_CLEAR ? "improved" : z <= -Z_CLEAR ? "worse" : "no_change");
  if (titleMeta && steady && before.impressions >= MIN_IMPRESSIONS_CTR && after.impressions >= MIN_IMPRESSIONS_CTR) {
    const z = ctrZ(before, after, ctrTrend);
    return { verdict: verdictOf(z), basis: "ctr", z: Math.round(z * 100) / 100, expected: Math.round(before.ctr * ctrTrend * 100) / 100, trend: Math.round(ctrTrend * 1000) / 1000 };
  }
  const note = titleMeta && !steady && before.position > 0 && after.position > 0 ? "The ranking moved, so this is judged on clicks, not CTR." : undefined;
  if (before.clicks + after.clicks < MIN_CLICKS_TOTAL || Math.max(before.impressions, after.impressions) < MIN_IMPRESSIONS)
    return { verdict: "not_enough_data", basis: "clicks", z: 0, expected: Math.round(before.clicks * clickTrend), trend: clickTrend, note };
  const z = clicksZ(before.clicks, after.clicks, clickTrend);
  return { verdict: verdictOf(z), basis: "clicks", z: Math.round(z * 100) / 100, expected: Math.round(before.clicks * clickTrend), trend: Math.round(clickTrend * 1000) / 1000, note };
}
export const judgeOutcome = (type: string, before: PageStats, after: PageStats, site?: SitePeriods | null): Verdict => judgeDetail(type, before, after, site).verdict;

export const VERDICT_TEXT: Record<Verdict, string> = { improved: "Improved", worse: "Got worse", no_change: "No clear change", not_enough_data: "Too little data to judge" };
export type Measured = { verdict: Verdict; days: number; before: PageStats; after: PageStats; label: string; /** The numbers it was judged on. */ text: string; /** Against the rest of the site, when that says more than the numbers. */ more: string | null; at: string | null };
/** The newest measurement of a piece of finished work (28 days when it is there, else 14), ready to show. Null until it is measured. */
export function measuredResult(d: Record<string, unknown>): Measured | null {
  const o = (d.outcome28 ?? d.outcome) as { verdict?: Verdict; before?: PageStats; after?: PageStats; basis?: string; expected?: number | null; note?: string | null; measuredAt?: string } | undefined, days = d.outcome28 ? 28 : 14;
  if (!o?.before || !o.after || !o.verdict || !(o.verdict in VERDICT_TEXT)) return null;
  const rate = (p: PageStats) => ctrText(p.ctr, p.impressions ?? 0, 2), clicks = `${o.before.clicks} → ${o.after.clicks} clicks in ${days} days`, gap = Math.round(o.after.clicks - (o.expected ?? o.after.clicks));
  return {
    verdict: o.verdict, days, before: o.before, after: o.after, label: VERDICT_TEXT[o.verdict], at: o.measuredAt ?? null,
    // A new title is judged on the click rate: clicks also move with how often Google shows the page.
    text: o.basis === "ctr" ? `click rate ${rate(o.before)} → ${rate(o.after)}, ${clicks}` : clicks,
    more: [o.note, o.basis === "clicks" && gap && (o.verdict === "improved" || o.verdict === "worse") ? `About ${Math.abs(gap)} ${gap > 0 ? "more" : "fewer"} than if the page had moved like the rest of the site.` : null].filter(Boolean).join(" ") || null,
  };
}

/**
 * Windows of `days` before the change and `days` after it, skipping `gap` days after the change while Google picks it up.
 * Null until the after window plus Search Console's 3-day lag has passed.
 */
export function outcomeWindows(doneAt: string, now = new Date(), days = 28, gap = OUTCOME_GAP_DAYS) {
  const d = new Date(doneAt);
  if (Number.isNaN(d.getTime())) return null;
  const day = (offset: number) => new Date(d.getTime() + offset * 86400000).toISOString().slice(0, 10);
  if (now.getTime() < d.getTime() + (gap + days + 3) * 86400000) return null; // window + Search Console lag
  return { before: { start: day(-days), end: day(-1) }, after: { start: day(gap + 1), end: day(gap + days) } };
}

/** What search clicks can judge. A share title, a file or a page taken out of Google has no before and after in Search Console. */
export const canMeasure = (field: string) => !["og_title", "og_description", "site_file", "noindex"].includes(field);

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
