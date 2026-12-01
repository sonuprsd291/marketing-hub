import "server-only";
import { and, asc, between, eq, gte, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db, tasks, taskLogs, users, clients, type Task } from "./db";
import { localDay } from "./editorial-policy";
import { OPEN_STATUSES, serviceLabel, summarizeWork, statusLabel, nextDue, type TaskStatus, type WorkTask } from "./task-rules";
import type { Range } from "./dates";

/** Today in IST (the agency's working day). */
export const taskToday = () => localDay(new Date(), "Asia/Kolkata");

const ist = (d: string, end = false) => new Date(`${d}T${end ? "23:59:59.999" : "00:00:00"}+05:30`);

export async function teamMembers() {
  return db.select({ id: users.id, name: users.name, email: users.email, active: users.active }).from(users).orderBy(asc(users.name), asc(users.email));
}
export const memberName = (m: { name: string | null; email: string } | undefined) => (m ? m.name || m.email.split("@")[0] : "Unassigned");

/** Open overdue tasks per client, for the sidebar badge. */
export async function overdueCounts() {
  return db.select({ clientId: sql<string>`coalesce(${tasks.clientId}::text,'')`, n: sql<number>`count(*)::int` }).from(tasks)
    .where(and(inArray(tasks.status, OPEN_STATUSES), lt(tasks.dueDate, taskToday()))).groupBy(tasks.clientId);
}

/** Everything the monthly work report needs: tasks done in the month, open now, and time logged in the month. */
export async function monthWork(range: Range, clientId: string | null) {
  const scope = clientId ? eq(tasks.clientId, clientId) : undefined;
  const [done, open, logs] = await Promise.all([
    db.select().from(tasks).where(and(eq(tasks.status, "done"), gte(tasks.completedAt, ist(range.start)), lt(tasks.completedAt, ist(range.end, true)), scope)),
    db.select().from(tasks).where(and(inArray(tasks.status, OPEN_STATUSES), scope)),
    db.select({ taskId: taskLogs.taskId, userId: taskLogs.userId, minutes: taskLogs.minutes, task: tasks }).from(taskLogs).innerJoin(tasks, eq(taskLogs.taskId, tasks.id))
      .where(and(eq(taskLogs.kind, "time"), between(taskLogs.day, range.start, range.end), scope)),
  ]);
  const byId = new Map<string, Task>([...done, ...open, ...logs.map((l) => l.task)].map((t) => [t.id, t]));
  const summary = summarizeWork(done as WorkTask[], open as WorkTask[], logs, byId as Map<string, WorkTask>, taskToday());
  const minutesByTask = new Map<string, number>();
  for (const l of logs) minutesByTask.set(l.taskId, (minutesByTask.get(l.taskId) ?? 0) + l.minutes);
  return { done, open, summary, minutesByTask };
}

export type WorkDone = { done: number; byService: { label: string; n: number }[]; items: { title: string; service: string; day: string; link: string | null }[]; inProgress: number };

/** "Work completed" for a client report: finished, client-visible tasks in the period. */
export async function workDoneFor(clientId: string, period: Range): Promise<WorkDone | undefined> {
  const visible = and(eq(tasks.clientId, clientId), eq(tasks.clientVisible, true));
  const [done, [{ n }]] = await Promise.all([
    db.select().from(tasks).where(and(visible, eq(tasks.status, "done"), gte(tasks.completedAt, ist(period.start)), lt(tasks.completedAt, ist(period.end, true)))).orderBy(asc(tasks.completedAt)),
    db.select({ n: sql<number>`count(*)::int` }).from(tasks).where(and(visible, inArray(tasks.status, ["in_progress", "review", "client_review"]))),
  ]);
  if (!done.length && !n) return undefined;
  const counts = new Map<string, number>();
  for (const t of done) counts.set(serviceLabel(t.service), (counts.get(serviceLabel(t.service)) ?? 0) + 1);
  return {
    done: done.length,
    byService: [...counts].map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n),
    items: done.slice(0, 40).map((t) => ({ title: t.title, service: serviceLabel(t.service), day: localDay(t.completedAt!, "Asia/Kolkata"), link: /^https?:\/\//.test(t.deliverableUrl ?? "") ? t.deliverableUrl : null })),
    inProgress: n,
  };
}

/** Clients the task forms can pick from (active ones, plus none = internal). */
export async function taskClients() {
  return db.select({ id: clients.id, name: clients.name }).from(clients).where(or(eq(clients.active, true), isNull(clients.active))).orderBy(asc(clients.name));
}

/** Move a task to a new status, logged. Finishing a repeating task creates its next copy. Shared by the Hub and the Claude connector. */
export async function changeTaskStatus(t: Task, status: TaskStatus, userId: string | null, by = ""): Promise<string> {
  if (status === t.status) return "No change.";
  let note = status === "done" ? "Marked done." : `Moved to ${statusLabel(status)}.`;
  await db.transaction(async (tx) => {
    await tx.update(tasks).set({ status, updatedAt: new Date(), completedAt: status === "done" ? new Date() : null }).where(eq(tasks.id, t.id));
    await tx.insert(taskLogs).values({ taskId: t.id, userId, kind: "status", note: `${statusLabel(t.status)} → ${statusLabel(status)}${by}` });
    const due = status === "done" && t.status !== "done" ? nextDue(t.dueDate, t.recurrence, taskToday()) : null;
    if (due) {
      const copy = { clientId: t.clientId, title: t.title, description: t.description, service: t.service, type: t.type, priority: t.priority, assigneeId: t.assigneeId, estimateMinutes: t.estimateMinutes, recurrence: t.recurrence, clientVisible: t.clientVisible };
      const [n] = await tx.insert(tasks).values({ ...copy, status: "todo", dueDate: due, createdBy: userId }).returning({ id: tasks.id });
      await tx.insert(taskLogs).values({ taskId: n.id, userId, kind: "created", note: "Repeats: created when the previous one was done" });
      note = `Done. The next one is due ${due}.`;
    }
  });
  return note;
}
