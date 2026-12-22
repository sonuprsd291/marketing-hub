/**
 * SEO step 2: which keywords a person still has to look up on Google. Only High and Medium ones, and only when the
 * Hub has nothing to go on: no tag, no stored live results page and no page-one position for the site. Stored results
 * are reused as they are; nothing here asks for a new (paid) check. Pure, tested in scripts/test-seo-google-check.mjs.
 */
import { serpMix, type SerpRow } from "./serp-mix-rules";
import { priorityFor, type Priority, type SerpShows, type SopIntent, type VerdictSuggestion } from "./seo-sop-keywords";

/** Stored results pages older than this are not used (they are kept 180 days). */
export const LIVE_RESULT_DAYS = 90;
/** Search Console averages from a handful of views say little, so page one needs this many impressions (90 days). */
export const PAGE_ONE_IMPRESSIONS = 30;
/** What the Hub already collected for a tracked keyword: the last results page read, and the site's place in it. */
export type LiveEvidence = { shows: SerpShows | null; showsDate: string | null; position: number | null; positionDate: string | null };

/** The first page of a stored results page as one of the sheet's tags. Too few results to judge, or mostly videos: null. A different meaning or a brand list stays a person's call. */
export function showsFromResults(rows: SerpRow[]): SerpShows | null {
  const m = serpMix(rows);
  if (m.total < 5 || m.leading === "video") return null;
  if (m.leading === "directory" || m.leading === "marketplace" || m.leading === "article" || m.leading === "mixed") return m.leading;
  const top = rows.filter((r) => r.position <= 10), products = top.filter((r) => /\/(products?|shop|store|collections|buy)\b/i.test(r.url ?? "")).length;
  return products * 2 >= m.total ? "product" : "service";
}

/** "3 Dec" */
export const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
/** Why the site counts as already on page one, or null. Google shows it there, so the search means what the business sells. */
export function pageOne(k: { position: number | null; impressions: number }, live?: LiveEvidence): string | null {
  if (live?.position && live.positionDate && live.position <= 10) return `already on page one (place ${live.position}, live check ${day(live.positionDate)})`;
  // A live check that did not find the site on page one is more exact than an average.
  if (live?.positionDate) return null;
  return k.position && k.position <= 10 && k.impressions >= PAGE_ONE_IMPRESSIONS ? `already on page one (average ${k.position.toFixed(1)} in Search Console)` : null;
}

export const effectivePriority = (k: { priority: string | null; intent: string }) => (k.priority as Priority | null) ?? priorityFor(k.intent as SopIntent);
type Row = { verdict: string; priority: string | null; intent: string; searches: number | null; serpShows: string | null; position: number | null; impressions: number };
export type GoogleCheck = "due" | "done" | "not_needed";
/**
 * due = look it up on Google; done = tagged, or known from stored data; not_needed = Low, on hold, excluded or no volume.
 * A keyword still to decide is due only when the Hub can't suggest anything without a look at Google.
 */
export function googleCheck(k: Row, suggestion: Pick<VerdictSuggestion, "verdict"> | null, live?: LiveEvidence): GoogleCheck {
  if (k.verdict === "pending" && suggestion?.verdict === "pending") return "due";
  if ((k.verdict !== "pending" && k.verdict !== "keep") || suggestion?.verdict === "exclude" || !["high", "medium"].includes(effectivePriority(k)) || !(k.searches ?? 0)) return "not_needed";
  return k.serpShows || live?.shows || pageOne(k, live) ? "done" : "due";
}
