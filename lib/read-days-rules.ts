/**
 * Leads, orders, reviews and rich results have no row for a day without any, so only the days they were read for can say "none". The other days are
 * missing, and the screens say so: a source nobody read would look like a client without a single lead, order or review.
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

/** Which leads of one source are missing from a range, in one sentence. Null when it was read for every day. `read`: null = never; `failed`: the latest try went wrong. */
export function missingLeads(source: string, r: Range, read: ReadDays | null, failed: boolean, today?: string) {
  if (!read) return `${source} ${failed ? "could not be read" : "has not been read yet"}, so its leads are missing here.`;
  const { early, late } = unreadDays(r, read, today), tried = late && failed ? " The latest try failed." : "";
  if (early && late) return `${source} is read from ${prettyDate(read.from)} to ${prettyDate(read.to)}, so its leads on other days are missing here.${tried}`;
  return early ? `${source} is read from ${prettyDate(read.from)} on, so its earlier leads are missing here.` : late ? `${source} is read up to ${prettyDate(read.to)}, so its later leads are missing here.${tried}` : null;
}
