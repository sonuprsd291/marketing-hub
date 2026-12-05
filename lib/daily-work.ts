import "server-only";
import { and, between, eq, gte, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { addDays, format, parseISO } from "date-fns";
import { db, tasks, taskLogs, users, clients, type Task } from "./db";
import { taskToday, memberName } from "./tasks";
import { OPEN_STATUSES } from "./task-rules";
import { scheduledOn, expectedDays, missedStreak, checkUpTo, MISSED_ALERT } from "./daily-work-rules";
import { sendEmail } from "./email";
import { escapeHtml } from "./html";
import { isConfigured, agencyName } from "./settings";

const ymd = (d: Date) => format(d, "yyyy-MM-dd");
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

/** Open repeating work that has missed `min` or more scheduled days in a row (today counts from 7 PM). */
export async function missedWork(clientIds: string[] | null, min = MISSED_ALERT, extra?: SQL) {
  const upTo = checkUpTo(taskToday(), istHour());
  const from = ymd(addDays(parseISO(upTo), -31));
  const { tasks: list, logs } = await repeatingWork(from, upTo, clientIds, and(inArray(tasks.status, OPEN_STATUSES), extra));
  return list.map((t) => ({ task: t, streak: missedStreak(t, new Set(logs.get(t.id)?.keys() ?? []), upTo) })).filter((r) => r.streak >= min).sort((a, b) => b.streak - a.streak);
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

/**
 * The 7 PM check: everyone with repeating work due today and nothing logged gets one email listing it; owners and
 * admins get the team summary, including work missed 2+ days in a row. Returns a line for the job log.
 */
export async function eveningCheck(): Promise<string> {
  const today = taskToday();
  const { tasks: list, logs } = await repeatingWork(today, today, null, inArray(tasks.status, OPEN_STATUSES));
  const missing = list.filter((t) => scheduledOn(t, today) && !logs.get(t.id)?.has(today));
  const streaks = await missedWork(null);
  if (!missing.length && !streaks.length) return "Daily logs: everyone has logged today.";
  if (!(await isConfigured.smtp())) return `Daily logs: ${missing.length} not logged today, ${streaks.length} missed ${MISSED_ALERT}+ days in a row (email not set up, shown in the Hub only).`;
  const [members, names, agency] = await Promise.all([db.select().from(users).where(eq(users.active, true)), db.select({ id: clients.id, name: clients.name }).from(clients), agencyName()]);
  const client = new Map(names.map((c) => [c.id, c.name]));
  const app = process.env.APP_URL ?? "";
  const line = (t: Task, extra = "") => `<li><a href="${app}/tasks/${t.id}">${escapeHtml(t.title)}</a> · ${escapeHtml(t.clientId ? client.get(t.clientId) ?? "Client" : "Internal")}${extra}</li>`;
  const errors: string[] = [];
  let sent = 0;
  const byPerson = new Map<string, Task[]>();
  for (const t of missing) if (t.assigneeId) byPerson.set(t.assigneeId, [...(byPerson.get(t.assigneeId) ?? []), t]);
  for (const [id, ts] of byPerson) {
    const m = members.find((u) => u.id === id);
    if (!m) continue;
    await sendEmail({ to: m.email, subject: `Today's work isn't logged yet (${ts.length})`, html: `<div style="font-family:Arial,sans-serif"><p>Hi ${escapeHtml(memberName(m))}, nothing is logged today for:</p><ul>${ts.map((t) => line(t)).join("")}</ul><p>Add one link per item done, or mark the day skipped or blocked with a reason.</p><p style="color:#64748b">${escapeHtml(agency)} Marketing Hub</p></div>` })
      .then(() => sent++).catch((e) => errors.push(e instanceof Error ? e.message : String(e)));
  }
  const leads = members.filter((u) => u.role === "owner" || u.role === "admin").map((u) => u.email);
  const who = (t: Task) => (t.assigneeId ? memberName(members.find((u) => u.id === t.assigneeId)) : "Unassigned");
  if (leads.length) await sendEmail({
    to: leads, subject: `Daily logs: ${missing.length} not logged today${streaks.length ? `, ${streaks.length} missed ${MISSED_ALERT}+ days` : ""}`,
    html: `<div style="font-family:Arial,sans-serif">${missing.length ? `<h3>Not logged today</h3><ul>${missing.map((t) => line(t, ` · ${escapeHtml(who(t))}`)).join("")}</ul>` : ""}${streaks.length ? `<h3>Missed ${MISSED_ALERT} or more days in a row</h3><ul>${streaks.map((r) => line(r.task, ` · ${escapeHtml(who(r.task))} · ${r.streak} days`)).join("")}</ul>` : ""}<p><a href="${app}/tasks/daily">Open the daily log heatmap</a></p></div>`,
  }).then(() => sent++).catch((e) => errors.push(e instanceof Error ? e.message : String(e)));
  return `Daily logs: ${missing.length} not logged today, ${streaks.length} missed ${MISSED_ALERT}+ days in a row, ${sent} emails sent${errors.length ? `. Email errors: ${errors.slice(0, 3).join("; ")}` : ""}`;
}
