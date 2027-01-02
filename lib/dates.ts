import { addDays, endOfMonth, format, parseISO, startOfMonth, subDays, subMonths } from "date-fns";

export const ymd = (d: Date) => format(d, "yyyy-MM-dd");
// India time, so the server and every browser agree on what "today" is (a browser elsewhere, or near
// midnight, used to show a different date range from the server's and React had to rebuild the page).
const IST_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" });
/** Today's date in India time, as yyyy-MM-dd. */
export const today = () => IST_DAY.format(new Date());
/** The India date a moment falls on, as yyyy-MM-dd. */
export const indiaDay = (d: Date) => IST_DAY.format(d);
/** Noon today (India date): a safe Date for month arithmetic in any time zone. */
export const todayDate = () => parseISO(`${today()}T12:00:00`);
export const daysAgo = (n: number) => ymd(subDays(todayDate(), n));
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
  const ref = subMonths(todayDate(), 1);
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

/** Google Analytics takes up to 48 hours to finish a day: the first day a period ending on `end` is final. */
export const ga4FinalFrom = (end: string) => shift(end, 3);

export const prettyRange = (r: Range) =>
  `${format(parseISO(r.start), "d MMM")} – ${format(parseISO(r.end), "d MMM yyyy")}`;

/** Date and time; a date-only value ("2026-11-25") shows just the date instead of a made-up midnight time. */
export const prettyDate = (d: Date | string | null | undefined) =>
  !d ? "—" : typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? format(parseISO(d), "d MMM yyyy") : format(typeof d === "string" ? new Date(d) : d, "d MMM yyyy, HH:mm");

/** A Date `n` days before now (for timestamp filters). */
export const sinceDays = (n: number) => new Date(Date.now() - n * 864e5);
