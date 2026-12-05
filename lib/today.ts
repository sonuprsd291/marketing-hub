import "server-only";
import { and, count, eq, inArray, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import { db, alerts, socialPosts, tasks, clients } from "@/lib/db";
import { monthRange } from "@/lib/task-rules";
import { inboxCounts } from "@/lib/inbox";
import { taskToday } from "@/lib/tasks";
import { OPEN_STATUSES, taskOrder } from "@/lib/task-rules";
import { shift } from "@/lib/dates";
import { todayQueue, type TodayInput } from "@/lib/today-rules";
import { missedWork } from "@/lib/daily-work";

const NONE = "00000000-0000-0000-0000-000000000000";

/** Everything for the Today page, for one client (ids = [id]) or every client (ids = null). */
export async function todayFor(ids: string[] | null, userId: string, q: string, services: TodayInput["services"]) {
  const scopeIds = ids ? (ids.length ? ids : [NONE]) : null;
  const inScope = (col: typeof alerts.clientId | typeof socialPosts.clientId) => (scopeIds ? inArray(col, scopeIds) : undefined);
  const today = taskToday();
  const open = inArray(tasks.status, OPEN_STATUSES);
  // All clients: internal tasks count too. One client: only that client's tasks.
  const taskScope: SQL | undefined = scopeIds ? inArray(tasks.clientId, scopeIds) : undefined;
  const month = monthRange(undefined, today.slice(0, 7));
  const [inbox, [a], [f], [t], mine, [u], missed] = await Promise.all([
    inboxCounts(ids).catch(() => null),
    db.select({ n: count() }).from(alerts).where(and(eq(alerts.resolved, false), inScope(alerts.clientId))),
    db.select({ n: count() }).from(socialPosts).where(and(eq(socialPosts.status, "failed"), inScope(socialPosts.clientId))),
    db.select({
      myOverdue: sql<number>`count(*) filter (where ${tasks.assigneeId} = ${userId} and ${tasks.dueDate} < ${today})::int`,
      teamOverdue: sql<number>`count(*) filter (where ${tasks.dueDate} < ${today})::int`,
      unassigned: sql<number>`count(*) filter (where ${tasks.assigneeId} is null)::int`,
    }).from(tasks).where(and(open, taskScope)),
    db.select({ t: tasks, clientName: clients.name }).from(tasks).leftJoin(clients, eq(tasks.clientId, clients.id))
      .where(and(open, taskScope, eq(tasks.assigneeId, userId), or(lte(tasks.dueDate, shift(today, 3)), isNull(tasks.dueDate))))
      .limit(60),
    // Active clients with nothing planned this month: the cycle starts here.
    db.select({ n: sql<number>`count(*)::int` }).from(clients).where(and(
      or(eq(clients.active, true), isNull(clients.active)), scopeIds ? inArray(clients.id, scopeIds) : undefined,
      // Repeating work running this month counts as planned (its due date moves on, so it may sit outside the month).
      sql`not exists (select 1 from ${tasks} where ${tasks.clientId} = ${clients.id} and ${tasks.status} <> 'cancelled' and (${tasks.dueDate} between ${month.start} and ${month.end} or (${tasks.recurrence} <> 'none' and ${tasks.status} <> 'done' and coalesce(${tasks.endDate}, ${month.start}) >= ${month.start})))`,
    )),
    missedWork(scopeIds).catch(() => []),
  ]);
  const c = inbox?.counts;
  const items = todayQueue({
    q, services, unplanned: u?.n ?? 0, month: month.label.split(" ")[0], clientId: ids?.length === 1 ? ids[0] : null,
    alerts: Number(a?.n ?? 0), failedPosts: Number(f?.n ?? 0),
    myMissed: missed.filter((r) => r.task.assigneeId === userId).length, teamMissed: missed.length,
    myOverdue: t?.myOverdue ?? 0, teamOverdue: t?.teamOverdue ?? 0, unassigned: t?.unassigned ?? 0,
    website: c?.website ?? 0, adChanges: c?.["paid-changes"] ?? 0, reports: c?.reports ?? 0, social: inbox?.socialPosts ?? 0, socialIdeas: inbox?.socialIdeas ?? 0,
    seoIdeas: c?.["seo-ideas"] ?? 0, paidIdeas: c?.["paid-ideas"] ?? 0,
  });
  // Dated work first (overdue, then soonest), undated after.
  const myTasks = mine.sort((x, y) => taskOrder(x.t, y.t)).slice(0, 6);
  const myTotal = mine.length;
  return { items, myTasks, myTotal, today };
}
