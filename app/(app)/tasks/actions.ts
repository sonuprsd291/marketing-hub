"use server";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, tasks, taskLogs, clients } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { taskToday, changeTaskStatus, hasDeliverable, logWork } from "@/lib/tasks";
import { SERVICE_KEYS, STATUS_KEYS, PRIORITY_KEYS, TASK_PACKS, expandPack, parseMinutes, deliverableError, parseLinks, parseEntryLinks, fromRepeatChoice, monthRange } from "@/lib/task-rules";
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
  clientVisible: z.boolean(),
});
/** The quick-add row sends only a few fields; the full form sends all of them. Missing ones keep sensible defaults. */
function readFields(fd: FormData) {
  const est = field(fd, "estimate");
  const minutes = est ? parseMinutes(est) ?? (() => { throw new Error("Estimate: use a time like 1h 30m or 90m."); })() : null;
  const links = parseLinks(fd.getAll("linkUrl").map(String), fd.getAll("linkLabel").map(String));
  const repeat = fromRepeatChoice(field(fd, "repeat") || "none", fd.getAll("repeatDay").map(Number));
  return { ...fields.parse({
    title: field(fd, "title"), description: optional(field(fd, "description")), clientId: optional(field(fd, "clientId")),
    service: field(fd, "service") || "other", type: optional(field(fd, "type")), priority: field(fd, "priority") || "normal",
    assigneeId: optional(field(fd, "assigneeId")), dueDate: optional(field(fd, "dueDate")), estimateMinutes: minutes,
    clientVisible: fd.has("clientVisible") ? fd.getAll("clientVisible").includes("on") : true,
  }), ...repeat, links, deliverableUrl: links[0]?.url ?? null };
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
    // A repeating task with no start date starts today.
    const dueDate = f.dueDate ?? (f.recurrence !== "none" ? taskToday() : null);
    const [t] = await db.insert(tasks).values({ ...f, dueDate, status, createdBy: user.userId, completedAt: status === "done" ? new Date() : null }).returning({ id: tasks.id });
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
    if (t.status === "done" && !f.links.length && !(await hasDeliverable({ ...t, links: [], deliverableUrl: null }))) throw new Error("A finished task needs a link to the finished work.");
    await checkClient(f.clientId);
    await db.update(tasks).set({ ...f, updatedAt: new Date() }).where(eq(tasks.id, t.id));
    if (t.assigneeId !== f.assigneeId) await db.insert(taskLogs).values({ taskId: t.id, userId: user.userId, kind: "status", note: f.assigneeId ? "Reassigned" : "Unassigned" });
  } catch (e) { done(to, { error: message(e) }); }
  done(to, { ok: "Task saved." });
}

async function move(id: string, status: string, userId: string) {
  const t = await getTask(id);
  const st = z.enum(STATUS_KEYS).parse(status);
  if (st === t.status) return { note: "" };
  if (st === "done" && !(await hasDeliverable(t))) return { error: "Add a link to the finished work (in a work entry or on the task) before marking it done.", id: t.id };
  return { note: await changeTaskStatus(t, st, userId) };
}

/** Move a task along (status dropdown and next-step button). */
export async function setTaskStatus(fd: FormData) {
  const user = await requirePermission("edit_content");
  const to = back(fd);
  let note = "";
  try {
    const r = await move(field(fd, "id"), field(fd, "status"), user.userId);
    if ("error" in r) done(`/tasks/${r.id}#log`, { error: r.error });
    note = r.note;
  } catch (e) { if (e && typeof e === "object" && "digest" in e) throw e; done(to, { error: message(e) }); }
  done(to, note ? { ok: note } : {});
}

/** Drag-and-drop on the board: same as setTaskStatus, but answers instead of redirecting so the board can update in place. */
export async function moveTask(id: string, status: string): Promise<{ ok?: string; error?: string }> {
  const user = await requirePermission("edit_content");
  try {
    const r = await move(id, status, user.userId);
    revalidatePath("/", "layout");
    return "error" in r ? { error: r.error } : { ok: r.note };
  } catch (e) { return { error: message(e) }; }
}

/** Log a day's work: what was done, links to it and time spent. Repeating tasks move on to their next day. */
export async function addWork(fd: FormData) {
  const user = await requirePermission("edit_content");
  const to = back(fd);
  let note = "Logged.";
  try {
    const t = await getTask(field(fd, "id"));
    const text = field(fd, "time");
    const minutes = text ? parseMinutes(text) : 0;
    if (minutes === null) throw new Error("Time: use something like 45m, 1h 30m or 1.5h (up to 24h).");
    const d = day.parse(field(fd, "day") || taskToday());
    if (d > taskToday()) throw new Error("Work can't be logged for a future day.");
    const links = parseEntryLinks(field(fd, "links"));
    const what = optional(field(fd, "note"))?.slice(0, 5000) ?? null;
    if (!what && !links.length && !minutes) throw new Error("Write what you did, add a link, or enter the time spent.");
    note = await logWork(t, { day: d, note: what, links, minutes }, user.userId);
  } catch (e) { done(to, { error: message(e) }); }
  done(to, { ok: note });
}

/** Remove a work entry, time entry or comment. People can remove their own; owners/admins can remove any. */
export async function deleteLog(fd: FormData) {
  const user = await requirePermission("edit_content");
  const to = back(fd);
  try {
    const id = z.uuid().parse(field(fd, "logId"));
    const log = await db.query.taskLogs.findFirst({ where: eq(taskLogs.id, id) });
    if (!log || !["work", "time", "comment"].includes(log.kind)) throw new Error("This entry can't be removed.");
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

/** Plan a client's month in one click (from the client's overview): the monthly templates for the services they buy
 * (plus onboarding for a new client). Work they already have this month is skipped, and dates already gone move to today. */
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
