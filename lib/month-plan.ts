import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db, tasks, taskLogs, clients } from "./db";
import { taskToday } from "./tasks";
import { TASK_PACKS, expandPack, monthRange } from "./task-rules";
import { servicesOf } from "./client-services";
import { packsForServices, withoutDuplicates, notBefore } from "./month-cycle";
import { repeatingForMonth, newRepeating } from "./daily-work-rules";

/** Something the person can put right (shown to them as it is). */
export class MonthPlanError extends Error {}
export type MonthPlan = { month: string; label: string; tasks: { title: string; due: string | null }[]; repeating: { title: string; due: string | null }[] };

/** Plans a client's month: the monthly templates for the services they buy (plus onboarding for a new client), and the
 * repeating work those services include (e.g. SEO backlinks twice a week, with a daily target), running to the month's end.
 * Work they already have is skipped, and dates already gone move to today. Used by the Plan month button and the Claude connector. */
export async function planClientMonth(o: { clientId: string; userId: string; month?: string; assigneeId: string | null; onboarding: boolean }): Promise<MonthPlan> {
  const { clientId, assigneeId, userId } = o;
  const client = await db.query.clients.findFirst({ where: eq(clients.id, clientId) });
  if (!client) throw new MonthPlanError("That client no longer exists.");
  const today = taskToday();
  const month = monthRange(o.month, today.slice(0, 7));
  if (month.end < today) throw new MonthPlanError("That month is over. Plan this month or a later one.");
  const label = month.label.split(" ")[0];
  const packs = packsForServices(servicesOf(client), o.onboarding);
  const names = new Map(TASK_PACKS.map((p) => [p.key, p.label]));
  const planned = notBefore(packs.flatMap((k) => expandPack(k, month.month).map((r) => ({ ...r, pack: k }))), today);
  const existing = await db.select({ title: tasks.title, service: tasks.service }).from(tasks)
    .where(and(eq(tasks.clientId, clientId), sql`${tasks.dueDate} between ${month.start} and ${month.end}`));
  const rows = withoutDuplicates(planned, existing);
  // Repeating work from the services bought, unless the client already has it running.
  const running = await db.select({ title: tasks.title, service: tasks.service, type: tasks.type }).from(tasks)
    .where(and(eq(tasks.clientId, clientId), sql`${tasks.recurrence} <> 'none'`, sql`${tasks.status} not in ('done','cancelled')`, sql`coalesce(${tasks.endDate}, ${month.start}) >= ${month.start}`));
  const repeating = newRepeating(repeatingForMonth(servicesOf(client), month.month, today), running);
  if (rows.length || repeating.length) await db.transaction(async (tx) => {
    if (rows.length) {
      const made = await tx.insert(tasks).values(rows.map((r) => ({ title: r.title, service: r.service, type: r.type, priority: r.priority, estimateMinutes: r.estimateMinutes, dueDate: r.dueDate, clientId, assigneeId, createdBy: userId }))).returning({ id: tasks.id });
      await tx.insert(taskLogs).values(made.map((m, i) => ({ taskId: m.id, userId, kind: "created", note: `Planned for ${label}: ${names.get(rows[i].pack) ?? "template"}` })));
    }
    if (repeating.length) {
      const made = await tx.insert(tasks).values(repeating.map((x) => ({ title: x.title, service: x.service, type: x.type, recurrence: x.recurrence, repeatDays: x.repeatDays, target: x.target, startDate: x.startDate, dueDate: x.dueDate, endDate: x.endDate, clientId, assigneeId, createdBy: userId }))).returning({ id: tasks.id });
      await tx.insert(taskLogs).values(made.map((m, i) => ({ taskId: m.id, userId, kind: "created", note: `Planned for ${label}: ${repeating[i].aMonth}` })));
    }
  });
  const short = (x: { title: string; dueDate: string | null }) => ({ title: x.title, due: x.dueDate });
  return { month: month.month, label, tasks: rows.map(short), repeating: repeating.map(short) };
}

export function planSummary(p: MonthPlan): string {
  const n = p.tasks.length, r = p.repeating.length;
  return n || r ? `${[n && `${n} tasks`, r && `${r} repeating`].filter(Boolean).join(" and ")} planned for ${p.label}.` : `${p.label} is already planned. Nothing new to add.`;
}
