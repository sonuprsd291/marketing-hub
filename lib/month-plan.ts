import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db, tasks, taskLogs, type Client } from "@/lib/db";
import { taskToday } from "@/lib/tasks";
import { TASK_PACKS, expandPack, monthRange } from "@/lib/task-rules";
import { servicesOf } from "@/lib/client-services";
import { packsForServices, withoutDuplicates, notBefore } from "@/lib/month-cycle";

/**
 * Plan a client's month: the monthly templates for the services they buy (plus onboarding for a new client).
 * Work already planned that month (same title + service) is skipped; dates already gone move to today.
 * Used by the client overview's Plan button and the Claude connector's plan_month tool.
 */
export async function planClientMonth(client: Client, userId: string, opts: { month?: string; assigneeId?: string | null; onboarding?: boolean } = {}) {
  const today = taskToday();
  const month = monthRange(opts.month || undefined, today.slice(0, 7));
  if (month.end < today) throw new Error("That month is over. Plan this month or a later one.");
  const label = month.label.split(" ")[0];
  const packs = packsForServices(servicesOf(client), !!opts.onboarding);
  const names = new Map(TASK_PACKS.map((p) => [p.key, p.label]));
  const planned = notBefore(packs.flatMap((k) => expandPack(k, month.month).map((r) => ({ ...r, pack: k }))), today);
  const existing = await db.select({ title: tasks.title, service: tasks.service }).from(tasks)
    .where(and(eq(tasks.clientId, client.id), sql`${tasks.dueDate} between ${month.start} and ${month.end}`));
  const rows = withoutDuplicates(planned, existing);
  let made: { id: string }[] = [];
  if (rows.length) await db.transaction(async (tx) => {
    made = await tx.insert(tasks).values(rows.map((r) => ({ title: r.title, service: r.service, type: r.type, priority: r.priority, estimateMinutes: r.estimateMinutes, dueDate: r.dueDate, clientId: client.id, assigneeId: opts.assigneeId ?? null, createdBy: userId }))).returning({ id: tasks.id });
    await tx.insert(taskLogs).values(made.map((m, i) => ({ taskId: m.id, userId, kind: "created", note: `Planned for ${label}: ${names.get(rows[i].pack) ?? "template"}` })));
  });
  return { label, month: month.month, packs: packs.map((k) => names.get(k) ?? k), created: made.map((m, i) => ({ id: m.id, title: rows[i].title, service: rows[i].service, due: rows[i].dueDate })), skipped: planned.length - rows.length };
}
