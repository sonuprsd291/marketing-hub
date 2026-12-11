import { and, eq, sql } from "drizzle-orm";
import { db, tasks, taskLogs, clients } from "@/lib/db";
import { taskToday } from "@/lib/tasks";
import { TASK_PACKS, expandPack, monthRange } from "@/lib/task-rules";
import { servicesOf } from "@/lib/client-services";
import { packsForServices, withoutDuplicates, notBefore } from "@/lib/month-cycle";
import { repeatingForMonth, newRepeating } from "@/lib/daily-work-rules";

export type MonthPlan = { tasks: number; repeating: number; label: string; month: string };

/** Plan a client's month: the monthly templates for the services they buy (plus onboarding for a new client), and the
 * repeating work those services include, running to the month's end. Work they already have is skipped, and dates
 * already gone move to today. Shared by the client overview's "Plan month" button and the AI connector. */
export async function planClientMonth(o: { clientId: string; userId: string; month?: string; assigneeId?: string | null; onboarding?: boolean }): Promise<MonthPlan> {
  const client = await db.query.clients.findFirst({ where: eq(clients.id, o.clientId) });
  if (!client) throw new Error("That client no longer exists.");
  const today = taskToday();
  const month = monthRange(o.month || undefined, today.slice(0, 7));
  if (month.end < today) throw new Error("That month is over. Plan this month or a later one.");
  const label = month.label.split(" ")[0];
  const clientId = client.id, assigneeId = o.assigneeId ?? null, createdBy = o.userId;
  const packs = packsForServices(servicesOf(client), !!o.onboarding);
  const names = new Map(TASK_PACKS.map((p) => [p.key, p.label]));
  const planned = notBefore(packs.flatMap((k) => expandPack(k, month.month).map((r) => ({ ...r, pack: k }))), today);
  const existing = await db.select({ title: tasks.title, service: tasks.service }).from(tasks)
    .where(and(eq(tasks.clientId, clientId), sql`${tasks.dueDate} between ${month.start} and ${month.end}`));
  const rows = withoutDuplicates(planned, existing);
  // Repeating work from the services bought, unless the client already has it running.
  const running = await db.select({ title: tasks.title, service: tasks.service, type: tasks.type }).from(tasks)
    .where(and(eq(tasks.clientId, clientId), sql`${tasks.recurrence} <> 'none'`, sql`${tasks.status} not in ('done','cancelled')`, sql`coalesce(${tasks.endDate}, ${month.start}) >= ${month.start}`));
  const repeating = newRepeating(repeatingForMonth(servicesOf(client), month.month, today), running);
  let n = 0, r = 0;
  if (rows.length || repeating.length) await db.transaction(async (tx) => {
    if (rows.length) {
      const made = await tx.insert(tasks).values(rows.map((x) => ({ title: x.title, service: x.service, type: x.type, priority: x.priority, estimateMinutes: x.estimateMinutes, dueDate: x.dueDate, clientId, assigneeId, createdBy }))).returning({ id: tasks.id });
      await tx.insert(taskLogs).values(made.map((m, i) => ({ taskId: m.id, userId: createdBy, kind: "created", note: `Planned for ${label}: ${names.get(rows[i].pack) ?? "template"}` })));
      n = made.length;
    }
    if (repeating.length) {
      const made = await tx.insert(tasks).values(repeating.map((x) => ({ title: x.title, service: x.service, type: x.type, recurrence: x.recurrence, repeatDays: x.repeatDays, target: x.target, startDate: x.startDate, dueDate: x.dueDate, endDate: x.endDate, clientId, assigneeId, createdBy }))).returning({ id: tasks.id });
      await tx.insert(taskLogs).values(made.map((m, i) => ({ taskId: m.id, userId: createdBy, kind: "created", note: `Planned for ${label}: ${repeating[i].aMonth}` })));
      r = made.length;
    }
  });
  return { tasks: n, repeating: r, label, month: month.month };
}

export const planSummary = (p: MonthPlan) => p.tasks || p.repeating
  ? `${[p.tasks && `${p.tasks} tasks`, p.repeating && `${p.repeating} repeating`].filter(Boolean).join(" and ")} planned for ${p.label}.`
  : `${p.label} is already planned. Nothing new to add.`;
