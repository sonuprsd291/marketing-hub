/** Work log: each person writes down what they worked on, for which client and for how long. Separate from tasks.
 * Pure (no server imports) so scripts/test-work-log.mjs can import it. */
import { addDays, format, getDay, parseISO } from "date-fns";
import { parseMinutes, SERVICE_KEYS, type TaskService } from "./task-rules";

const ymd = (d: Date) => format(d, "yyyy-MM-dd");
const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(parseISO(v).getTime()) && ymd(parseISO(v)) === v;

/** One-tap time choices on the form, in minutes. */
export const TIME_CHOICES = [15, 30, 45, 60, 90, 120, 180, 240] as const;
/** A full working day, for the progress bar. */
export const DAY_TARGET_MINUTES = 8 * 60;
/** People can add, change or remove their own entries for this many days back. Owners and admins can always. */
export const EDIT_DAYS = 7;
export const MAX_NOTE = 2000;

export type WorkLogInput = { note: string; minutes: string; customMinutes?: string; day: string; service: string; clientId: string; taskId: string; link: string };
export type WorkLogFields = { note: string; minutes: number; day: string; service: TaskService; clientId: string | null; taskId: string | null; link: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Oldest day a person may log or change: EDIT_DAYS back from today, or any day for managers. */
export const earliestDay = (today: string, manager: boolean) => (manager ? "2000-01-01" : ymd(addDays(parseISO(today), -EDIT_DAYS)));

/** Check one entry from the form. Returns the clean fields or a plain-English error. */
export function readWorkLog(i: WorkLogInput, today: string, manager = false): { ok: WorkLogFields } | { error: string } {
  const note = i.note.trim().replace(/\r\n/g, "\n");
  if (!note) return { error: "Write what you worked on." };
  if (note.length > MAX_NOTE) return { error: `Keep it under ${MAX_NOTE} characters.` };
  const raw = (i.customMinutes ?? "").trim() || i.minutes.trim();
  const minutes = raw ? parseMinutes(raw) : null;
  if (!minutes) return { error: "Pick how long it took (e.g. 30m, 1h 30m)." };
  const day = i.day.trim() || today;
  if (!isDay(day)) return { error: "Pick a valid date." };
  if (day > today) return { error: "You can't log work for a future day." };
  if (day < earliestDay(today, manager)) return { error: `You can only log the last ${EDIT_DAYS} days. Ask an admin to add older work.` };
  const service = ((SERVICE_KEYS as string[]).includes(i.service) ? i.service : "other") as TaskService;
  const clientId = i.clientId.trim() || null, taskId = i.taskId.trim() || null;
  if (clientId && !UUID.test(clientId)) return { error: "Pick a client from the list." };
  if (taskId && !UUID.test(taskId)) return { error: "Pick a task from the list." };
  const link = i.link.trim() || null;
  if (link && (link.length > 1000 || !/^https?:\/\/\S+$/i.test(link))) return { error: "The link must start with http:// or https://." };
  return { ok: { note, minutes, day, service, clientId, taskId, link } };
}

/** Can this person change or remove the entry? Their own within EDIT_DAYS; managers any. */
export function canChange(entry: { userId: string | null; day: string }, me: { id: string; manager: boolean }, today: string) {
  if (me.manager) return true;
  return entry.userId === me.id && entry.day >= earliestDay(today, false) && entry.day <= today;
}

/** Monday–Sunday of the week holding `day`. */
export function weekOf(day: string): string[] {
  const d = parseISO(day), mon = addDays(d, -((getDay(d) + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => ymd(addDays(mon, i)));
}

/** Total minutes per key (person, client…) per day, and per key overall. */
export function totalsBy<T extends { day: string; minutes: number }>(rows: T[], key: (r: T) => string) {
  const byDay = new Map<string, Map<string, number>>(), total = new Map<string, number>();
  for (const r of rows) {
    const k = key(r);
    const days = byDay.get(k) ?? new Map<string, number>();
    days.set(r.day, (days.get(r.day) ?? 0) + r.minutes);
    byDay.set(k, days);
    total.set(k, (total.get(k) ?? 0) + r.minutes);
  }
  return { byDay, total };
}

/** Weekdays (Mon–Sat) up to yesterday with nothing logged: the gaps to fill. Sunday is off. Today isn't a gap yet. */
export function missingDays(days: string[], logged: Set<string>, today: string) {
  return days.filter((d) => d < today && getDay(parseISO(d)) !== 0 && !logged.has(d));
}

/** Share of a full day, capped at 100, for the progress bar. */
export const dayProgress = (minutes: number) => Math.min(100, Math.round((minutes / DAY_TARGET_MINUTES) * 100));

/** "15m", "1h", "1h 30m" for the time buttons. */
export const timeLabel = (m: number) => (m < 60 ? `${m}m` : m % 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m / 60}h`);
