import "server-only";
import { and, asc, between, desc, eq, inArray, or, type SQL } from "drizzle-orm";
import { db, workLogs, clients, tasks } from "./db";
import { OPEN_STATUSES } from "./task-rules";

/** Work log entries in a date range, newest first, with the client name and task title. */
export async function workLogEntries(start: string, end: string, filter: { userId?: string; clientId?: string } = {}) {
  const where: (SQL | undefined)[] = [between(workLogs.day, start, end), filter.userId ? eq(workLogs.userId, filter.userId) : undefined, filter.clientId ? eq(workLogs.clientId, filter.clientId) : undefined];
  return db.select({ e: workLogs, clientName: clients.name, taskTitle: tasks.title }).from(workLogs)
    .leftJoin(clients, eq(workLogs.clientId, clients.id)).leftJoin(tasks, eq(workLogs.taskId, tasks.id))
    .where(and(...where)).orderBy(desc(workLogs.day), asc(workLogs.createdAt)).limit(5000);
}

/** The person's open tasks, so an entry can be tied to one (optional), plus `extra` (a task picked from its page) whoever it belongs to. */
export async function openTasksFor(userId: string, extra?: string | null) {
  const mine = and(eq(tasks.assigneeId, userId), inArray(tasks.status, OPEN_STATUSES));
  return db.select({ id: tasks.id, title: tasks.title, clientId: tasks.clientId, service: tasks.service, clientName: clients.name }).from(tasks).leftJoin(clients, eq(tasks.clientId, clients.id))
    .where(extra ? or(mine, eq(tasks.id, extra)) : mine).orderBy(asc(clients.name), asc(tasks.title)).limit(200);
}

/** Work log entries tied to one task, newest first. */
export async function workLogForTask(taskId: string, limit = 100) {
  return db.select().from(workLogs).where(eq(workLogs.taskId, taskId)).orderBy(desc(workLogs.day), desc(workLogs.createdAt)).limit(limit);
}
