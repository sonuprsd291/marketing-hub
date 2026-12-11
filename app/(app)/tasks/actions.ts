"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, tasks, taskLogs, clients } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { taskToday, changeTaskStatus } from "@/lib/tasks";
import { SERVICE_KEYS, STATUS_KEYS, PRIORITY_KEYS, parseMinutes, deliverableError, parseLinks, fromRepeatChoice, splitQuantity, parseTarget, workDateFor, isRepeating, guessService } from "@/lib/task-rules";
import { planClientMonth, planSummary, type MonthPlan } from "@/lib/month-plan";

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
  // A quantity typed into the title ("Article Submission (2)") becomes the target when none is set.
  const named = splitQuantity(field(fd, "title"));
  const target = parseTarget(field(fd, "target")) ?? named.target;
  const endDate = repeat.recurrence !== "none" ? optional(field(fd, "endDate")) : null;
  if (endDate) day.parse(endDate);
  return { ...fields.parse({
    title: named.title, description: optional(field(fd, "description")), clientId: optional(field(fd, "clientId")),
    service: field(fd, "service") || guessService(named.title), type: optional(field(fd, "type")), priority: field(fd, "priority") || "normal",
    assigneeId: optional(field(fd, "assigneeId")), dueDate: optional(field(fd, "dueDate")), estimateMinutes: minutes,
    clientVisible: fd.has("clientVisible") ? fd.getAll("clientVisible").includes("on") : true,
  }), ...repeat, links, deliverableUrl: links[0]?.url ?? null, target, endDate };
}
const checkEnd = (f: { dueDate: string | null; endDate: string | null }) => { if (f.endDate && f.dueDate && f.endDate < f.dueDate) throw new Error("The end date can't be before the start date."); };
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
    if (status === "done" && isRepeating(f)) throw new Error("New repeating work starts as To do. Mark it done each time it's done.");
    // A repeating task with no start date starts today.
    const dueDate = f.dueDate ?? (f.recurrence !== "none" ? taskToday() : null);
    checkEnd({ dueDate, endDate: f.endDate });
    const [t] = await db.insert(tasks).values({ ...f, dueDate, startDate: f.recurrence !== "none" ? dueDate : null, status, createdBy: user.userId, completedAt: status === "done" ? new Date() : null, workDate: status === "done" ? workDateFor(dueDate, taskToday()) : null }).returning({ id: tasks.id });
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
    await checkClient(f.clientId);
    checkEnd(f);
    if (t.status === "done" && isRepeating(f)) throw new Error("This task is done. Reopen it before making it repeat.");
    // The work date of a finished task can be corrected (e.g. work done in November, closed in December).
    const wd = t.status === "done" ? optional(field(fd, "workDate")) : null;
    if (wd && (!day.safeParse(wd).success || wd > taskToday())) throw new Error("Work date: pick a day that isn't in the future.");
    // Work that starts repeating counts from its (next) due date.
    const startDate = isRepeating(f) ? t.startDate ?? (isRepeating(t) ? null : f.dueDate ?? taskToday()) : null;
    await db.update(tasks).set({ ...f, startDate, ...(wd ? { workDate: wd } : {}), updatedAt: new Date() }).where(eq(tasks.id, t.id));
    if (t.assigneeId !== f.assigneeId) await db.insert(taskLogs).values({ taskId: t.id, userId: user.userId, kind: "status", note: f.assigneeId ? "Reassigned" : "Unassigned" });
  } catch (e) { done(to, { error: message(e) }); }
  done(to, { ok: "Task saved." });
}

async function move(id: string, status: string, userId: string) {
  const t = await getTask(id);
  const st = z.enum(STATUS_KEYS).parse(status);
  if (st === t.status) return { note: "" };
  return { note: await changeTaskStatus(t, st, userId) };
}

/** Move a task along (status dropdown and next-step button). */
export async function setTaskStatus(fd: FormData) {
  const user = await requirePermission("edit_content");
  const to = back(fd);
  let note = "";
  try {
    note = (await move(field(fd, "id"), field(fd, "status"), user.userId)).note;
  } catch (e) { if (e && typeof e === "object" && "digest" in e) throw e; done(to, { error: message(e) }); }
  done(to, note ? { ok: note } : {});
}

/** Drag-and-drop on the board: same as setTaskStatus, but answers instead of redirecting so the board can update in place. */
export async function moveTask(id: string, status: string): Promise<{ ok?: string; error?: string }> {
  const user = await requirePermission("edit_content");
  try {
    const r = await move(id, status, user.userId);
    revalidatePath("/", "layout");
    return { ok: r.note };
  } catch (e) { return { error: message(e) }; }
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
 * (plus onboarding for a new client), and the repeating work those services include (e.g. SEO backlinks twice a week,
 * with a daily target), running to the month's end. Work they already have is skipped, and dates already gone move to today. */
export async function planMonth(fd: FormData) {
  const user = await requirePermission("edit_content");
  const to = back(fd);
  let plan: MonthPlan | null = null;
  try {
    const clientId = z.uuid({ message: "Choose a client." }).parse(field(fd, "clientId"));
    const assigneeId = optional(field(fd, "assigneeId")); if (assigneeId) z.uuid().parse(assigneeId);
    plan = await planClientMonth({ clientId, userId: user.userId, month: field(fd, "month") || undefined, assigneeId, onboarding: fd.get("onboarding") !== null });
  } catch (e) { done(to, { error: message(e) }); }
  done(to, { ok: planSummary(plan!) });
}
