import "server-only";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, tasks, taskLogs, clients } from "./db";
import { ToolError, resolveClient } from "./mcp-tools";
import { allowChange, type Who } from "./mcp-write";
import { teamMembers, memberName, taskToday, changeTaskStatus } from "./tasks";
import { matchMember, parseMinutes, isOverdue, serviceLabel, statusLabel, OPEN_STATUSES, SERVICE_KEYS, PRIORITY_KEYS, RECURRENCE_KEYS, STATUS_KEYS, deliverableError, taskLinks, withMainLink, isLink, MAX_TASK_LINKS, type TaskStatus } from "./task-rules";

/*
 * The Hub's own task list through the Claude connector. Tasks are internal agency work:
 * creating or updating one changes nothing on a website, ad account or social profile.
 */

const day = (v: string | undefined, what: string) => {
  if (v === undefined) return undefined;
  if (v === "") return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(new Date(`${v}T00:00:00Z`).getTime())) throw new ToolError(`${what}: use YYYY-MM-DD.`);
  return v;
};
const pick = <T extends string>(v: string | undefined, keys: readonly T[], what: string) => {
  if (v === undefined) return undefined;
  if (!(keys as readonly string[]).includes(v)) throw new ToolError(`${what} must be one of: ${keys.join(", ")}.`);
  return v as T;
};
const link = (id: string) => `${process.env.APP_URL || ""}/tasks/${id}`;
async function assignee(ref: string | undefined, w: Who) {
  if (ref === undefined) return undefined;
  if (ref === "" || /^(none|nobody|unassigned)$/i.test(ref)) return null;
  const r = matchMember(await teamMembers(), ref, w.userId);
  if ("error" in r) throw new ToolError(r.error);
  return r.member.id;
}
async function taskById(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ToolError("That task id is not valid. Get ids from list_tasks.");
  const t = await db.query.tasks.findFirst({ where: eq(tasks.id, id) });
  if (!t) throw new ToolError("Task not found.");
  return t;
}

export async function listTasks(a: { client?: string; status?: "open" | "done" | TaskStatus | "all"; assignee?: string; due_before?: string; limit?: number }, w: Who) {
  const c = a.client ? (/^(internal|agency|none)$/i.test(a.client.trim()) ? null : await resolveClient(a.client)) : undefined;
  const status = a.status ?? "open";
  const st = status === "open" ? OPEN_STATUSES : status === "done" ? (["done"] as TaskStatus[]) : status === "all" ? null : [pick(status, STATUS_KEYS, "status")!];
  const who = a.assignee ? await assignee(a.assignee, w) : undefined;
  const before = day(a.due_before, "due_before");
  const where = and(
    c === undefined ? undefined : c === null ? isNull(tasks.clientId) : eq(tasks.clientId, c.id),
    st ? inArray(tasks.status, st) : undefined,
    who === undefined ? undefined : who === null ? isNull(tasks.assigneeId) : eq(tasks.assigneeId, who),
    before ? sql`${tasks.dueDate} <= ${before}` : undefined,
  );
  const rows = await db.select().from(tasks).where(where).orderBy(status === "done" ? desc(tasks.completedAt) : sql`${tasks.dueDate} asc nulls last`, asc(tasks.createdAt)).limit(Math.min(a.limit ?? 50, 200));
  const [members, names] = await Promise.all([teamMembers(), db.select({ id: clients.id, name: clients.name }).from(clients)]);
  const member = new Map(members.map((m) => [m.id, m])), client = new Map(names.map((n) => [n.id, n.name]));
  const today = taskToday();
  return {
    count: rows.length,
    tasks: rows.map((t) => ({
      id: t.id, title: t.title, client: t.clientId ? client.get(t.clientId) ?? "Unknown" : "Internal (agency)", service: serviceLabel(t.service), type: t.type,
      status: statusLabel(t.status), priority: t.priority, due: t.dueDate, overdue: isOverdue(t, today), assignee: t.assigneeId ? memberName(member.get(t.assigneeId)) : "Unassigned",
      recurrence: t.recurrence, deliverable: taskLinks(t)[0]?.url ?? null, links: taskLinks(t), completedAt: t.completedAt, link: link(t.id),
    })),
  };
}

export async function createTask(w: Who, a: { client?: string; title: string; description?: string; service?: string; type?: string; priority?: string; due_date?: string; assignee?: string; estimate?: string; recurrence?: string; client_visible?: boolean }) {
  await allowChange(w, "drafts", "edit_content");
  const c = a.client && !/^(internal|agency|none)$/i.test(a.client.trim()) ? await resolveClient(a.client) : null;
  const minutes = a.estimate ? parseMinutes(a.estimate) : null;
  if (a.estimate && !minutes) throw new ToolError("Estimate: use a time like 1h 30m or 90m.");
  const values = {
    clientId: c?.id ?? null, title: a.title.trim().slice(0, 200), description: a.description?.trim().slice(0, 5000) || null,
    service: pick(a.service, SERVICE_KEYS, "service") ?? "other", type: a.type?.trim().slice(0, 80) || null, priority: pick(a.priority, PRIORITY_KEYS, "priority") ?? "normal",
    dueDate: day(a.due_date, "due_date") ?? null, assigneeId: (await assignee(a.assignee, w)) ?? null, estimateMinutes: minutes,
    recurrence: pick(a.recurrence, RECURRENCE_KEYS, "recurrence") ?? "none", clientVisible: a.client_visible ?? true, status: "todo", createdBy: w.userId,
  };
  if (!values.title) throw new ToolError("A task needs a title.");
  const [t] = await db.insert(tasks).values(values).returning({ id: tasks.id });
  await db.insert(taskLogs).values({ taskId: t.id, userId: w.userId, kind: "created", note: "Task created through Claude" });
  return { created: "task", id: t.id, client: c?.name ?? "Internal (agency)", title: values.title, due: values.dueDate, link: link(t.id) };
}

export async function updateTask(w: Who, a: { id: string; status?: string; title?: string; description?: string; priority?: string; due_date?: string; assignee?: string; deliverable_url?: string; add_link?: { url: string; label?: string }; comment?: string }) {
  await allowChange(w, "drafts", "edit_content");
  const t = await taskById(a.id);
  const set: Partial<typeof tasks.$inferInsert> = {};
  if (a.title !== undefined) { if (!a.title.trim()) throw new ToolError("The title can't be empty."); set.title = a.title.trim().slice(0, 200); }
  if (a.description !== undefined) set.description = a.description.trim().slice(0, 5000) || null;
  const pr = pick(a.priority, PRIORITY_KEYS, "priority"); if (pr) set.priority = pr;
  const due = day(a.due_date, "due_date"); if (due !== undefined) set.dueDate = due;
  const who = await assignee(a.assignee, w); if (who !== undefined) set.assigneeId = who;
  if (a.deliverable_url !== undefined) {
    const u = a.deliverable_url.trim();
    if (u && (!/^https?:\/\//i.test(u) || u.length > 1000)) throw new ToolError("deliverable_url must be an http(s) link.");
    set.links = withMainLink(taskLinks(t), u);
    set.deliverableUrl = set.links[0]?.url ?? null;
  }
  if (a.add_link) {
    const u = a.add_link.url.trim();
    if (!isLink(u)) throw new ToolError("add_link.url must be an http(s) link.");
    const list = [...(set.links ?? taskLinks(t)), { url: u, label: a.add_link.label?.trim().slice(0, 80) || null }];
    if (list.length > MAX_TASK_LINKS) throw new ToolError(`A task can hold up to ${MAX_TASK_LINKS} links.`);
    set.links = list; set.deliverableUrl = list[0].url;
  }
  const st = pick(a.status, STATUS_KEYS, "status");
  if ((st === "done" || (t.status === "done" && "deliverableUrl" in set)) && deliverableError("done", "deliverableUrl" in set ? set.deliverableUrl : t.deliverableUrl)) throw new ToolError("A task needs deliverable_url (an http(s) link to the finished work) before it can be marked done.");
  const done: string[] = [];
  if (Object.keys(set).length) {
    await db.update(tasks).set({ ...set, updatedAt: new Date() }).where(eq(tasks.id, t.id));
    if (who !== undefined && who !== t.assigneeId) await db.insert(taskLogs).values({ taskId: t.id, userId: w.userId, kind: "status", note: `${who ? "Reassigned" : "Unassigned"} through Claude` });
    const label: Record<string, string> = { title: "title", description: "description", priority: "priority", dueDate: "due date", assigneeId: "owner", deliverableUrl: "links to the finished work" };
    done.push(`Updated ${Object.keys(set).filter((k) => k !== "links").map((k) => label[k] ?? k).join(", ")}.`);
  }
  if (a.comment?.trim()) { await db.insert(taskLogs).values({ taskId: t.id, userId: w.userId, kind: "comment", note: `${a.comment.trim().slice(0, 5000)} (via Claude)` }); done.push("Comment added."); }
  if (st) done.push(await changeTaskStatus({ ...t, ...set } as typeof t, st, w.userId, " (via Claude)"));
  if (!done.length) throw new ToolError("Nothing to change. Pass a status, title, description, priority, due_date, assignee, deliverable_url, add_link or comment.");
  return { id: t.id, title: set.title ?? t.title, result: done.join(" "), link: link(t.id) };
}
