import { addDays, endOfMonth, format, parseISO, startOfMonth, subDays, subMonths } from "date-fns";

export const ymd = (d: Date) => format(d, "yyyy-MM-dd");
export const today = () => ymd(new Date());
export const daysAgo = (n: number) => ymd(subDays(new Date(), n));
export const shift = (iso: string, days: number) => ymd(addDays(parseISO(iso), days));

export type Range = { start: string; end: string };

/** Last `days` complete days ending yesterday, plus the equal-length period before it. */
export function lastNDays(days: number): { current: Range; previous: Range } {
  const end = daysAgo(1);
  const start = daysAgo(days);
  return {
    current: { start, end },
    previous: { start: shift(start, -days), end: shift(start, -1) },
  };
}

/** Previous full calendar month, plus the month before it. */
export function lastMonth(): { current: Range; previous: Range } {
  const ref = subMonths(new Date(), 1);
  const prev = subMonths(ref, 1);
  return {
    current: { start: ymd(startOfMonth(ref)), end: ymd(endOfMonth(ref)) },
    previous: { start: ymd(startOfMonth(prev)), end: ymd(endOfMonth(prev)) },
  };
}

/** Search Console data lags ~2-3 days; shift a range back so periods are complete. */
export const GSC_LAG_DAYS = 2;
export const lagRange = (r: Range, lag = GSC_LAG_DAYS): Range => ({
  start: shift(r.start, -lag),
  end: shift(r.end, -lag),
});

export const prettyRange = (r: Range) =>
  `${format(parseISO(r.start), "d MMM")} – ${format(parseISO(r.end), "d MMM yyyy")}`;

/** Date and time; a date-only value ("2026-11-25") shows just the date instead of a made-up midnight time. */
export const prettyDate = (d: Date | string | null | undefined) =>
  !d ? "—" : typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? format(parseISO(d), "d MMM yyyy") : format(typeof d === "string" ? new Date(d) : d, "d MMM yyyy, HH:mm");

/** A Date `n` days before now (for timestamp filters). */
export const sinceDays = (n: number) => new Date(Date.now() - n * 864e5);
