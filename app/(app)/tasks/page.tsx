import Link from "@/components/client-link";
import { and, desc, eq, gte, ilike, inArray, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { BarChart3, ChevronDown, Plus, SlidersHorizontal } from "lucide-react";
import { db, tasks, taskLogs, clients } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { findClient, one, selectedClientId, type SP } from "@/lib/queries";
import { teamMembers, memberName, taskToday, taskClients, workSnapshot } from "@/lib/tasks";
import { OPEN_STATUSES, TASK_SERVICES, DUE_FILTERS, dueFilterOf, taskLinks, serviceLabel, isOverdue, taskOrder, fmtMinutes, monthRange, recurrenceLabel } from "@/lib/task-rules";
import { shift, prettyDate } from "@/lib/dates";
import { PageHeader, Card, Table, Empty, Flash, Tabs } from "@/components/ui";
import { Select } from "@/components/select";
import { SubmitButton } from "@/components/client-widgets";
import { Can } from "@/components/permissions";
import { StatusSelect, AutoFilterForm, RepeatField } from "@/components/task-widgets";
import { TaskForm } from "@/components/task-form";
import { ClientOptions, BusinessName } from "@/components/client-options";
import { TaskBoard, BOARD_COLUMNS, type BoardTask } from "@/components/task-board";
import { createTask, setTaskStatus } from "./actions";

export default async function TasksPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const user = await requireUser();
  const client = await findClient(await selectedClientId(sp));
  const view = one(sp.view) === "list" ? "list" : "board";
  // One "Show" filter: everything, mine, unassigned, a due window, repeating work, or one teammate.
  const show = one(sp.show) ?? "all";
  const due = dueFilterOf(show);
  const service = TASK_SERVICES.some((s) => s.key === one(sp.service)) ? one(sp.service)! : "";
  const q = (one(sp.q) ?? "").trim().slice(0, 100);
  const today = taskToday(), weekEnd = shift(today, 7);
  const month = monthRange(undefined, today.slice(0, 7));
  const monthStart = new Date(`${month.start}T00:00:00+05:30`);

  const params: Record<string, string> = { client: client?.id ?? "", view, ...(show !== "all" ? { show } : {}), ...(service ? { service } : {}), ...(q ? { q } : {}) };
  const href = (over: Record<string, string>) => `/tasks?${new URLSearchParams(Object.entries({ ...params, ...over }).filter(([k, v]) => v || k === "client"))}`;
  const here = href({});
  const filtered = show !== "all" || !!service || !!q;

  const scope: (SQL | undefined)[] = [
    client ? eq(tasks.clientId, client.id) : undefined,
    show === "me" ? eq(tasks.assigneeId, user.userId) : show === "none" ? isNull(tasks.assigneeId) : /^[0-9a-f-]{36}$/i.test(show) ? eq(tasks.assigneeId, show) : undefined,
    show === "repeating" ? sql`${tasks.recurrence} <> 'none'` : undefined,
    service ? eq(tasks.service, service) : undefined,
    q ? or(ilike(tasks.title, `%${q.replace(/[%_\\]/g, "\\$&")}%`), ilike(tasks.description, `%${q.replace(/[%_\\]/g, "\\$&")}%`)) : undefined,
  ];
  const dueWhere = due === "overdue" ? lt(tasks.dueDate, today) : due === "today" ? eq(tasks.dueDate, today) : due === "week" ? sql`${tasks.dueDate} between ${today} and ${weekEnd}` : due === "nodate" ? isNull(tasks.dueDate) : undefined;
  const doneThisMonth = and(eq(tasks.status, "done"), gte(tasks.completedAt, monthStart));
  const [rows, members, clientList, [stats], [hours]] = await Promise.all([
    db.select({ t: tasks, clientName: clients.name, clientGroup: clients.clientGroup }).from(tasks).leftJoin(clients, eq(tasks.clientId, clients.id))
      .where(and(...scope, dueWhere, view === "board" ? or(inArray(tasks.status, OPEN_STATUSES), doneThisMonth) : inArray(tasks.status, OPEN_STATUSES)))
      .orderBy(desc(tasks.completedAt), desc(tasks.createdAt)).limit(500),
    teamMembers(),
    taskClients(),
    db.select({
      open: sql<number>`count(*) filter (where ${inArray(tasks.status, OPEN_STATUSES)})::int`,
      overdue: sql<number>`count(*) filter (where ${inArray(tasks.status, OPEN_STATUSES)} and ${lt(tasks.dueDate, today)})::int`,
      done: sql<number>`count(*) filter (where ${tasks.status}='done' and ${gte(tasks.completedAt, monthStart)})::int`,
    }).from(tasks).where(and(...scope)),
    db.select({ m: sql<number>`coalesce(sum(${taskLogs.minutes}),0)::int` }).from(taskLogs).innerJoin(tasks, eq(taskLogs.taskId, tasks.id))
      .where(and(...scope, inArray(taskLogs.kind, ["time", "work"]), gte(taskLogs.day, month.start))),
  ]);
  const people = members.filter((m) => m.active).map((m) => ({ id: m.id, name: memberName(m) }));
  const nameOf = new Map(members.map((m) => [m.id, memberName(m)]));
  const open = rows.filter((r) => r.t.status !== "done").sort((a, b) => taskOrder(a.t, b.t));
  const finished = rows.filter((r) => r.t.status === "done").slice(0, 30);
  const snap = view === "board" ? await workSnapshot(open.map((r) => r.t.id), today) : new Map();
  const reportHref = `/tasks/report?${new URLSearchParams({ client: client?.id ?? "" })}`;

  const boardTasks: BoardTask[] = [...open, ...finished].map(({ t, clientName }) => {
    const late = isOverdue(t, today), s = snap.get(t.id), repeats = recurrenceLabel(t);
    return {
      id: t.id, title: t.title, client: clientName, service: serviceLabel(t.service), priority: t.priority, status: t.status,
      due: t.dueDate, late, assignee: t.assigneeId ? nameOf.get(t.assigneeId) ?? "Former member" : "Unassigned",
      dueLabel: t.status === "done" ? `Done ${prettyDate(t.completedAt).split(",")[0]}` : t.dueDate ? `${late ? "Overdue · " : repeats && t.dueDate !== today ? "Next " : "Due "}${t.dueDate === today ? "today" : prettyDate(t.dueDate)}` : "No due date",
      repeats, loggedToday: !!s?.loggedToday, daysThisMonth: s?.daysThisMonth ?? 0, hasLink: taskLinks(t).length > 0 || !!s?.hasLink,
    };
  });

  return <>
    <PageHeader title="Tasks" actions={<Link href={reportHref} className="btn"><BarChart3 size={14} /> Work report</Link>} />
    <Flash sp={sp} />

    <Can permission="edit_content">
      <section className="hub-card task-add mb-5" aria-label="Add a task">
        <form action={createTask} className="task-quick">
          <input type="hidden" name="back" value={here} /><input type="hidden" name="assigneeId" value={user.userId} />
          <label className="block"><span className="label">New task</span><input name="title" required maxLength={200} className="input" placeholder="e.g. Link building, Design 6 Diwali posts" autoComplete="off" autoFocus={one(sp.ok) === "Task added."} /></label>
          <label className="block"><span className="label">Client</span><Select name="clientId" className="input" defaultValue={client?.id ?? ""} searchable><option value="">Internal</option><ClientOptions options={clientList} /></Select></label>
          <label className="block"><span className="label">Service</span><Select name="service" className="input" defaultValue={service || "seo"}>{TASK_SERVICES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</Select></label>
          <label className="block"><span className="label">Due</span><input type="date" name="dueDate" className="input" defaultValue={due === "today" ? today : ""} /></label>
          <RepeatField />
          <SubmitButton className="btn-primary h-[42px]" pendingText="Adding…"><Plus size={14} /> Add</SubmitButton>
        </form>
        <details className="disclosure">
          <summary><span className="disclosure-icon"><SlidersHorizontal size={15} /></span><span className="disclosure-text"><strong>More options</strong><small>Assign to someone else, brief, priority, time estimate, links</small></span><ChevronDown size={16} className="disclosure-chevron" aria-hidden="true" /></summary>
          <div className="disclosure-body"><TaskForm action={createTask} back={here} clients={clientList} members={people} clientId={client?.id} me={user.userId} submit="Add task" /></div>
        </details>
      </section>
    </Can>

    <div className="task-toolbar mb-4">
      <AutoFilterForm action="/tasks" className="task-filters flex flex-wrap items-end gap-2">
        <input type="hidden" name="client" value={client?.id ?? ""} /><input type="hidden" name="view" value={view} />
        <label className="block min-w-44"><span className="label">Show</span><Select name="show" className="input" defaultValue={show}>
          <option value="all">Everything</option><option value="me">My tasks</option><option value="none">Unassigned</option>
          {DUE_FILTERS.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
          <option value="repeating">Repeating work</option>
          {people.filter((m) => m.id !== user.userId).length > 0 && <optgroup label="By teammate">{people.filter((m) => m.id !== user.userId).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</optgroup>}
        </Select></label>
        <label className="block min-w-40"><span className="label">Service</span><Select name="service" className="input" defaultValue={service}><option value="">All services</option>{TASK_SERVICES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</Select></label>
        <label className="block min-w-48 flex-1"><span className="label">Search</span><input name="q" className="input" defaultValue={q} placeholder="Find a task" /></label>
        <button className="sr-only">Apply filters</button>
        {filtered && <Link href={`/tasks?${new URLSearchParams({ client: client?.id ?? "", view })}`} className="btn">Clear</Link>}
      </AutoFilterForm>
      <p className="task-summary">
        <Link href={href({ show: "" })}><strong>{stats.open}</strong> open</Link>
        <Link href={href({ show: "overdue" })} className={stats.overdue ? "is-bad" : ""}><strong>{stats.overdue}</strong> overdue</Link>
        <Link href={reportHref} className="is-good"><strong>{stats.done}</strong> done in {month.label.split(" ")[0]}</Link>
        <Link href={reportHref}><strong>{fmtMinutes(hours.m)}</strong> logged</Link>
      </p>
    </div>

    <Tabs active={view} items={[
      { key: "board", label: "Board", href: href({ view: "board" }) },
      { key: "list", label: "List", href: href({ view: "list" }) },
    ]} />

    {view === "board" ? (
      boardTasks.length
        ? <TaskBoard columns={BOARD_COLUMNS} tasks={boardTasks} back={here} today={today} showClient={!client} />
        : <Card><Empty title={filtered ? "No tasks match" : "No tasks yet"}>{filtered ? "Clear the filter to see everything." : "Type a task above and press Add. Set Repeats for daily work like link building."}</Empty></Card>
    ) : (
      <Card padded={false}>
        {open.length ? (
          <Table head={["Task", ...(client ? [] : ["Client"]), "Service", "Assigned to", "Due", "Repeats", "Status"]}>
            {open.map(({ t, clientName, clientGroup }) => {
              const late = isOverdue(t, today);
              return <tr key={t.id}>
                <td><Link href={`/tasks/${t.id}`} className="font-medium hover:text-indigo-600">{t.title}</Link></td>
                {!client && <td className="whitespace-nowrap">{clientName ? <BusinessName name={clientName} client={clientGroup} /> : "Internal"}</td>}
                <td className="whitespace-nowrap text-xs">{serviceLabel(t.service)}</td>
                <td className="whitespace-nowrap text-xs">{t.assigneeId ? nameOf.get(t.assigneeId) : "Unassigned"}</td>
                <td className={`whitespace-nowrap text-xs ${late ? "font-semibold text-rose-600" : "text-slate-500"}`}>{t.dueDate ? (t.dueDate === today ? "Today" : prettyDate(t.dueDate)) : "—"}</td>
                <td className="whitespace-nowrap text-xs text-slate-500">{recurrenceLabel(t) ?? "—"}</td>
                <td><StatusSelect id={t.id} status={t.status} back={here} action={setTaskStatus} /></td>
              </tr>;
            })}
          </Table>
        ) : <div className="p-6"><Empty title={filtered ? "No open tasks match" : "No open tasks"}>{filtered ? "Clear the filter to see everything." : "Add a task above."}</Empty></div>}
      </Card>
    )}
  </>;
}
