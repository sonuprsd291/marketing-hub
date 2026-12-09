// Pure date helpers for the date picker (ISO "YYYY-MM-DD" strings, no time zones). No server imports: tested directly.
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const pad = (n: number) => String(n).padStart(2, "0");
const toIso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const parse = (iso: string) => new Date(`${iso}T00:00:00Z`);

export const isIsoDate = (v: string | null | undefined): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && toIso(parse(v)) === v;
export const addDays = (iso: string, n: number) => { const d = parse(iso); d.setUTCDate(d.getUTCDate() + n); return toIso(d); };
/** First day of the month `n` months away from the month holding `iso`. */
export const addMonths = (iso: string, n: number) => { const d = parse(`${iso.slice(0, 7)}-01`); d.setUTCMonth(d.getUTCMonth() + n); return toIso(d); };
export const monthTitle = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
export const WEEK_HEAD = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
/** The 6 × 7 days shown for a month, weeks starting Monday. */
export function monthGrid(iso: string): string[] {
  const first = `${iso.slice(0, 7)}-01`;
  const start = addDays(first, -((parse(first).getUTCDay() + 6) % 7));
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}
/** Can this day be picked? */
export const inRange = (iso: string, min?: string | null, max?: string | null) => (!min || iso >= min) && (!max || iso <= max);
/** Friendly label: "Today", "Yesterday", "Tomorrow", "Wed, 9 Dec", or "Wed, 9 Dec 2027" in another year. */
export function dateLabel(iso: string, today: string): string {
  if (iso === today) return "Today";
  if (iso === addDays(today, -1)) return "Yesterday";
  if (iso === addDays(today, 1)) return "Tomorrow";
  const d = parse(iso);
  return `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()].slice(0, 3)}${iso.slice(0, 4) !== today.slice(0, 4) ? ` ${iso.slice(0, 4)}` : ""}`;
}
/** One-click choices. "past" suits logs (today, yesterday); "future" suits due dates. Out-of-range ones are dropped. */
export function quickPicks(kind: "past" | "future", today: string, min?: string | null, max?: string | null): { label: string; day: string }[] {
  const dow = (parse(today).getUTCDay() + 6) % 7; // 0 = Monday
  const list = kind === "past"
    ? [{ label: "Today", day: today }, { label: "Yesterday", day: addDays(today, -1) }, { label: "2 days ago", day: addDays(today, -2) }]
    : [{ label: "Today", day: today }, { label: "Tomorrow", day: addDays(today, 1) }, { label: "Next Monday", day: addDays(today, 7 - dow) }, { label: "In a week", day: addDays(today, 7) }];
  return list.filter((p) => inRange(p.day, min, max));
}
/** Today's date in India (the Hub's time zone). */
export const istToday = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
