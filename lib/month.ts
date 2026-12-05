import "server-only";
import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { db, tasks, reports, clients } from "@/lib/db";
import { siblingsOf } from "@/lib/client-groups";
import { inboxCounts } from "@/lib/inbox";
import { taskToday } from "@/lib/tasks";
import { OPEN_STATUSES, monthRange } from "@/lib/task-rules";
import { lastMonth } from "@/lib/dates";
import { monthCycle, type CycleInput, type ReportState } from "@/lib/month-cycle";
import { monthRepeating } from "@/lib/daily-work";

/** This month's plan → work → approve → report status for each client in `ids`. */
export async function monthStatus(ids: string[]) {
  const today = taskToday();
  const month = monthRange(undefined, today.slice(0, 7));
  const prev = lastMonth().current;
  const reportMonth = monthRange(prev.start.slice(0, 7), prev.start.slice(0, 7)).label.split(" ")[0];
  const monthName = month.label.split(" ")[0];
  const scope = ids.length ? ids : ["00000000-0000-0000-0000-000000000000"];
  const [work, ever, inbox, reps, names, repeating] = await Promise.all([
    db.select({
      clientId: tasks.clientId,
      planned: sql<number>`count(*) filter (where ${tasks.recurrence} = 'none')::int`,
      done: sql<number>`count(*) filter (where ${tasks.status} = 'done' and ${tasks.recurrence} = 'none')::int`,
      overdue: sql<number>`count(*) filter (where ${inArray(tasks.status, OPEN_STATUSES)} and ${tasks.dueDate} < ${today})::int`,
    }).from(tasks).where(and(inArray(tasks.clientId, scope), ne(tasks.status, "cancelled"), sql`${tasks.dueDate} between ${month.start} and ${month.end}`)).groupBy(tasks.clientId),
    db.select({ clientId: tasks.clientId, n: sql<number>`count(*)::int` }).from(tasks).where(inArray(tasks.clientId, scope)).groupBy(tasks.clientId),
    inboxCounts(scope).catch(() => null),
    db.select({ clientId: reports.clientId, status: reports.status }).from(reports)
      .where(and(inArray(reports.clientId, scope), eq(reports.type, "monthly"), eq(reports.periodStart, prev.start))).orderBy(desc(reports.createdAt)),
    // A client with several businesses has one monthly report, stored on one of them: every business shares its state.
    db.select({ id: clients.id, name: clients.name, clientGroup: clients.clientGroup }).from(clients).where(inArray(clients.id, scope)),
    monthRepeating(ids, month).catch(() => new Map<string, { tasks: number; days: number; daysWorked: number }>()),
  ]);
  const byClient = new Map<string, { input: CycleInput; isNew: boolean }>();
  for (const id of ids) {
    const w = work.find((r) => r.clientId === id);
    const me = names.find((c) => c.id === id);
    const mine = new Set(me ? siblingsOf(names, me).map((c) => c.id) : [id]);
    const rep = reps.find((r) => mine.has(r.clientId))?.status;
    const input: CycleInput = {
      month: monthName, reportMonth,
      planned: w?.planned ?? 0, done: w?.done ?? 0, overdue: w?.overdue ?? 0, repeating: repeating.get(id),
      waiting: inbox?.perClient.find((r) => r.clientId === id)?.n ?? 0,
      report: (rep === "sent" || rep === "draft" || rep === "failed" ? rep : null) as ReportState,
    };
    byClient.set(id, { input, isNew: !(ever.find((r) => r.clientId === id)?.n) });
  }
  return { month, monthName, reportMonth, today, byClient, steps: (id: string) => monthCycle(byClient.get(id)!.input) };
}
