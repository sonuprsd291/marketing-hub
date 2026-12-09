import "server-only";
import { and, between, eq, gte, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { db, tasks, taskLogs } from "./db";
import { taskToday } from "./tasks";
import { expectedDays, checkUpTo } from "./daily-work-rules";

/** The hour now in India (0–23). */
export const istHour = () => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23" }).format(new Date()));

export type LogDays = Map<string, Map<string, boolean>>;

/**
 * Repeating work that could be expected between `from` and `to`, with every day logged on it (worked = true,
 * skipped or blocked = false). `clientIds` null = all clients (internal work included).
 */
export async function repeatingWork(from: string, to: string, clientIds: string[] | null, extra?: SQL) {
  const scope = clientIds ? (clientIds.length ? inArray(tasks.clientId, clientIds) : sql`false`) : undefined;
  const list = await db.select().from(tasks).where(and(
    ne(tasks.recurrence, "none"), ne(tasks.status, "cancelled"), scope, extra,
    or(isNull(tasks.endDate), gte(tasks.endDate, from)),
    sql`coalesce(${tasks.startDate}, ${tasks.dueDate}) <= ${to}`,
  ));
  const logs: LogDays = new Map();
  if (list.length) {
    const rows = await db.select({ taskId: taskLogs.taskId, day: taskLogs.day, worked: sql<boolean>`bool_or(coalesce(${taskLogs.outcome}, 'done') in ('done','partial'))` })
      .from(taskLogs).where(and(inArray(taskLogs.taskId, list.map((t) => t.id)), eq(taskLogs.kind, "work"), between(taskLogs.day, from, to))).groupBy(taskLogs.taskId, taskLogs.day);
    for (const r of rows) { const m = logs.get(r.taskId) ?? new Map<string, boolean>(); m.set(r.day, !!r.worked); logs.set(r.taskId, m); }
  }
  return { tasks: list, logs };
}

/** Per client: repeating tasks running this month, days expected so far (today from 7 PM) and days with work logged. */
export async function monthRepeating(clientIds: string[], month: { start: string; end: string }) {
  const out = new Map<string, { tasks: number; days: number; daysWorked: number }>();
  if (!clientIds.length) return out;
  const upTo = checkUpTo(taskToday(), istHour());
  const { tasks: list, logs } = await repeatingWork(month.start, month.end, clientIds);
  for (const t of list) {
    if (!t.clientId) continue;
    const r = out.get(t.clientId) ?? { tasks: 0, days: 0, daysWorked: 0 };
    r.tasks++;
    if (upTo >= month.start) {
      const days = expectedDays(t, month.start, upTo < month.end ? upTo : month.end);
      r.days += days.length;
      r.daysWorked += days.filter((d) => logs.get(t.id)?.get(d)).length;
    }
    out.set(t.clientId, r);
  }
  return out;
}
