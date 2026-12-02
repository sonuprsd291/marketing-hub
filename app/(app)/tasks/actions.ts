"use server";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, tasks, taskLogs, clients } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { taskToday, changeTaskStatus } from "@/lib/tasks";
import { SERVICE_KEYS, STATUS_KEYS, PRIORITY_KEYS, RECURRENCE_KEYS, TASK_PACKS, expandPack, parseMinutes, deliverableError, parseLinks, monthRange } from "@/lib/task-rules";
import { servicesOf } from "@/lib/client-services";
import { packsForServices, withoutDuplicates, notBefore } from "@/lib/month-cycle";

const field = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const optional = (v: string) => (v ? v : null);
const message = (e: unknown) => (e instanceof z.ZodError ? "Please check the form: " + e.issues.map((i) => i.path.join(".") || i.message).join(", ") : e instanceof Error ? e.message : "Something went wrong.");
function back(fd: FormData, fallback = "/tasks") { const b = field(fd, "back"); return b.startsWith("/") && !b.startsWith("//") ? b : fallback; }
function done(to: string, msg: { ok?: string; error?: string }): never {
  const u = new URL(to, "http://x");
  u.searchParams.delete("ok"); u.searchParams.delete("error");
  if (msg.ok) u.searchParams.set("ok", msg.ok);
  if (msg.error) u.searchParams.set("error", msg.error.slice(0, 300));
  revalidatePath("/", "layout");
  redirect(`${u.pathname}${u.search}${u.hash}`);
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const fields = z.object({
  title: z.string().min(1, "title").max(200),
  description: z.string().max(5000).nullable(),
  clientId: z.uuid().nullable(),
  service: z.enum(SERVICE_KEYS),
  type: z.string().max(80).nullable(),
  priority: z.enum(PRIORITY_KEYS),
  assigneeId: z.uuid().nullable(),
  dueDate: day.nullable(),
  estimateMinutes: z.number().int().positive().max(100000).nullable(),
  recurrence: z.enum(RECURRENCE_KEYS),
  clientVisible: z.boolean(),
});
function readFields(fd: FormData) {
  const est = field(fd, "estimate");
  const minutes = est ? parseMinutes(est) ?? (() => { throw new Error("Estimate: use a time like 1h 30m or 90m."); })() : null;
  const links = parseLinks(fd.getAll("linkUrl").map(String), fd.getAll("linkLabel").map(String));
  return { ...fields.parse({
    title: field(fd, "title"), description: optional(field(fd, "description")), clientId: optional(field(fd, "clientId")),
    service: field(fd, "service") || "other", type: optional(field(fd, "type")), priority: field(fd, "priority") || "normal",
    assigneeId: optional(field(fd, "assigneeId")), dueDate: optional(field(fd, "dueDate")), estimateMinutes: minutes,
    recurrence: field(fd, "recurrence") || "none", clientVisible: fd.get("clientVisible") !== null,
  }), links, deliverableUrl: links[0]?.url ?? null };
}
async function checkClient(id: string | null) {
  if (!id) return;
  const c = await db.query.clients.findFirst({ where: eq(clients.id, id), columns: { id: true } });
  if (!c) throw new Error("That client no longer exists.");
}
async function getTask(id: string) {
  const t = await db.query.tasks.findFirst({ where: eq(tasks.id, z.uuid().parse(id)) });
  if (!t) throw new Error("This task no longer exists.");
  return t;
}

export async function createTask(fd: FormData) {
  const user = await requirePermission("edit_content");
  const to = back(fd);
  let id: string;
  try {
    const f = readFields(fd);
    await checkClient(f.clientId);
    const status = z.enum(STATUS_KEYS).parse(field(fd, "status") || "todo");
    const missing = deliverableError(status, f.deliverableUrl); if (missing) throw new Error(missing);
    const [t] = await db.insert(tasks).values({ ...f, status, createdBy: user.userId, completedAt: status === "done" ? new Date() : null }).returning({ id: tasks.id });
    await db.insert(taskLogs).values({ taskId: t.id, userId: user.userId, kind: "created", note: "Task created" });
    id = t.id;
  } catch (e) { done(to, { error: message(e) }); }
  done(fd.get("open") ? `/tasks/${id}` : to, { ok: "Task added." });
}

export async function updateTask(fd: FormData) {
  const user = await requirePermission("edit_content");
  const to = back(fd);
  try {
    const t = await getTask(field(fd, "id"));
    const f = readFields(fd);
    const missing = deliverableError(t.status, f.deliverableUrl); if (missing) throw new Error("A finished task needs its deliverable link.");
    await checkClient(f.clientId);
    await db.update(tasks).set({ ...f, updatedAt: new Date() }).where(eq(tasks.id, t.id));
    if (t.assigneeId !== f.assigneeId) await db.insert(taskLogs).values({ taskId: t.id, userId: user.userId, kind: "status", note: f.assigneeId ? "Reassigned" : "Unassigned" });
  } catch (e) { done(to, { error: message(e) }); }
  done(to, { ok: "Task saved." });
}

/** Move a task along. Finishing a repeating task creates its next copy. */
export async function setTaskStatus(fd: FormData) {
  const user = await requirePermission("edit_content");
  const to = back(fd);
  let note = "Status updated.";
  try {
    const t = await getTask(field(fd, "id"));
    const status = z.enum(STATUS_KEYS).parse(field(fd, "status"));
    if (status === t.status) done(to, {});
    const missing = deliverableError(status, t.deliverableUrl);
    if (missing) done(`/tasks/${t.id}`, { error: missing + " Fill it in below, save, then mark it done." });
    note = await changeTaskStatus(t, status, user.userId);
  } catch (e) { if (e && typeof e === "object" && "digest" in e) throw e; done(to, { error: message(e) }); }
  done(to, { ok: note });
}

export async function logTime(fd: FormData) {
  const user = await requirePermission("edit_content");
  const to = back(fd);
  try {
    const t = await getTask(field(fd, "id"));
    const minutes = parseMinutes(field(fd, "time"));
    if (!minutes) throw new Error("Time: use something like 45m, 1h 30m or 1.5h (up to 24h).");
    const d = day.parse(field(fd, "day") || taskToday());
    if (d > taskToday()) throw new Error("Time can't be logged for a future day.");
    await db.insert(taskLogs).values({ taskId: t.id, userId: user.userId, kind: "time", minutes, day: d, note: optional(field(fd, "note"))?.slice(0, 1000) ?? null });
    if (t.status === "todo") {
      await db.update(tasks).set({ status: "in_progress", updatedAt: new Date() }).where(eq(tasks.id, t.id));
      await db.insert(taskLogs).values({ taskId: t.id, userId: user.userId, kind: "status", note: "To do → In progress" });
    }
  } catch (e) { done(to, { error: message(e) }); }
  done(to, { ok: "Time logged." });
}

export async function addComment(fd: FormData) {
  const user = await requirePermission("edit_content");
  const to = back(fd);
  try {
    const t = await getTask(field(fd, "id"));
    const note = field(fd, "note");
    if (!note) throw new Error("Write a comment first.");
    await db.insert(taskLogs).values({ taskId: t.id, userId: user.userId, kind: "comment", note: note.slice(0, 5000) });
    await db.update(tasks).set({ updatedAt: new Date() }).where(eq(tasks.id, t.id));
  } catch (e) { done(to, { error: message(e) }); }
  done(to, { ok: "Comment added." });
}

/** Remove a time entry or comment. People can remove their own; owners/admins can remove any. */
export async function deleteLog(fd: FormData) {
  const user = await requirePermission("edit_content");
  const to = back(fd);
  try {
    const id = z.uuid().parse(field(fd, "logId"));
    const log = await db.query.taskLogs.findFirst({ where: eq(taskLogs.id, id) });
    if (!log || !["time", "comment"].includes(log.kind)) throw new Error("This entry can't be removed.");
    if (log.userId !== user.userId && !hasPermission(user.role, "manage_team")) throw new Error("You can only remove your own entries.");
    await db.delete(taskLogs).where(and(eq(taskLogs.id, id)));
  } catch (e) { done(to, { error: message(e) }); }
  done(to, { ok: "Entry removed." });
}

export async function deleteTask(fd: FormData) {
  await requirePermission("delete_content");
  try {
    const t = await getTask(field(fd, "id"));
    await db.delete(tasks).where(eq(tasks.id, t.id));
  } catch (e) { done(back(fd), { error: message(e) }); }
  done("/tasks", { ok: "Task deleted." });
}

/** Add a month of standard work for a client from a template. */
export async function addTaskPack(fd: FormData) {
  const user = await requirePermission("edit_content");
  const to = back(fd);
  let n = 0;
  try {
    const clientId = z.uuid({ message: "Choose a client." }).parse(field(fd, "clientId"));
    await checkClient(clientId);
    const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Choose a month.").parse(field(fd, "month"));
    const key = z.enum(TASK_PACKS.map((p) => p.key) as [string, ...string[]]).parse(field(fd, "pack"));
    const assigneeId = optional(field(fd, "assigneeId")); if (assigneeId) z.uuid().parse(assigneeId);
    const rows = expandPack(key, month).map((r) => ({ ...r, clientId, assigneeId, createdBy: user.userId }));
    await db.transaction(async (tx) => {
      const made = await tx.insert(tasks).values(rows).returning({ id: tasks.id });
      await tx.insert(taskLogs).values(made.map((m) => ({ taskId: m.id, userId: user.userId, kind: "created", note: `Added from template: ${TASK_PACKS.find((p) => p.key === key)!.label}` })));
      n = made.length;
    });
  } catch (e) { done(to, { error: message(e) }); }
  done(to, { ok: `${n} tasks added.` });
}

/** Plan a client's month in one click: the monthly templates for the services they buy (plus onboarding for a new client).
 * Work they already have this month is skipped, and dates already gone move to today. */
export async function planMonth(fd: FormData) {
  const user = await requirePermission("edit_content");
  const to = back(fd);
  let n = 0, label = "";
  try {
    const clientId = z.uuid({ message: "Choose a client." }).parse(field(fd, "clientId"));
    const client = await db.query.clients.findFirst({ where: eq(clients.id, clientId) });
    if (!client) throw new Error("That client no longer exists.");
    const today = taskToday();
    const month = monthRange(field(fd, "month") || undefined, today.slice(0, 7));
    if (month.end < today) throw new Error("That month is over. Plan this month or a later one.");
    label = month.label.split(" ")[0];
    const assigneeId = optional(field(fd, "assigneeId")); if (assigneeId) z.uuid().parse(assigneeId);
    const packs = packsForServices(servicesOf(client), fd.get("onboarding") !== null);
    const names = new Map(TASK_PACKS.map((p) => [p.key, p.label]));
    const planned = notBefore(packs.flatMap((k) => expandPack(k, month.month).map((r) => ({ ...r, pack: k }))), today);
    const existing = await db.select({ title: tasks.title, service: tasks.service }).from(tasks)
      .where(and(eq(tasks.clientId, clientId), sql`${tasks.dueDate} between ${month.start} and ${month.end}`));
    const rows = withoutDuplicates(planned, existing);
    if (rows.length) await db.transaction(async (tx) => {
      const made = await tx.insert(tasks).values(rows.map((r) => ({ title: r.title, service: r.service, type: r.type, priority: r.priority, estimateMinutes: r.estimateMinutes, dueDate: r.dueDate, clientId, assigneeId, createdBy: user.userId }))).returning({ id: tasks.id });
      await tx.insert(taskLogs).values(made.map((m, i) => ({ taskId: m.id, userId: user.userId, kind: "created", note: `Planned for ${label}: ${names.get(rows[i].pack) ?? "template"}` })));
      n = made.length;
    });
  } catch (e) { done(to, { error: message(e) }); }
  done(to, { ok: n ? `${n} tasks planned for ${label}.` : `${label} is already planned. Nothing new to add.` });
}
