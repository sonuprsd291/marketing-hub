/**
 * Which IndiaMART enquiries the Hub has read, and what to ask for next. IndiaMART gives at most 7 days per call, nothing older than 365 days, and what came in before a key was made
 * only from 24 hours after that. So after a new key the new enquiries come first, and the days it missed follow a day later. Until then those days count as not read, not as 0.
 * Pure (no server imports) so scripts/test-indiamart-rules.mjs can import it.
 */
import type { ReadDays } from "./read-days-rules";

/**
 * The link's settings (client_integrations.config): moments, as ISO text. A link from before one of them was kept doesn't have it.
 * lastCall   IndiaMART was last asked, for anything
 * keyAt      the key was saved
 * pulledTo   new enquiries are read up to here (keyAt: none yet with this key)
 * gapFrom    from here to keyAt is still to be read; removed once it is
 * gapCall    IndiaMART was last asked for that
 * readFrom   nothing before this is read
 * accountAt  the first key of this account was saved
 */
type Settings = Record<string, string>;
/** What the person fills in. `account`: whose the new key is, null for a first link. IndiaMART doesn't tell the Hub. */
export type KeyForm = { newKey: boolean; account: "same" | "other" | null; forward: boolean };

const MINUTE = 60_000, DAY = 1440 * MINUTE;
const ms = (moment: string) => Date.parse(moment), iso = (t: number) => new Date(t).toISOString(), day = (moment: string) => moment.slice(0, 10);

/** How far back a first key goes, and how old a missed enquiry may be to still go to the Business Suite. */
export const FIRST_PULL_DAYS = 7;
/** The most for one call: a minute short of IndiaMART's 7 days. */
const STRETCH = 7 * DAY - MINUTE;
/** How long IndiaMART keeps an enquiry: an hour short of its 365 days. */
const KEPT = 365 * DAY - 60 * MINUTE;
/** How long IndiaMART holds back what came in before a key was made. Counted from when the key was saved: the Hub doesn't know when it was made. */
const HELD = DAY;

const startKey = (was: Settings | undefined, now: Date, stopped?: string): Settings => {
  const at = now.toISOString(), first = iso(+now - STRETCH);
  const next: Settings = { ...was, lastCall: at, keyAt: at, pulledTo: at, ...(stopped ? { gapFrom: stopped } : { gapFrom: first, readFrom: first, accountAt: at }) };
  delete next.gapCall;
  return next;
};
/**
 * What saving the form changes, from the saved settings (undefined for a first link):
 * - no new key: only the tick box. Nothing starts over.
 * - a new key of the same account: goes on where the old key stopped, so no day is skipped and what was read stays read.
 * - another account: starts over like a first link. isNewSource() sees the new accountAt, and the link counts as never read.
 */
export function formSettings(was: Settings | undefined, form: KeyForm, now: Date): Settings {
  const next = form.newKey ? startKey(was, now, form.account === "same" ? was?.gapFrom ?? was?.pulledTo : undefined) : was;
  return { ...next, forward: form.forward ? "1" : "0" };
}
/** A key from before keyAt was kept and not read yet is like a first key, saved when it was last tried. */
const settled = (c: Settings, now: Date): Settings => (c.pulledTo ? c : startKey(c, new Date(c.lastCall ?? now)));

/** What is still to be read from before the key, and from when IndiaMART is sure to give it. Null when there is nothing, or when IndiaMART no longer has it. */
export function missedDays(c: Settings, now: Date) {
  const from = c.gapFrom && iso(Math.max(ms(c.gapFrom), +now - KEPT));
  return from && from < c.keyAt ? { from, to: c.keyAt, readable: iso(ms(c.keyAt) + HELD) } : null;
}

/** One call to IndiaMART. `missed`: for days from before the key. `sure`: nothing is held back any more, so an empty answer means there was nothing. */
export type Pull = { missed: boolean; sure: boolean; from: Date; to: Date };
/**
 * What to ask for now. New enquiries come first. After that every other call is for the missed days, oldest first, so new ones keep coming in meanwhile.
 * Missed days are also tried once in the first 24 hours: if the key was made earlier than it was saved, IndiaMART gives them already. `newOnly`: the button.
 */
export function nextPull(saved: Settings, now: Date, newOnly = false): Pull {
  const c = settled(saved, now), turn = !newOnly && c.pulledTo !== c.keyAt && c.gapCall !== c.lastCall, gap = turn ? missedDays(c, now) : null, sure = !gap || gap.readable <= now.toISOString();
  const missed = !!gap && (sure || !c.gapCall), from = ms(missed ? gap.from : c.pulledTo), end = missed ? ms(gap.to) : +now;
  return { missed, sure: sure || !missed, from: new Date(from), to: new Date(Math.min(end, from + STRETCH)) };
}
/** The settings when that call starts. */
export const asked = (c: Settings, p: Pull, now: Date): Settings => ({ ...settled(c, now), lastCall: now.toISOString(), ...(p.missed ? { gapCall: now.toISOString() } : {}) });
/** The settings once everything from that call is stored. Missed days that IndiaMART can still have held back stay missed: they are asked for again. */
export function pulled(c: Settings, p: Pull): Settings {
  const from = p.from.toISOString(), to = p.to.toISOString();
  if (!p.missed) return { ...c, pulledTo: to };
  if (!p.sure || !c.gapFrom) return c;
  // When IndiaMART no longer had the first missed days, only what comes after them is read without a hole.
  const next: Settings = { ...c, gapFrom: to, ...(from > c.gapFrom ? { readFrom: from } : {}) };
  if (to >= c.keyAt) { delete next.gapFrom; delete next.gapCall; }
  return next;
}

/** Nothing was read before the missed days: a first key, or one of another account. */
const isFirst = (c: Settings) => !!c.gapFrom && c.readFrom === c.gapFrom;
/** Up to when enquiries are read. Null: not read yet. */
export const readTo = (c: Settings): string | null => (c.gapFrom && c.pulledTo === c.keyAt ? (isFirst(c) ? null : c.gapFrom) : c.pulledTo ?? null);
/** The days that count as read, or null for none. `old`: for a link from before readFrom or pulledTo was kept. */
export function indiamartDays(c: Settings, old: { from: string; to: string }): ReadDays | null {
  // readFrom can be in the middle of a day. The next one is the first that is read from its start.
  const from = c.readFrom ? day(iso(ms(c.readFrom) + DAY - 1)) : old.from, to = readTo(c);
  if (!c.gapFrom) return { from, to: to ? day(to) : old.to };
  if (!to) return null;
  if (c.pulledTo === c.keyAt) return { from, to: day(to) };
  // The day the old key stopped and the day of the new key are read only in part, so they are missing too.
  const key = day(c.keyAt), first = isFirst(c);
  return { from: first ? key : from, to: day(to), gap: { from: first ? key : day(c.gapFrom), to: key } };
}

/** Whether an enquiry goes on to the Business Suite. A missed one from more than 7 days before the key is old news there: it is only counted in the Hub. */
export const isForSuite = (c: Settings, cameIn: Date) => !c.keyAt || +cameIn >= ms(c.keyAt) - FIRST_PULL_DAYS * DAY;
