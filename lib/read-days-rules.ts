/**
 * Leads, orders, reviews and rich results have no row for a day without any, so only the days they were read for can say "none". The other days are
 * missing, and the screens say so: a source nobody read would look like a client without a single lead, order or review. So do Shopping and LinkedIn figures.
 * Pure: no server imports, so scripts/test-read-days.mjs can load it. (The same for the Claude connector: mcp-number-rules.ts.)
 */
import { prettyDate, type Range } from "./dates";

/** The first day that was read (null = all of the past) and the day of the last good read. `gap`: days in between that were not read, or only in part. */
export type ReadDays = { from: string | null; to: string; gap?: { from: string; to: string } };

/** Which days of a range were not read: the first ones, the last ones, some in between (`gap`), or (`none`) all of them. Days still to come are not missing. */
export function unreadDays(r: Range, read: ReadDays, today = new Date().toISOString().slice(0, 10)) {
  const end = r.end > today && r.start <= today ? today : r.end, { from, to } = read;
  const gap = read.gap && read.gap.from <= end && read.gap.to >= r.start ? read.gap : undefined;
  const all = !!gap && gap.from <= (from && from > r.start ? from : r.start) && gap.to >= (to < end ? to : end);
  return { early: !!from && r.start < from, late: end > to, gap, none: (!!from && r.end < from) || r.start > to || all };
}

/** Which `what` (leads, figures) of one source is missing from a range, in a sentence or two. Null when it was read for every day. `read`: null = never; `failed`: the latest try went wrong. */
export function missingDays(source: string, what: string, r: Range, read: ReadDays | null, failed: boolean, today?: string) {
  if (!read) return `${source} ${failed ? "could not be read" : "has not been read yet"}, so its ${what} are missing here.`;
  const { early, late, gap } = unreadDays(r, read, today), then = gap && (gap.from === gap.to ? `on ${prettyDate(gap.from)}` : `from ${prettyDate(gap.from)} to ${prettyDate(gap.to)}`);
  const ends = early && late ? `${source} is read from ${prettyDate(read.from)} to ${prettyDate(read.to)}, so its ${what} on other days are missing here.`
    : early ? `${source} is read from ${prettyDate(read.from)} on, so its earlier ${what} are missing here.` : late ? `${source} is read up to ${prettyDate(read.to)}, so its later ${what} are missing here.` : null;
  const between = then && (ends ? `Those ${then} can be missing too.` : `${source} is not fully read ${then}, so ${what} from then can be missing here.`);
  return [ends, between, (late || gap) && failed && "The latest try failed."].filter(Boolean).join(" ") || null;
}
export const missingLeads = (source: string, r: Range, read: ReadDays | null, failed: boolean, today?: string) => missingDays(source, "leads", r, read, failed, today);

/** Every read of Merchant Center and LinkedIn goes this many days back. */
export const BACK_DAYS = 90;
const back = (from: Date) => new Date(+from - BACK_DAYS * 86400000).toISOString().slice(0, 10);
/** The days the linked account or page was read for. Null = not read since it was linked. */
export const linkDays = (link: { createdAt: Date; lastSyncAt: Date | null }) => (link.lastSyncAt ? { from: back(link.createdAt), to: link.lastSyncAt.toISOString().slice(0, 10) } : null);
/**
 * A good read: the link's `createdAt` from now on, which linkDays() counts back from. `had`: the first and last day read before, also from when the same
 * account or page was linked earlier. Those days still count when they reach into the ones read now. If not, nobody read the days between, and it starts anew.
 */
export const linkStart = (had: { from: string; to: string } | null, now = new Date()) => (had && had.to >= back(now) ? new Date(Math.min(+now, Date.parse(had.from) + BACK_DAYS * 86400000)) : now);
