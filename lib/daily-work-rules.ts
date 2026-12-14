/** Daily accountability for repeating work: which days are expected, which were logged, missed streaks, heatmaps,
 * month progress and the repeating work planned from a client's services. Pure (no server imports) so
 * scripts/test-daily-work.mjs can import it. */
import { addDays, endOfMonth, format, getDate, getDay, parseISO } from "date-fns";
import type { ServiceId } from "./client-services";
import type { TaskService } from "./task-rules";

const ymd = (d: Date) => format(d, "yyyy-MM-dd");

export type ScheduledTask = { recurrence: string; repeatDays?: number[] | null; startDate: string | null; endDate?: string | null; dueDate?: string | null; status?: string };

/** The first day a repeating task counts from: its start date, else its due date. */
export const startOf = (t: ScheduledTask) => t.startDate ?? t.dueDate ?? null;

/** Is repeating work scheduled on `day`? Daily = every day (or the ticked weekdays); weekly = the ticked weekdays
 * (or the start day's weekday); monthly = the start's day of month (31st → last day of a short month). */
export function scheduledOn(t: ScheduledTask, day: string): boolean {
  const start = startOf(t);
  if (t.recurrence === "none" || !start || day < start || (t.endDate && day > t.endDate)) return false;
  const d = parseISO(day), days = [...new Set(t.repeatDays ?? [])];
  if (t.recurrence === "daily") return !days.length || days.includes(getDay(d));
  if (t.recurrence === "weekly") return (days.length ? days : [getDay(parseISO(start))]).includes(getDay(d));
  if (t.recurrence === "monthly") { const want = getDate(parseISO(start)), last = getDate(endOfMonth(d)); return getDate(d) === Math.min(want, last); }
  return false;
}

/** Each day from `from` to `to` (inclusive). */
export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = parseISO(from); ymd(d) <= to; d = addDays(d, 1)) out.push(ymd(d));
  return out;
}

/** Days the task was expected to be logged between `from` and `to`. Cancelled work expects nothing. */
export const expectedDays = (t: ScheduledTask, from: string, to: string) => (t.status === "cancelled" ? [] : eachDay(from, to).filter((d) => scheduledOn(t, d)));

/**
 * Missed days in a row, counting back from `upTo` (inclusive): scheduled days with no log at all.
 * Unscheduled days are skipped over; the first logged scheduled day ends the streak.
 */
export function missedStreak(t: ScheduledTask, logged: Set<string>, upTo: string, lookBack = 31): number {
  let n = 0;
  for (let d = parseISO(upTo), i = 0; i < lookBack; d = addDays(d, -1), i++) {
    const day = ymd(d);
    if (!scheduledOn(t, day)) { if (startOf(t) && day < startOf(t)!) break; continue; }
    if (logged.has(day)) break;
    n++;
  }
  return n;
}

/** The day to check missed logs up to: today counts only from 7 PM (IST); before that, yesterday. */
export const checkUpTo = (today: string, hour: number) => (hour >= EVENING_HOUR ? today : ymd(addDays(parseISO(today), -1)));
/** Hour (IST) after which a day with no log counts as missed. */
export const EVENING_HOUR = 19;
/** Missed days in a row that put repeating work into "Needs you". */
export const MISSED_ALERT = 2;

// ─── Heatmap: expected vs logged per day ───
export type Cell = "off" | "done" | "part" | "missed" | "open" | "future";
export type HeatTask = ScheduledTask & { id: string };
export type HeatRow = { key: string; cells: Cell[]; expected: number; logged: number; worked: number; pct: number | null };

/**
 * One heatmap row: for each day, how many of the row's tasks were expected and how many were logged.
 * `logs` maps task id → day → worked (true) or skipped/blocked (false). Days after `today` are "future";
 * today is "open" until logged, unless `todayOpen` is false (after 7 PM), when it counts like any past day.
 */
export function heatRow(key: string, tasks: HeatTask[], logs: Map<string, Map<string, boolean>>, days: string[], today: string, todayOpen = true): HeatRow {
  let expected = 0, logged = 0, worked = 0;
  const cells = days.map((day): Cell => {
    if (day > today) return "future";
    const due = tasks.filter((t) => scheduledOn(t, day) && t.status !== "cancelled");
    if (!due.length) return "off";
    const done = due.filter((t) => logs.get(t.id)?.has(day));
    const ok = done.filter((t) => logs.get(t.id)!.get(day)).length;
    if (todayOpen && day === today && done.length < due.length) { logged += done.length; worked += ok; expected += done.length; return done.length ? "part" : "open"; }
    expected += due.length; logged += done.length; worked += ok;
    return done.length === due.length ? "done" : done.length ? "part" : "missed";
  });
  return { key, cells, expected, logged, worked, pct: expected ? Math.round((logged / expected) * 100) : null };
}

/** Group tasks into heatmap rows by a key (person or client), busiest first. */
export function heatRows<T extends HeatTask>(tasks: T[], keyOf: (t: T) => string, logs: Map<string, Map<string, boolean>>, days: string[], today: string, todayOpen = true): HeatRow[] {
  const groups = new Map<string, T[]>();
  for (const t of tasks) { const k = keyOf(t); groups.set(k, [...(groups.get(k) ?? []), t]); }
  return [...groups].map(([k, ts]) => heatRow(k, ts, logs, days, today, todayOpen)).filter((r) => r.expected || r.cells.some((c) => c === "open")).sort((a, b) => b.expected - a.expected);
}

// ─── Month progress: one-off tasks done + days logged ÷ days expected ───
export type Progress = { tasks: number; tasksDone: number; days: number; daysWorked: number };
/** Share of the month's work done so far, 0–100, or null when nothing is planned. */
export const progressPct = (p: Progress) => (p.tasks + p.days ? Math.round(((p.tasksDone + Math.min(p.daysWorked, p.days)) / (p.tasks + p.days)) * 100) : null);

// ─── Repeating work planned with the month, from the services a client buys ───
export type RepeatPlan = { title: string; service: TaskService; type: string; days: number[]; perDay: number; aMonth: string };
export const REPEAT_PLANS: Partial<Record<ServiceId, RepeatPlan[]>> = {
  seo: [
    // No link quotas or article-directory submissions: Google's spam policies treat those as link schemes.
    { title: "Off-page outreach", service: "seo", type: "Backlinks / off-page", days: [2], perDay: 1, aMonth: "one session every Tuesday: business listings, suppliers, partners, associations and local press (no paid, directory or article-submission links)" },
    { title: "Ask customers for Google reviews", service: "seo", type: "Local SEO", days: [4], perDay: 1, aMonth: "send the review link to every recent customer each Thursday (ask everyone, never only happy customers)" },
  ],
};

/** The repeating work to create when a month is planned: runs from the later of the month start and today to the month end. */
export function repeatingForMonth(services: ServiceId[], month: string, today: string) {
  const first = `${month}-01`, last = ymd(endOfMonth(parseISO(first)));
  const start = today > first ? today : first;
  if (start > last) return [];
  return services.flatMap((s) => REPEAT_PLANS[s] ?? []).flatMap((p) => {
    const t = { recurrence: "weekly", repeatDays: p.days, startDate: start, endDate: last };
    const firstDay = eachDay(start, last).find((d) => scheduledOn(t, d));
    return firstDay ? [{ title: p.title, service: p.service, type: p.type, recurrence: "weekly" as const, repeatDays: p.days, target: p.perDay, startDate: start, dueDate: firstDay, endDate: last, aMonth: p.aMonth }] : [];
  });
}

/** Drop planned repeating work the client already has running (same service and title, or same service and type). */
export function newRepeating<T extends { title: string; service: string; type: string }>(rows: T[], running: { title: string; service: string; type: string | null }[]) {
  const norm = (s: string | null) => (s ?? "").trim().toLowerCase();
  return rows.filter((r) => !running.some((x) => x.service === r.service && (norm(x.title) === norm(r.title) || (!!x.type && norm(x.type) === norm(r.type)))));
}
