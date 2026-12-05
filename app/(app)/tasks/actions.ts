"use server";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, tasks, taskLogs, clients } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { taskToday, changeTaskStatus, logWork } from "@/lib/tasks";
import { SERVICE_KEYS, STATUS_KEYS, PRIORITY_KEYS, TASK_PACKS, expandPack, parseMinutes, deliverableError, parseLinks, parseEntryLinks, fromRepeatChoice, monthRange, splitQuantity, parseTarget, statusError, workDateFor, dailyLog, isRepeating } from "@/lib/task-rules";
import { servicesOf } from "@/lib/client-services";
import { packsForServices, withoutDuplicates, notBefore } from "@/lib/month-cycle";
import { repeatingForMonth, newRepeating } from "@/lib/daily-work-rules";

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
    service: field(fd, "service") || "other", type: optional(field(fd, "type")), priority: field(fd, "priority") || "normal",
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
    const missing = deliverableError(status, f.deliverableUrl) ?? statusError(f, status); if (missing) throw new Error(missing);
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
    if (isRepeating(t)) {
      // Repeating work: every log says how the day went. Work needs one link per item; skipped or blocked needs a reason.
      const log = dailyLog({ choice: field(fd, "outcome") || "work", target: t.target, links, reason: field(fd, "reason") });
      if ("error" in log) throw new Error(log.error);
      note = await logWork(t, { day: d, note: what, links: log.outcome === "skipped" || log.outcome === "blocked" ? [] : links, minutes, ...log }, user.userId);
    } else {
      if (!what && !links.length && !minutes) throw new Error("Write what you did, add a link, or enter the time spent.");
      note = await logWork(t, { day: d, note: what, links, minutes }, user.userId);
    }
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
 * (plus onboarding for a new client), and the repeating work those services include (e.g. SEO backlinks twice a week,
 * with a daily target), running to the month's end. Work they already have is skipped, and dates already gone move to today. */
export async function planMonth(fd: FormData) {
  const user = await requirePermission("edit_content");
  const to = back(fd);
  let n = 0, r = 0, label = "";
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
    // Repeating work from the services bought, unless the client already has it running.
    const running = await db.select({ title: tasks.title, service: tasks.service, type: tasks.type }).from(tasks)
      .where(and(eq(tasks.clientId, clientId), sql`${tasks.recurrence} <> 'none'`, sql`${tasks.status} not in ('done','cancelled')`, sql`coalesce(${tasks.endDate}, ${month.start}) >= ${month.start}`));
    const repeating = newRepeating(repeatingForMonth(servicesOf(client), month.month, today), running);
    if (rows.length || repeating.length) await db.transaction(async (tx) => {
      if (rows.length) {
        const made = await tx.insert(tasks).values(rows.map((r) => ({ title: r.title, service: r.service, type: r.type, priority: r.priority, estimateMinutes: r.estimateMinutes, dueDate: r.dueDate, clientId, assigneeId, createdBy: user.userId }))).returning({ id: tasks.id });
        await tx.insert(taskLogs).values(made.map((m, i) => ({ taskId: m.id, userId: user.userId, kind: "created", note: `Planned for ${label}: ${names.get(rows[i].pack) ?? "template"}` })));
        n = made.length;
      }
      if (repeating.length) {
        const made = await tx.insert(tasks).values(repeating.map((x) => ({ title: x.title, service: x.service, type: x.type, recurrence: x.recurrence, repeatDays: x.repeatDays, target: x.target, startDate: x.startDate, dueDate: x.dueDate, endDate: x.endDate, clientId, assigneeId, createdBy: user.userId }))).returning({ id: tasks.id });
        await tx.insert(taskLogs).values(made.map((m, i) => ({ taskId: m.id, userId: user.userId, kind: "created", note: `Planned for ${label}: ${repeating[i].aMonth}` })));
        r = made.length;
      }
    });
  } catch (e) { done(to, { error: message(e) }); }
  done(to, { ok: n || r ? `${[n && `${n} tasks`, r && `${r} repeating`].filter(Boolean).join(" and ")} planned for ${label}.` : `${label} is already planned. Nothing new to add.` });
}
