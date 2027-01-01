/**
 * How the Claude connector says that a figure is missing. "Not connected", "not read yet", "no data", "too little data" and 0 are different results:
 * an unknown figure is null and `dataNote` says why, a real 0 stays 0, and nothing is compared with a period that sent nothing. Otherwise Claude would
 * tell of a fall, or of growth, that never happened. (Too few impressions for a position or a click rate: noChance in seo-number-rules.ts.)
 * These notes are for Claude. One of them can end up in a report's summary, so AI_NOTES in report-plain-rules.ts turns each into what a client may read.
 * Pure: no server imports, so scripts/test-mcp-numbers.mjs can load it.
 */
import type { Known } from "./report-data-rules";

export const NO_BEFORE = "No data for the period before, so nothing is compared: not growth from 0.";
export const NO_NOW = "No data in this period, so nothing is compared: not a fall to 0.";
export const NO_DATA = "No data in this period or the one before: unknown, not 0.";
export const NOT_READ = "Connected, but not read yet: unknown, not 0.";
const FAILED = " The latest sync failed.";

/** When a linked account was last read, and whether the latest try failed. */
export type LinkState = { lastSyncAt: Date | null; lastError: string | null };
export const withFailure = (note: string, link?: Pick<LinkState, "lastError">) => (link?.lastError ? note + FAILED : note);

/** Why a figure or its change is missing. Undefined when both periods have data. */
export function periodNote(has: Known, link?: LinkState): string | undefined {
  if (has.now) return has.before ? undefined : NO_BEFORE;
  return withFailure(has.before ? NO_NOW : link && !link.lastSyncAt ? NOT_READ : NO_DATA, link);
}
/** Google publishes late: days that have not arrived yet would read as a fall, and days missing before as growth. The share is the client report's (local-report-rules.ts). */
export const daysNote = (now: number, before: number) =>
  Math.min(now, before) < Math.max(now, before) * 0.9 ? `This period has data for ${now} ${now === 1 ? "day" : "days"}, the one before for ${before}: missing days can explain part of a change.` : undefined;

/**
 * Leads, orders and reviews have no row for a day without any, so only the days they were read for can say 0. `from`: the first of those days (null = all of
 * the past), `to`: the day of the last good read. `none`: not one day of the range was read. Days still to come are not missing.
 */
export function readGap(what: string, r: { start: string; end: string }, read: { from: string | null; to: string }, today = new Date().toISOString().slice(0, 10)) {
  const end = r.end > today && r.start <= today ? today : r.end, early = !!read.from && r.start < read.from, late = end > read.to;
  const note = early && late ? `${what} read from ${read.from} to ${read.to}: other days are missing, not 0.` : early ? `${what} read from ${read.from} on: earlier days are missing, not 0.` : late ? `${what} read up to ${read.to}: later days are missing, not 0.` : undefined;
  return { none: (!!read.from && r.end < read.from) || r.start > read.to, note };
}

/** Change in percent, one decimal. Null from 0: there is no percentage then. */
export const changePct = (a: number, b: number) => (b ? Math.round(((a - b) / b) * 1000) / 10 : null);
/** A share of clicks, null without any clicks to take it of: hiddenShare(), breakdown() and trafficValue() give 0 there, to calculate with. A real 0 stays 0. */
export const clickShare = (share: number, clicks: number) => (clicks > 0 ? share : null);
/** The change in these figures, only between two periods that both have data. */
export const changeIn = <T extends object, K extends keyof T & string>(cur: T, old: T, has: Known, keys: readonly K[]) =>
  (has.now && has.before ? Object.fromEntries(keys.map((k) => [k, changePct(Number(cur[k]), Number(old[k]))])) as Record<K, number | null> : null);
/** Two periods of one source, null for the one without data, and why. */
export const periods = <T extends object>(cur: T, old: T, has: Known, note = periodNote(has)) => ({ current: has.now ? cur : null, previous: has.before ? old : null, ...(note ? { dataNote: note } : {}) });
/** The same figures with nothing known about any of them. */
export const unknown = <T extends object>(figures: T) => Object.fromEntries(Object.keys(figures).map((k) => [k, null])) as { [K in keyof T]: null };
/** A row without the figures that are not known: the rest of it stays. */
export const hide = <T extends object, K extends keyof T>(row: T, keys: readonly K[], known: boolean) => (known ? row : { ...row, ...Object.fromEntries(keys.map((k) => [k, null])) }) as Omit<T, K> & { [P in K]: T[P] | null };
/** Several notes as one, or none at all. */
export const dataNote = (...notes: (string | null | undefined | false)[]): { dataNote?: string } => { const all = notes.filter(Boolean); return all.length ? { dataNote: all.join(" ") } : {}; };
