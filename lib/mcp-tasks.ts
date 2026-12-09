import "server-only";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, tasks, taskLogs, clients } from "./db";
import { ToolError, resolveClient } from "./mcp-tools";
import { allowChange, type Who } from "./mcp-write";
import { teamMembers, memberName, taskToday, changeTaskStatus, logWork, workSnapshot, workEntries } from "./tasks";
import { matchMember, parseMinutes, isOverdue, serviceLabel, statusLabel, recurrenceLabel, OPEN_STATUSES, SERVICE_KEYS, PRIORITY_KEYS, RECURRENCE_KEYS, STATUS_KEYS, taskLinks, withMainLink, isLink, MAX_TASK_LINKS, parseEntryLinks, type TaskStatus, isRepeating, statusError, splitQuantity, dailyLog, countLabel, outcomeLabel, worked } from "./task-rules";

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
  const today = taskToday();
  const [members, names, work] = await Promise.all([teamMembers(), db.select({ id: clients.id, name: clients.name }).from(clients), workSnapshot(rows.filter((t) => t.recurrence !== "none").map((t) => t.id), today)]);
  const member = new Map(members.map((m) => [m.id, m])), client = new Map(names.map((n) => [n.id, n.name]));
  return {
    count: rows.length,
    tasks: rows.map((t) => ({
      id: t.id, title: t.title, client: t.clientId ? client.get(t.clientId) ?? "Unknown" : "Internal (agency)", service: serviceLabel(t.service), type: t.type,
      status: statusLabel(t.status), priority: t.priority, due: t.dueDate, overdue: isOverdue(t, today), target: t.target, ...(t.endDate ? { endDate: t.endDate } : {}), ...(t.workDate ? { workDate: t.workDate } : {}), assignee: t.assigneeId ? memberName(member.get(t.assigneeId)) : "Unassigned",
      repeats: recurrenceLabel(t), ...(t.recurrence !== "none" ? { logged_today: !!work.get(t.id)?.loggedToday, days_worked_this_month: work.get(t.id)?.daysThisMonth ?? 0 } : {}),
      deliverable: taskLinks(t)[0]?.url ?? null, links: taskLinks(t), completedAt: t.completedAt, link: link(t.id),
    })),
  };
}

export async function createTask(w: Who, a: { client?: string; title: string; description?: string; service?: string; type?: string; priority?: string; due_date?: string; assignee?: string; estimate?: string; recurrence?: string; repeat_days?: number[]; end_date?: string; target?: number; client_visible?: boolean }) {
  await allowChange(w, "drafts", "edit_content");
  const c = a.client && !/^(internal|agency|none)$/i.test(a.client.trim()) ? await resolveClient(a.client) : null;
  const minutes = a.estimate ? parseMinutes(a.estimate) : null;
  if (a.estimate && !minutes) throw new ToolError("Estimate: use a time like 1h 30m or 90m.");
  const named = splitQuantity(a.title.slice(0, 200));
  const values = {
    clientId: c?.id ?? null, title: named.title, target: a.target ?? named.target, endDate: day(a.end_date, "end_date") ?? null, description: a.description?.trim().slice(0, 5000) || null,
    service: pick(a.service, SERVICE_KEYS, "service") ?? "other", type: a.type?.trim().slice(0, 80) || null, priority: pick(a.priority, PRIORITY_KEYS, "priority") ?? "normal",
    dueDate: day(a.due_date, "due_date") ?? null, assigneeId: (await assignee(a.assignee, w)) ?? null, estimateMinutes: minutes,
    recurrence: pick(a.recurrence, RECURRENCE_KEYS, "recurrence") ?? "none", repeatDays: [...new Set((a.repeat_days ?? []).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort(), clientVisible: a.client_visible ?? true, status: "todo", createdBy: w.userId,
  };
  if (!values.title) throw new ToolError("A task needs a title.");
  if (values.recurrence !== "none" && !values.dueDate) values.dueDate = taskToday();
  if (values.recurrence === "none") values.endDate = null;
  const startDate = values.recurrence !== "none" ? values.dueDate : null;
  if (values.endDate && values.dueDate && values.endDate < values.dueDate) throw new ToolError("end_date can't be before the start (due_date).");
  const [t] = await db.insert(tasks).values({ ...values, startDate }).returning({ id: tasks.id });
  await db.insert(taskLogs).values({ taskId: t.id, userId: w.userId, kind: "created", note: "Task created through Claude" });
  return { created: "task", id: t.id, client: c?.name ?? "Internal (agency)", title: values.title, due: values.dueDate, link: link(t.id) };
}

export async function updateTask(w: Who, a: { id: string; status?: string; title?: string; description?: string; priority?: string; due_date?: string; end_date?: string; target?: number | null; work_date?: string; assignee?: string; deliverable_url?: string; add_link?: { url: string; label?: string }; log_work?: { note?: string; links?: string[]; time?: string; day?: string; outcome?: "worked" | "skipped" | "blocked"; reason?: string }; comment?: string }) {
  await allowChange(w, "drafts", "edit_content");
  const t = await taskById(a.id);
  const set: Partial<typeof tasks.$inferInsert> = {};
  if (a.title !== undefined) { if (!a.title.trim()) throw new ToolError("The title can't be empty."); set.title = a.title.trim().slice(0, 200); }
  if (a.description !== undefined) set.description = a.description.trim().slice(0, 5000) || null;
  const pr = pick(a.priority, PRIORITY_KEYS, "priority"); if (pr) set.priority = pr;
  const due = day(a.due_date, "due_date"); if (due !== undefined) set.dueDate = due;
  const end = day(a.end_date, "end_date");
  if (end !== undefined) { if (!isRepeating(t)) throw new ToolError("end_date is only for repeating work."); set.endDate = end; }
  if (a.target !== undefined) set.target = a.target;
  const wd = day(a.work_date, "work_date");
  if (wd) { if (t.status !== "done" && a.status !== "done") throw new ToolError("work_date is for finished tasks."); if (wd > taskToday()) throw new ToolError("work_date can't be in the future."); }
  if (wd && t.status === "done") set.workDate = wd;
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
  const stErr = st ? statusError(t, st) : null; if (stErr) throw new ToolError(stErr);
  const entry = a.log_work ? await (async () => {
    const minutes = a.log_work!.time ? parseMinutes(a.log_work!.time) : 0;
    if (minutes === null) throw new ToolError("log_work.time: use a time like 45m or 1h 30m.");
    const d = day(a.log_work!.day, "log_work.day") ?? taskToday();
    if (d > taskToday()) throw new ToolError("log_work.day can't be in the future.");
    let links;
    try { links = parseEntryLinks((a.log_work!.links ?? []).join("\n")); } catch (e) { throw new ToolError(e instanceof Error ? e.message : "Bad link."); }
    const note = a.log_work!.note?.trim().slice(0, 5000) || null;
    const tag = note ? `${note} (via Claude)` : null;
    if (isRepeating(t)) {
      const log = dailyLog({ choice: a.log_work!.outcome === "worked" ? "work" : a.log_work!.outcome ?? "work", target: set.target !== undefined ? set.target : t.target, links, reason: a.log_work!.reason });
      if ("error" in log) throw new ToolError(log.error);
      return { day: d, note: tag, links: log.doneCount ? links : [], minutes, ...log };
    }
    if (!note && !links.length && !minutes) throw new ToolError("log_work needs a note, links or time.");
    return { day: d, note: tag, links, minutes };
  })() : null;
  const done: string[] = [];
  if (Object.keys(set).length) {
    await db.update(tasks).set({ ...set, updatedAt: new Date() }).where(eq(tasks.id, t.id));
    if (who !== undefined && who !== t.assigneeId) await db.insert(taskLogs).values({ taskId: t.id, userId: w.userId, kind: "status", note: `${who ? "Reassigned" : "Unassigned"} through Claude` });
    const label: Record<string, string> = { title: "title", description: "description", priority: "priority", dueDate: "due date", endDate: "end date", target: "target", workDate: "work date", assigneeId: "owner", deliverableUrl: "links to the finished work" };
    done.push(`Updated ${Object.keys(set).filter((k) => k !== "links").map((k) => label[k] ?? k).join(", ")}.`);
  }
  if (entry) done.push(await logWork({ ...t, ...set } as typeof t, entry, w.userId, " (via Claude)"));
  if (a.comment?.trim()) { await db.insert(taskLogs).values({ taskId: t.id, userId: w.userId, kind: "comment", note: `${a.comment.trim().slice(0, 5000)} (via Claude)` }); done.push("Comment added."); }
  if (st) done.push(await changeTaskStatus({ ...t, ...set } as typeof t, st, w.userId, " (via Claude)", wd ?? undefined));
  if (!done.length) throw new ToolError("Nothing to change. Pass a status, title, description, priority, due_date, end_date, target, work_date, assignee, deliverable_url, add_link, log_work or comment.");
  return { id: t.id, title: set.title ?? t.title, result: done.join(" "), link: link(t.id) };
}

/** Daily logs on repeating work for a month: per person days expected vs logged, and work missed 2+ days in a row. */
export async function dailyLogs(a: { client?: string; month?: string }) {
  const { repeatingWork, missedWork, istHour } = await import("./daily-work");
  const { eachDay, heatRows, EVENING_HOUR } = await import("./daily-work-rules");
  const { monthRange } = await import("./task-rules");
  const c = a.client ? await resolveClient(a.client) : null;
  const today = taskToday(), m = monthRange(a.month, today.slice(0, 7)), ids = c ? [c.id] : null;
  const [{ tasks: list, logs }, missed, members] = await Promise.all([repeatingWork(m.start, m.end, ids), m.month === today.slice(0, 7) ? missedWork(ids) : [], teamMembers()]);
  const member = new Map(members.map((u) => [u.id, u]));
  const rows = heatRows(list, (t) => t.assigneeId ?? "", logs, eachDay(m.start, m.end), today, istHour() < EVENING_HOUR);
  return {
    scope: c?.name ?? "All clients", month: m.label,
    people: rows.map((r) => ({ person: r.key ? memberName(member.get(r.key)) : "Unassigned", daysExpected: r.expected, daysLogged: r.logged, daysWithWork: r.worked, loggedPct: r.pct })),
    missedInARow: missed.map((x) => ({ id: x.task.id, title: x.task.title, owner: x.task.assigneeId ? memberName(member.get(x.task.assigneeId)) : "Unassigned", daysMissed: x.streak, link: link(x.task.id) })),
    note: `Expected days come from each repeating task's schedule. A day with no log by ${EVENING_HOUR}:00 IST counts as missed. daysWithWork excludes days marked skipped or blocked.`,
  };
}

/** One task in full: description, links, and its log (work entries, comments, status changes), newest first. */
export async function taskDetails(a: { id: string; limit?: number }) {
  const t = await taskById(a.id);
  const today = taskToday();
  const [logs, members, c] = await Promise.all([workEntries(t.id, Math.min(a.limit ?? 50, 300)), teamMembers(), t.clientId ? db.query.clients.findFirst({ where: eq(clients.id, t.clientId), columns: { name: true } }) : null]);
  const member = new Map(members.map((m) => [m.id, m]));
  const minutes = logs.reduce((n, l) => n + (l.kind === "work" || l.kind === "time" ? l.minutes : 0), 0);
  return {
    id: t.id, title: t.title, description: t.description, client: c?.name ?? "Internal (agency)", service: serviceLabel(t.service), type: t.type,
    status: statusLabel(t.status), priority: t.priority, due: t.dueDate, overdue: isOverdue(t, today), repeats: recurrenceLabel(t), target: t.target, endDate: t.endDate, workDate: t.workDate, assignee: t.assigneeId ? memberName(member.get(t.assigneeId)) : "Unassigned",
    estimateMinutes: t.estimateMinutes, minutesLogged: minutes, visibleInClientReport: t.clientVisible, links: taskLinks(t), createdAt: t.createdAt, completedAt: t.completedAt,
    log: logs.map((l) => ({ kind: l.kind, day: l.day, by: l.userId ? memberName(member.get(l.userId)) : "Hub", ...(l.outcome ? { outcome: outcomeLabel(l.outcome), count: (worked(l.outcome) && countLabel(l)) || undefined, reason: l.reason ?? undefined } : {}), note: l.note, links: l.links, minutes: l.minutes || undefined })),
    link: link(t.id),
  };
}

/** The team's work log: what each person worked on, for whom and for how long, in a date range (max 31 days). */
export async function workLogReport(a: { person?: string; client?: string; from?: string; to?: string; limit?: number }, w: Who) {
  const { workLogEntries } = await import("./work-log");
  const { shift } = await import("./dates");
  const today = taskToday(), to = day(a.to, "to") ?? today, from = day(a.from, "from") ?? to;
  if (from > to) throw new ToolError("from must be on or before to.");
  if (shift(from, 31) < to) throw new ToolError("Ask for 31 days or fewer at a time.");
  const c = a.client ? await resolveClient(a.client) : null;
  const userId = a.person ? await assignee(a.person, w) : undefined;
  if (userId === null) throw new ToolError("Name a team member, or leave person out for everyone.");
  const [rows, members] = await Promise.all([workLogEntries(from, to, { userId, clientId: c?.id }), teamMembers()]);
  const member = new Map(members.map((m) => [m.id, m]));
  const name = (id: string | null) => (id ? memberName(member.get(id)) : "Former member");
  const people = new Map<string, { minutes: number; days: Set<string> }>(), byClient = new Map<string, number>();
  for (const { e, clientName } of rows) {
    const p = people.get(name(e.userId)) ?? { minutes: 0, days: new Set<string>() };
    p.minutes += e.minutes; p.days.add(e.day); people.set(name(e.userId), p);
    byClient.set(clientName ?? "Internal", (byClient.get(clientName ?? "Internal") ?? 0) + e.minutes);
  }
  return {
    from, to, scope: c?.name ?? "All clients", totalMinutes: rows.reduce((n, r) => n + r.e.minutes, 0),
    people: [...people].map(([person, p]) => ({ person, minutes: p.minutes, daysLogged: p.days.size })).sort((x, y) => y.minutes - x.minutes),
    clients: [...byClient].map(([client, minutes]) => ({ client, minutes })).sort((x, y) => y.minutes - x.minutes),
    entries: rows.slice(0, Math.min(a.limit ?? 100, 500)).map(({ e, clientName, taskTitle }) => ({ day: e.day, person: name(e.userId), client: clientName ?? "Internal", service: serviceLabel(e.service), task: taskTitle ?? undefined, what: e.note, minutes: e.minutes, link: e.link ?? undefined })),
    note: "The work log is separate from tasks: people write down what they did and how long it took. Times are in minutes; days are IST.",
  };
}
