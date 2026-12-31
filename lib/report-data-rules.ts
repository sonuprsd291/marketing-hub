/**
 * "No data" and 0 are two different things in a client report. Google and Meta send no rows for days without activity, so totals that
 * are all 0 mean nothing was imported: never a fall to 0, and never something to compare with. A shop with visits and no purchases is a
 * real 0. (Too few impressions for a position or a click rate is a third thing: see seo-number-rules.ts.)
 * Pure: no server imports, so scripts/test-report-no-data.mjs can load it.
 */
import type { ReportData } from "./jobs/reports";

/** Nothing was imported for this period. */
export const empty = (t: object | null | undefined) => !t || Object.values(t).every((v) => typeof v !== "number" || v === 0);

/** Goals by page are counted by Google Analytics: none at all is only a real 0 when Analytics has data for that period. Enquiries in the CRM always are. */
export function goalsKnown({ pageLeads: p, analytics: a }: Pick<ReportData, "pageLeads" | "analytics">): { now: boolean; before: boolean } {
  if (p?.source !== "ga4" || !a) return { now: true, before: true };
  return { now: p.total > 0 || !empty(a.cur), before: p.prevTotal > 0 || !empty(a.prev) };
}
