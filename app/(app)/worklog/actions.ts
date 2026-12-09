"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, workLogs, clients, tasks } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { taskToday } from "@/lib/tasks";
import { readWorkLog, canChange, type WorkLogFields } from "@/lib/work-log-rules";

const field = (fd: FormData, k: string) => String(fd.get(k) ?? "");
function back(fd: FormData) { const b = field(fd, "back").trim(); return b.startsWith("/worklog") ? b : "/worklog"; }
function done(to: string, msg: { ok?: string; error?: string }): never {
  const u = new URL(to, "http://x");
  for (const k of ["ok", "error", "edit"]) u.searchParams.delete(k);
  if (msg.ok) u.searchParams.set("ok", msg.ok);
  if (msg.error) u.searchParams.set("error", msg.error.slice(0, 300));
  revalidatePath("/worklog");
  redirect(`${u.pathname}${u.search}`);
}

/** Check the form, the client and the task. A task fills in the client and service when they are left blank. */
async function read(fd: FormData, manager: boolean): Promise<WorkLogFields> {
  const r = readWorkLog({ note: field(fd, "note"), minutes: field(fd, "minutes"), customMinutes: field(fd, "customMinutes"), day: field(fd, "day"), service: field(fd, "service"), clientId: field(fd, "clientId"), taskId: field(fd, "taskId"), link: field(fd, "link") }, taskToday(), manager);
  if ("error" in r) throw new Error(r.error);
  const f = r.ok;
  if (f.taskId) {
    const t = await db.query.tasks.findFirst({ where: eq(tasks.id, f.taskId), columns: { clientId: true, service: true } });
    if (!t) throw new Error("That task no longer exists.");
    f.clientId ??= t.clientId;
    if (f.service === "other") f.service = t.service as WorkLogFields["service"];
  }
  if (f.clientId && !(await db.query.clients.findFirst({ where: eq(clients.id, f.clientId), columns: { id: true } }))) throw new Error("That client no longer exists.");
  return f;
}
async function entry(fd: FormData, user: { userId: string; role: string }) {
  const id = z.uuid().safeParse(field(fd, "id"));
  if (!id.success) throw new Error("That entry no longer exists.");
  const e = await db.query.workLogs.findFirst({ where: eq(workLogs.id, id.data) });
  if (!e) throw new Error("That entry no longer exists.");
  if (!canChange(e, { id: user.userId, manager: hasPermission(user.role, "manage_team") }, taskToday())) throw new Error("You can only change your own entries from the last 7 days.");
  return e;
}
const msg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

export async function addWorkLog(fd: FormData) {
  const user = await requirePermission("edit_content");
  const to = back(fd);
  try {
    const f = await read(fd, hasPermission(user.role, "manage_team"));
    await db.insert(workLogs).values({ ...f, userId: user.userId });
  } catch (e) { done(to, { error: msg(e) }); }
  done(to, { ok: "Logged." });
}

export async function updateWorkLog(fd: FormData) {
  const user = await requirePermission("edit_content");
  const to = back(fd);
  try {
    const e = await entry(fd, user);
    const f = await read(fd, hasPermission(user.role, "manage_team"));
    await db.update(workLogs).set({ ...f, updatedAt: new Date() }).where(eq(workLogs.id, e.id));
  } catch (e) { done(to, { error: msg(e) }); }
  done(to, { ok: "Saved." });
}

export async function deleteWorkLog(fd: FormData) {
  const user = await requirePermission("edit_content");
  const to = back(fd);
  try {
    const e = await entry(fd, user);
    await db.delete(workLogs).where(eq(workLogs.id, e.id));
  } catch (e) { done(to, { error: msg(e) }); }
  done(to, { ok: "Removed." });
}
