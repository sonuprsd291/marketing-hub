/**
 * Leads, orders, reviews, rich results and Shopping clicks have no row for a day without any, so only the days they were read for can say "none". The other
 * days are missing, and the screens say so: a source nobody read would look like a client without a single lead, order, review or click.
 * Pure: no server imports, so scripts/test-read-days.mjs can load it. (The same for the Claude connector: mcp-number-rules.ts.)
 */
import { prettyDate, type Range } from "./dates";

/** The first day that was read (null = all of the past) and the day of the last good read. */
export type ReadDays = { from: string | null; to: string };

/** Which days of a range were not read: the first ones, the last ones, or (`none`) all of them. Days still to come are not missing. */
export function unreadDays(r: Range, read: ReadDays, today = new Date().toISOString().slice(0, 10)) {
  const end = r.end > today && r.start <= today ? today : r.end;
  return { early: !!read.from && r.start < read.from, late: end > read.to, none: (!!read.from && r.end < read.from) || r.start > read.to };
}

/** Merchant Center and LinkedIn are read for the last 90 days up to yesterday, every time. */
export const READ_BACK = 90;
const dayBefore = (at: Date, days: number) => new Date(+at - days * 86400000).toISOString().slice(0, 10);
/** The first day such a link has read: counted back from its first good read, which is its `createdAt`. */
export const firstRead = (link: { createdAt: Date }) => dayBefore(link.createdAt, READ_BACK);
/**
 * The days a Merchant Center account or LinkedIn page was read for: up to the day before the last good read. Null = not one.
 * `stored`: the first and last day kept for this account. The same account can have been linked before: its `older` days, from before `firstRead`, only count
 * when nearly all of them are there. Otherwise another one was linked in between, and the days nobody read would pass for days without a click.
 */
export function linkDays(link: { createdAt: Date; lastSyncAt: Date | null }, { first, last, older }: { first: string | null; last: string | null; older: number }): ReadDays | null {
  if (!link.lastSyncAt) return first && last ? { from: first, to: last } : null;
  const from = firstRead(link), span = first ? (Date.parse(from) - Date.parse(first)) / 86400000 : 0;
  return { from: first && span > 0 && older >= span * 0.9 ? first : from, to: dayBefore(link.lastSyncAt, 1) };
}

/** Whether nearly as many days were read in one period as in the other. If not, the missing ones would read as a fall or as growth (the share is daysNote's in mcp-number-rules.ts). */
export function sameDays(now: Range, before: Range, read: ReadDays | null) {
  const days = ({ start, end }: Range) => (read ? Math.max(0, (Date.parse(end < read.to ? end : read.to) - Date.parse(read.from && read.from > start ? read.from : start)) / 86400000 + 1) : 0);
  const [a, b] = [days(now), days(before)];
  return Math.min(a, b) > 0 && Math.min(a, b) >= Math.max(a, b) * 0.9;
}

/** Which leads of one source are missing from a range, in one sentence. Null when it was read for every day. `read`: null = never; `failed`: the latest try went wrong. */
export function missingLeads(source: string, r: Range, read: ReadDays | null, failed: boolean, today?: string, what = "leads") {
  if (!read) return `${source} ${failed ? "could not be read" : "has not been read yet"}, so its ${what} are missing here.`;
  const { early, late } = unreadDays(r, read, today), tried = late && failed ? " The latest try failed." : "";
  if (early && late) return `${source} is read from ${prettyDate(read.from)} to ${prettyDate(read.to)}, so its ${what} on other days are missing here.${tried}`;
  return early ? `${source} is read from ${prettyDate(read.from)} on, so its earlier ${what} are missing here.` : late ? `${source} is read up to ${prettyDate(read.to)}, so its later ${what} are missing here.${tried}` : null;
}
