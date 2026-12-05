import "server-only";
import { and, asc, between, desc, eq, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { db, tasks, taskLogs, users, clients, type Task, type TaskLog } from "./db";
import { localDay } from "./editorial-policy";
import { OPEN_STATUSES, serviceLabel, summarizeWork, statusLabel, nextDue, isRepeating, recurrenceLabel, type TaskStatus, type WorkTask, taskLinks, type TaskLink, statusError, workDateFor, type LogOutcome } from "./task-rules";
import type { Range } from "./dates";

/** Today in IST (the agency's working day). */
export const taskToday = () => localDay(new Date(), "Asia/Kolkata");

/** The day a finished task's work was done (IST): its work date, or the day it was closed for rows without one. Month counts and reports use this. */
export const workDay = sql<string>`coalesce(${tasks.workDate}, (${tasks.completedAt} at time zone 'Asia/Kolkata')::date)`;
/** Finished tasks whose work was done in the range. */
export const doneIn = (range: Range) => and(eq(tasks.status, "done"), sql`${workDay} between ${range.start} and ${range.end}`);
/** Work entries that recorded actual work (not skipped or blocked days). */
const workedLog = and(eq(taskLogs.kind, "work"), sql`coalesce(${taskLogs.outcome}, 'done') in ('done','partial')`);

export async function teamMembers() {
  return db.select({ id: users.id, name: users.name, email: users.email, active: users.active }).from(users).orderBy(asc(users.name), asc(users.email));
}
export const memberName = (m: { name: string | null; email: string } | undefined) => (m ? m.name || m.email.split("@")[0] : "Unassigned");

/** Open overdue tasks per client, for the sidebar badge. */
export async function overdueCounts() {
  return db.select({ clientId: sql<string>`coalesce(${tasks.clientId}::text,'')`, n: sql<number>`count(*)::int` }).from(tasks)
    .where(and(inArray(tasks.status, OPEN_STATUSES), lt(tasks.dueDate, taskToday()))).groupBy(tasks.clientId);
}

/** Minutes on a log entry count whether it was a plain time entry or a work entry with time on it. */
const timed = inArray(taskLogs.kind, ["time", "work"]);

export type RecurringWork = { task: Task; entries: number; links: number; minutes: number; lastDay: string | null; items: number; target: number; missed: number };

/** Everything the monthly work report needs: tasks done in the month, open now, time logged in the month, and repeating work done in it. */
export async function monthWork(range: Range, clientId: string | null) {
  const scope = clientId ? eq(tasks.clientId, clientId) : undefined;
  const [done, open, logs, repeating] = await Promise.all([
    db.select().from(tasks).where(and(doneIn(range), scope)),
    db.select().from(tasks).where(and(inArray(tasks.status, OPEN_STATUSES), scope)),
    db.select({ taskId: taskLogs.taskId, userId: taskLogs.userId, minutes: taskLogs.minutes, task: tasks }).from(taskLogs).innerJoin(tasks, eq(taskLogs.taskId, tasks.id))
      .where(and(timed, sql`${taskLogs.minutes} > 0`, between(taskLogs.day, range.start, range.end), scope)),
    db.select({ task: tasks, entries: sql<number>`count(distinct ${taskLogs.day}) filter (where coalesce(${taskLogs.outcome}, 'done') in ('done','partial'))::int`, links: sql<number>`coalesce(sum(jsonb_array_length(${taskLogs.links})),0)::int`, minutes: sql<number>`coalesce(sum(${taskLogs.minutes}),0)::int`, lastDay: sql<string | null>`max(${taskLogs.day})::text`,
      items: sql<number>`coalesce(sum(coalesce(${taskLogs.doneCount}, jsonb_array_length(${taskLogs.links}))),0)::int`, target: sql<number>`coalesce(sum(${taskLogs.target}),0)::int`, missed: sql<number>`count(*) filter (where ${taskLogs.outcome} in ('skipped','blocked'))::int` })
      .from(taskLogs).innerJoin(tasks, eq(taskLogs.taskId, tasks.id))
      .where(and(eq(taskLogs.kind, "work"), ne(tasks.recurrence, "none"), between(taskLogs.day, range.start, range.end), scope)).groupBy(tasks.id),
  ]);
  const byId = new Map<string, Task>([...done, ...open, ...logs.map((l) => l.task)].map((t) => [t.id, t]));
  const summary = summarizeWork(done as WorkTask[], open as WorkTask[], logs, byId as Map<string, WorkTask>, taskToday());
  const minutesByTask = new Map<string, number>();
  for (const l of logs) minutesByTask.set(l.taskId, (minutesByTask.get(l.taskId) ?? 0) + l.minutes);
  const recurring: RecurringWork[] = repeating.sort((a, b) => b.entries - a.entries || a.task.title.localeCompare(b.task.title));
  return { done, open, summary, minutesByTask, recurring };
}

export type WorkDone = {
  done: number;
  byService: { label: string; n: number }[];
  items: { title: string; service: string; day: string; links: TaskLink[] }[];
  /** Repeating work (e.g. daily link building): days worked in the period and the links logged. */
  ongoing: { title: string; service: string; repeats: string; days: number; links: TaskLink[]; items: number; target: number }[];
  inProgress: number;
};

/** "Work completed" for a client report: finished, client-visible tasks in the period, plus repeating work logged in it. */
export async function workDoneFor(clientId: string, period: Range): Promise<WorkDone | undefined> {
  const visible = and(eq(tasks.clientId, clientId), eq(tasks.clientVisible, true));
  const [done, [{ n }], entries] = await Promise.all([
    db.select().from(tasks).where(and(visible, doneIn(period))).orderBy(asc(workDay)),
    db.select({ n: sql<number>`count(*)::int` }).from(tasks).where(and(visible, eq(tasks.recurrence, "none"), inArray(tasks.status, ["in_progress", "review", "client_review"]))),
    db.select({ task: tasks, day: taskLogs.day, links: taskLogs.links, doneCount: taskLogs.doneCount, target: taskLogs.target }).from(taskLogs).innerJoin(tasks, eq(taskLogs.taskId, tasks.id))
      .where(and(visible, workedLog, between(taskLogs.day, period.start, period.end))).orderBy(asc(taskLogs.day)),
  ]);
  const doneIds = new Set(done.map((t) => t.id));
  // Links logged in work entries on finished tasks count as that task's deliverables too.
  const entryLinks = new Map<string, TaskLink[]>();
  for (const e of entries) if (doneIds.has(e.task.id)) entryLinks.set(e.task.id, [...(entryLinks.get(e.task.id) ?? []), ...e.links]);
  const byTask = new Map<string, { task: Task; days: Set<string>; links: TaskLink[]; items: number; target: number }>();
  for (const e of entries) {
    if (!isRepeating(e.task)) continue;
    const r = byTask.get(e.task.id) ?? { task: e.task, days: new Set<string>(), links: [], items: 0, target: 0 };
    r.items += e.doneCount ?? e.links.length; r.target += e.target ?? 0;
    r.days.add(e.day); r.links.push(...e.links.map((l) => ({ url: l.url, label: l.label ?? `${e.day.slice(8)}/${e.day.slice(5, 7)}` })));
    byTask.set(e.task.id, r);
  }
  const ongoing = [...byTask.values()].sort((a, b) => b.days.size - a.days.size).map((r) => ({ title: r.task.title, service: serviceLabel(r.task.service), repeats: recurrenceLabel(r.task) ?? "", days: r.days.size, links: r.links.slice(0, 60), items: r.items, target: r.target }));
  if (!done.length && !n && !ongoing.length) return undefined;
  const counts = new Map<string, number>();
  for (const t of done) counts.set(serviceLabel(t.service), (counts.get(serviceLabel(t.service)) ?? 0) + 1);
  const dedupe = (links: TaskLink[]) => links.filter((l, i) => links.findIndex((x) => x.url === l.url) === i);
  return {
    done: done.length,
    byService: [...counts].map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n),
    items: done.slice(0, 40).map((t) => ({ title: t.title, service: serviceLabel(t.service), day: t.workDate ?? localDay(t.completedAt!, "Asia/Kolkata"), links: dedupe([...taskLinks(t), ...(entryLinks.get(t.id) ?? [])]).slice(0, 20) })),
    ongoing,
    inProgress: n,
  };
}

/** Clients the task forms can pick from (active ones, plus none = internal). */
/** Custom "Type of work" values already used on tasks, by service, so they show up as choices next time. */
export async function savedTaskTypes(): Promise<Record<string, string[]>> {
  const rows = await db.selectDistinct({ service: tasks.service, type: sql<string>`trim(${tasks.type})` }).from(tasks).where(sql`nullif(trim(${tasks.type}), '') is not null`).limit(2000);
  const out: Record<string, string[]> = {};
  for (const r of rows) (out[r.service] ??= []).push(r.type);
  return out;
}

export async function taskClients() {
  return db.select({ id: clients.id, name: clients.name, clientGroup: clients.clientGroup }).from(clients).where(or(eq(clients.active, true), isNull(clients.active))).orderBy(asc(clients.name));
}

/** Does the task have a link to finished work, on the task itself or in any work entry? */
export async function hasDeliverable(t: Task) {
  if (taskLinks(t).length) return true;
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(taskLogs).where(and(eq(taskLogs.taskId, t.id), eq(taskLogs.kind, "work"), sql`jsonb_array_length(${taskLogs.links}) > 0`));
  return r.n > 0;
}

/**
 * Move a task to a new status, logged. Repeating work can't be marked done (it finishes after its end date).
 * Closing a task stores its work date: `workDate` if given, else the due date when closed late, else today. Shared by the Hub and the Claude connector.
 */
export async function changeTaskStatus(t: Task, status: TaskStatus, userId: string | null, by = "", workDate?: string): Promise<string> {
  if (status === t.status) return "No change.";
  const err = statusError(t, status); if (err) throw new Error(err);
  const wd = status === "done" ? workDate ?? workDateFor(t.dueDate, taskToday()) : null;
  await db.transaction(async (tx) => {
    await tx.update(tasks).set({ status, updatedAt: new Date(), completedAt: status === "done" ? new Date() : null, workDate: wd }).where(eq(tasks.id, t.id));
    await tx.insert(taskLogs).values({ taskId: t.id, userId, kind: "status", note: `${statusLabel(t.status)} → ${statusLabel(status)}${by}` });
  });
  return status === "done" ? `Marked done${wd && wd !== taskToday() ? ` (work date ${wd})` : ""}.` : `Moved to ${statusLabel(status)}.`;
}

export type WorkEntry = { day: string; note: string | null; links: TaskLink[]; minutes: number; outcome?: LogOutcome | null; target?: number | null; doneCount?: number | null; reason?: string | null };

/**
 * Log a day's work on a task: what was done, links to it and time spent (and, on repeating work, the outcome,
 * target and count). A repeating task's due date moves on to its next day, and once that is past its end date the
 * task finishes. A task that was "To do" starts. Shared by the Hub and the Claude connector.
 */
export async function logWork(t: Task, e: WorkEntry, userId: string | null, by = ""): Promise<string> {
  const due = isRepeating(t) ? nextDue(t, e.day) : null;
  const finished = !!(due && t.endDate && due > t.endDate && isRepeating(t));
  const start = t.status === "todo" && !finished;
  await db.transaction(async (tx) => {
    await tx.insert(taskLogs).values({ taskId: t.id, userId, kind: "work", day: e.day, minutes: e.minutes, note: e.note, links: e.links, outcome: e.outcome ?? null, target: e.target ?? null, doneCount: e.doneCount ?? null, reason: e.reason ?? null });
    const set: Partial<typeof tasks.$inferInsert> = { updatedAt: new Date() };
    if (due && !finished) set.dueDate = due;
    if (start) set.status = "in_progress";
    if (finished) Object.assign(set, { status: "done", completedAt: new Date(), workDate: t.endDate });
    await tx.update(tasks).set(set).where(eq(tasks.id, t.id));
    if (start) await tx.insert(taskLogs).values({ taskId: t.id, userId, kind: "status", note: `To do → In progress${by}` });
    if (finished) await tx.insert(taskLogs).values({ taskId: t.id, userId, kind: "status", note: `${statusLabel(t.status)} → Done (end date reached)${by}` });
  });
  const what = e.outcome === "skipped" || e.outcome === "blocked" ? `Marked ${e.outcome}.` : e.outcome === "partial" ? `Logged ${e.doneCount} of ${e.target}.` : "Logged.";
  return finished ? `${what} That was the last day; this repeating work is finished.` : due ? `${what} Next due ${due === taskToday() ? "today" : due}.` : what;
}

/** Repeating work past its end date finishes on its own (daily job). Returns how many tasks were closed. */
export async function closeEndedRepeats(): Promise<number> {
  const today = taskToday();
  return db.transaction(async (tx) => {
    const ended = await tx.update(tasks).set({ status: "done", completedAt: new Date(), workDate: sql`${tasks.endDate}`, updatedAt: new Date() })
      .where(and(ne(tasks.recurrence, "none"), inArray(tasks.status, OPEN_STATUSES), lt(tasks.endDate, today))).returning({ id: tasks.id });
    if (ended.length) await tx.insert(taskLogs).values(ended.map((t) => ({ taskId: t.id, kind: "status", note: "Finished: end date reached" })));
    return ended.length;
  });
}

/** Work entries on a task, newest first. */
export const workEntries = (taskId: string, limit = 300): Promise<TaskLog[]> => db.select().from(taskLogs).where(eq(taskLogs.taskId, taskId)).orderBy(desc(taskLogs.day), desc(taskLogs.createdAt)).limit(limit);

export type WorkSnapshot = { loggedToday: boolean; hasLink: boolean; daysThisMonth: number };
/** For the board: per task, whether today's work is logged, whether any link to finished work exists, and days worked this month. */
export async function workSnapshot(ids: string[], today: string): Promise<Map<string, WorkSnapshot>> {
  const out = new Map<string, WorkSnapshot>();
  if (!ids.length) return out;
  const monthStart = `${today.slice(0, 7)}-01`;
  const rows = await db.select({
    taskId: taskLogs.taskId,
    loggedToday: sql<boolean>`bool_or(${taskLogs.day} = ${today})`,
    hasLink: sql<boolean>`bool_or(jsonb_array_length(${taskLogs.links}) > 0)`,
    daysThisMonth: sql<number>`count(distinct ${taskLogs.day}) filter (where ${taskLogs.day} >= ${monthStart} and coalesce(${taskLogs.outcome}, 'done') in ('done','partial'))::int`,
  }).from(taskLogs).where(and(inArray(taskLogs.taskId, ids), eq(taskLogs.kind, "work"))).groupBy(taskLogs.taskId);
  for (const r of rows) out.set(r.taskId, { loggedToday: !!r.loggedToday, hasLink: !!r.hasLink, daysThisMonth: r.daysThisMonth });
  return out;
}
