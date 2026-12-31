/** Google Business Profile numbers in the client report. Pure: no server imports, so scripts/test-local-growth.mjs can load it. */
import { changeLabel, num } from "./format";

export type LocalNumbers = { views: number; calls: number; websiteClicks: number; directions: number; days: number };
export type LocalReport = {
  period: { start: string; end: string }; /** Days Google has published, and days in the period. */ days: number; wanted: number;
  cur: LocalNumbers; /** Null when Google has no full period before to compare with. */ prev: LocalNumbers | null;
  newReviews: number; prevReviews: number; newAverage: number | null; rating: { avg: number; n: number } | null;
  /** Each branch, when there are several. */
  branches: { label: string; cur: LocalNumbers; prev: LocalNumbers | null; newReviews: number; rating: number | null }[];
  /** What people searched on Google when the profile showed, for one month. Added when the report is shown and never saved: Google lets profile data be kept 30 days. */
  searches?: { month: string; lists: { label: string; rows: { keyword: string; people: string }[] }[] };
};
/** A period before with days missing would make any change look like growth. */
export const comparable = (prev: LocalNumbers, cur: LocalNumbers) => prev.days > 0 && prev.days >= cur.days * 0.9;

/** The line for the AI, with its instructions. The client's wording is in lib/report-client-rules.ts. */
export function localLine(l: LocalReport): string {
  const part = (label: string, k: "calls" | "directions" | "websiteClicks" | "views") => `${num(l.cur[k])} ${label}${l.prev ? ` (${changeLabel(l.cur[k], l.prev[k])})` : ""}`;
  return `Google Business Profile (Google Maps and Search listing${l.branches.length ? `, ${l.branches.length} branches together` : ""}): ${part("calls", "calls")}, ${part("direction requests", "directions")}, ${part("website clicks", "websiteClicks")}, ${part("profile views", "views")}; ${num(l.newReviews)} new reviews (previously ${num(l.prevReviews)})${l.rating ? `; overall rating ${l.rating.avg.toFixed(1)} from ${num(l.rating.n)} reviews` : ""}.${l.prev ? "" : " Previous period: NO DATA, so make no comparison for calls, directions, clicks or views."}${l.days < l.wanted ? ` Google has published ${l.days} of ${l.wanted} days so far, compared with the same number of days before.` : ""}`;
}
/** The month of a report, or the one before when Google hasn't published it yet. */
export function searchMonthFits(month: string, period: { start: string; end: string }): boolean {
  const m = period.start.slice(0, 7), d = new Date(`${m}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1);
  return month === m || month === d.toISOString().slice(0, 7);
}
