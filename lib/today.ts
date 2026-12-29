import "server-only";
import { and, count, desc, eq, inArray, isNull, lte, ne, or, sql, type SQL } from "drizzle-orm";
import { db, alerts, socialPosts, tasks, clients } from "@/lib/db";
import { monthRange } from "@/lib/task-rules";
import { inboxCounts } from "@/lib/inbox";
import { taskToday } from "@/lib/tasks";
import { OPEN_STATUSES, taskOrder } from "@/lib/task-rules";
import { shift } from "@/lib/dates";
import { brokenSyncs } from "@/lib/sync-health";
import { todayQueue, type TodayInput } from "@/lib/today-rules";

const NONE = "00000000-0000-0000-0000-000000000000";

/** Everything for the Today page, for one client (ids = [id]) or every client (ids = null). */
export async function todayFor(ids: string[] | null, userId: string, services: TodayInput["services"]) {
  const scopeIds = ids ? (ids.length ? ids : [NONE]) : null;
  const inScope = (col: typeof alerts.clientId | typeof socialPosts.clientId) => (scopeIds ? inArray(col, scopeIds) : undefined);
  const today = taskToday();
  const open = inArray(tasks.status, OPEN_STATUSES);
  // All clients: internal tasks count too. One client: only that client's tasks.
  const taskScope: SQL | undefined = scopeIds ? inArray(tasks.clientId, scopeIds) : undefined;
  const month = monthRange(undefined, today.slice(0, 7));
  const [inbox, alertRows, failed, overdue, [u], mine, unplanned, names, syncs] = await Promise.all([
    inboxCounts(ids).catch(() => null),
    db.select({
      clientId: alerts.clientId, n: sql<number>`count(*)::int`,
      critical: sql<number>`count(*) filter (where ${alerts.severity} = 'critical')::int`,
      latest: sql<string | null>`(array_agg(${alerts.message} order by (${alerts.severity} = 'critical') desc, ${alerts.createdAt} desc))[1]`,
    }).from(alerts).where(and(eq(alerts.resolved, false), ne(alerts.severity, "info"), inScope(alerts.clientId))).groupBy(alerts.clientId),
    db.select({ clientId: socialPosts.clientId, n: count() }).from(socialPosts).where(and(eq(socialPosts.status, "failed"), inScope(socialPosts.clientId))).groupBy(socialPosts.clientId),
    db.select({
      clientId: tasks.clientId, n: sql<number>`count(*)::int`,
      mine: sql<number>`count(*) filter (where ${tasks.assigneeId} = ${userId})::int`,
    }).from(tasks).where(and(open, taskScope, sql`${tasks.dueDate} < ${today}`)).groupBy(tasks.clientId),
    db.select({ n: sql<number>`count(*)::int` }).from(tasks).where(and(open, taskScope, isNull(tasks.assigneeId))),
    db.select({ t: tasks, clientName: clients.name }).from(tasks).leftJoin(clients, eq(tasks.clientId, clients.id))
      .where(and(open, taskScope, eq(tasks.assigneeId, userId), or(lte(tasks.dueDate, shift(today, 3)), isNull(tasks.dueDate))))
      .limit(60),
    // Active clients with nothing planned this month: the cycle starts here.
    db.select({ id: clients.id }).from(clients).where(and(
      or(eq(clients.active, true), isNull(clients.active)), scopeIds ? inArray(clients.id, scopeIds) : undefined,
      // Repeating work running this month counts as planned (its due date moves on, so it may sit outside the month).
      sql`not exists (select 1 from ${tasks} where ${tasks.clientId} = ${clients.id} and ${tasks.status} <> 'cancelled' and (${tasks.dueDate} between ${month.start} and ${month.end} or (${tasks.recurrence} <> 'none' and ${tasks.status} <> 'done' and coalesce(${tasks.endDate}, ${month.start}) >= ${month.start})))`,
    )),
    db.select({ id: clients.id, name: clients.name }).from(clients).where(scopeIds ? inArray(clients.id, scopeIds) : undefined).orderBy(desc(clients.createdAt)),
    brokenSyncs(ids).catch(() => []),
  ]);
  const b = inbox?.byTab;
  const ideas = (inbox?.ideasPerClient ?? []).reduce((n, r) => n + r.n, 0);
  const items = todayQueue({
    names: Object.fromEntries(names.map((c) => [c.id, c.name])),
    clientId: ids?.length === 1 ? ids[0] : null, services, month: month.label.split(" ")[0],
    syncs, alerts: alertRows, failedPosts: failed.map((f) => ({ clientId: f.clientId, n: Number(f.n) })),
    overdue: overdue.map((o) => ({ clientId: o.clientId, n: o.n, mine: o.mine })), unplanned: unplanned.map((c) => c.id),
    approvals: b ? { "ad-changes": b["paid-changes"], website: b.website, social: b.social, reviews: b.reviews, profile: b.profile, reports: b.reports } : {},
    unassigned: u?.n ?? 0, ideas,
  });
  // Dated work first (overdue, then soonest), undated after.
  const myTasks = mine.sort((x, y) => taskOrder(x.t, y.t)).slice(0, 6);
  const openAlerts = alertRows.reduce((n, r) => n + r.n, 0);
  return { items, myTasks, myTotal: mine.length, today, openAlerts };
}
