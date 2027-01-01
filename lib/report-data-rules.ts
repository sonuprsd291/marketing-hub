/**
 * "No data" and 0 are two different things in a client report. Google and Meta send no rows for days without activity, so totals that
 * are all 0 mean nothing was imported: never a fall to 0, and never something to compare with. A shop with visits and no purchases is a
 * real 0. (Too few impressions for a position or a click rate is a third thing: see seo-number-rules.ts.)
 * The AI's briefing, the wins and drops, the summary without the AI, and the report's cards and tables all go by these.
 * Pure: no server imports, so scripts/test-report-no-data.mjs can load it.
 */
import type { ReportData } from "./jobs/reports";

/** In which of the two periods a figure is known. */
export type Known = { now: boolean; before: boolean };

/** Nothing at all was recorded: "no data", never a result of 0. */
export const blank = (t: object) => Object.values(t).every((v) => !v);
export const known = (b: { cur: object; prev: object }): Known => ({ now: !blank(b.cur), before: !blank(b.prev) });
/**
 * Channels added up, such as one client's Meta and Google Ads: the one with data in only one of the two periods. Because of it the sum would seem to
 * rise or fall, so it is named in place of the change. One that stopped goes before one that started. Null without one, and when a whole period is empty.
 */
export function channelGap<C extends { cur?: object; prev?: object }>(channels: C[]): { channel: C; missing: keyof Known } | null {
  const sent = (t?: object) => !!t && !blank(t);
  if (!channels.some((c) => sent(c.cur)) || !channels.some((c) => sent(c.prev))) return null;
  const stopped = channels.find((c) => !sent(c.cur) && sent(c.prev)), started = channels.find((c) => sent(c.cur) && !sent(c.prev));
  return stopped ? { channel: stopped, missing: "now" } : started ? { channel: started, missing: "before" } : null;
}
/** A channel's figures for the report, left out only when neither period has any: a channel that went quiet stays in, so the report can say so. */
export const reportBlock = <T extends object>(cur: T | null, prev: T | null) => (cur && prev && !(blank(cur) && blank(prev)) ? { cur, prev } : undefined);

/** Search terms by position are read from Google on their own, so figures of their own count even when the totals are missing. */
export function termsKnown(seo: NonNullable<ReportData["seo"]>): Known {
  const total = known(seo), own = (k: "keywords" | "prevKeywords") => !!seo.keywords?.bands.some((b) => b[k]);
  return { now: total.now || own("keywords"), before: total.before || own("prevKeywords") };
}

/** Goals by page are counted by Google Analytics: none at all is only a real 0 when Analytics has data for that period. For enquiries in the CRM, when it was read for it (withReadDays in page-leads-rules.ts). */
export function goalsKnown({ pageLeads: p, analytics: a }: Pick<ReportData, "pageLeads" | "analytics">): Known {
  const has = p?.source === "ga4" && a ? known(a) : p?.known;
  if (!p || !has) return { now: true, before: true };
  return { now: p.total > 0 || has.now, before: p.prevTotal > 0 || has.before };
}

/** A shop's sales come from Google Analytics and its ad spend from the ad accounts, so one can be missing without the other. Ads that ran without spending are a real 0. */
export function adSpendKnown({ ecommerce: e, meta, googleAds }: Pick<ReportData, "ecommerce" | "meta" | "googleAds">): Known {
  const ran = (when: "cur" | "prev") => [meta, googleAds].some((b) => b && !blank(b[when]));
  return { now: !!e?.spend || ran("cur"), before: !!e?.previousSpend || ran("prev") };
}

/** For the AI: a channel without any data, and a period before without any. It may turn neither into a fall, a failure or a start. AI_NOTES in report-plain-rules.ts keeps both from a client. */
export const noData = (label: string) => `${label}: NO DATA imported for this period (account not connected, no delivery, or sync pending). Do not describe this as zero performance, a failure, or a new campaign, and do not recommend actions for it.`;
export const NO_PREVIOUS = " Previous period: NO DATA, so make no comparison and do not call the channel new or newly launched.";
