import Link from "@/components/client-link";
import { and, desc, eq, gte, ilike, inArray, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { CalendarClock, ChevronDown, ListChecks, BarChart3, Plus } from "lucide-react";
import { db, tasks, taskLogs, clients } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { findClient, one, selectedClientId, type SP } from "@/lib/queries";
import { teamMembers, memberName, taskToday, taskClients } from "@/lib/tasks";
import { OPEN_STATUSES, TASK_STATUSES, TASK_SERVICES, TASK_PACKS, DUE_FILTERS, dueFilterOf, taskLinks, serviceLabel, statusLabel, isOverdue, taskOrder, fmtMinutes, monthRange } from "@/lib/task-rules";
import { shift, prettyDate } from "@/lib/dates";
import { PageHeader, Stat, Card, Badge, Table, Empty, Flash, Tabs } from "@/components/ui";
import { Select } from "@/components/select";
import { SubmitButton } from "@/components/client-widgets";
import { Can } from "@/components/permissions";
import { StatusSelect, NextStepButton, AutoFilterForm } from "@/components/task-widgets";
import { TaskForm } from "@/components/task-form";
import { createTask, setTaskStatus, addTaskPack } from "./actions";
import type { Task } from "@/lib/db";

const PRIORITY_TONE = { urgent: "red", high: "amber", normal: "gray", low: "gray" } as const;
const BOARD = TASK_STATUSES.filter((s) => s.open);

export default async function TasksPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const user = await requireUser();
  const client = await findClient(await selectedClientId(sp));
  const view = (["board", "list", "done"] as const).find((v) => v === one(sp.view)) ?? "board";
  const who = one(sp.who) ?? "all";
  const service = TASK_SERVICES.some((s) => s.key === one(sp.service)) ? one(sp.service)! : "";
  const q = (one(sp.q) ?? "").trim().slice(0, 100);
  const today = taskToday(), weekEnd = shift(today, 7);
  const due = view === "done" ? "" : dueFilterOf(one(sp.due));
  const month = monthRange(undefined, today.slice(0, 7));

  const params: Record<string, string> = { client: client?.id ?? "", view, ...(who !== "all" ? { who } : {}), ...(service ? { service } : {}), ...(q ? { q } : {}), ...(due ? { due } : {}) };
  const href = (over: Record<string, string>) => `/tasks?${new URLSearchParams(Object.entries({ ...params, ...over }).filter(([k, v]) => v || k === "client"))}`;
  const here = href({});
  /** Toggle one filter on/off while keeping the rest. */
  const toggle = (key: string, value: string) => { const next = { ...params }; if (next[key] === value) delete next[key]; else next[key] = value; return `/tasks?${new URLSearchParams(next)}`; };
  const filtered = who !== "all" || !!service || !!q || !!due;

  const scope: (SQL | undefined)[] = [
    client ? eq(tasks.clientId, client.id) : undefined,
    who === "me" ? eq(tasks.assigneeId, user.userId) : who === "none" ? isNull(tasks.assigneeId) : /^[0-9a-f-]{36}$/i.test(who) ? eq(tasks.assigneeId, who) : undefined,
    service ? eq(tasks.service, service) : undefined,
    q ? or(ilike(tasks.title, `%${q.replace(/[%_\\]/g, "\\$&")}%`), ilike(tasks.description, `%${q.replace(/[%_\\]/g, "\\$&")}%`)) : undefined,
  ];
  const monthStart = new Date(`${month.start}T00:00:00+05:30`);
  const [rows, members, clientList, [stats], [hours]] = await Promise.all([
    db.select({ t: tasks, clientName: clients.name }).from(tasks).leftJoin(clients, eq(tasks.clientId, clients.id))
      .where(and(...scope, due === "overdue" ? lt(tasks.dueDate, today) : due === "today" ? eq(tasks.dueDate, today) : due === "week" ? sql`${tasks.dueDate} between ${today} and ${weekEnd}` : due === "nodate" ? isNull(tasks.dueDate) : undefined, view === "done" ? and(eq(tasks.status, "done"), gte(tasks.completedAt, monthStart)) : inArray(tasks.status, OPEN_STATUSES)))
      .orderBy(desc(tasks.completedAt), desc(tasks.createdAt)).limit(500),
    teamMembers(),
    taskClients(),
    db.select({
      open: sql<number>`count(*) filter (where ${inArray(tasks.status, OPEN_STATUSES)})::int`,
      overdue: sql<number>`count(*) filter (where ${inArray(tasks.status, OPEN_STATUSES)} and ${lt(tasks.dueDate, today)})::int`,
      week: sql<number>`count(*) filter (where ${inArray(tasks.status, OPEN_STATUSES)} and ${tasks.dueDate} between ${today} and ${weekEnd})::int`,
      today: sql<number>`count(*) filter (where ${inArray(tasks.status, OPEN_STATUSES)} and ${tasks.dueDate} = ${today})::int`,
      nodate: sql<number>`count(*) filter (where ${inArray(tasks.status, OPEN_STATUSES)} and ${tasks.dueDate} is null)::int`,
      mine: sql<number>`count(*) filter (where ${inArray(tasks.status, OPEN_STATUSES)} and ${tasks.assigneeId} = ${user.userId})::int`,
      unassigned: sql<number>`count(*) filter (where ${inArray(tasks.status, OPEN_STATUSES)} and ${tasks.assigneeId} is null)::int`,
      done: sql<number>`count(*) filter (where ${tasks.status}='done' and ${gte(tasks.completedAt, monthStart)})::int`,
    }).from(tasks).where(and(...scope)),
    db.select({ m: sql<number>`coalesce(sum(${taskLogs.minutes}),0)::int` }).from(taskLogs).innerJoin(tasks, eq(taskLogs.taskId, tasks.id))
      .where(and(...scope, eq(taskLogs.kind, "time"), gte(taskLogs.day, month.start))),
  ]);
  const people = members.filter((m) => m.active).map((m) => ({ id: m.id, name: memberName(m) }));
  const nameOf = new Map(members.map((m) => [m.id, memberName(m)]));
  const list = view === "done" ? rows : [...rows].sort((a, b) => taskOrder(a.t, b.t));

  const card = ({ t, clientName }: { t: Task; clientName: string | null }) => {
    const late = isOverdue(t, today);
    return <article key={t.id} className={`task-card${late ? " is-late" : ""}`}>
      <Link href={`/tasks/${t.id}`} className="block font-medium text-slate-900 hover:text-indigo-600">{t.title}</Link>
      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
        {!client && <span className="font-medium text-slate-700">{clientName ?? "Internal"}</span>}
        <Badge tone="indigo">{serviceLabel(t.service)}</Badge>
        {t.priority !== "normal" && <Badge tone={PRIORITY_TONE[t.priority as keyof typeof PRIORITY_TONE] ?? "gray"}>{t.priority}</Badge>}
        {t.recurrence !== "none" && <Badge tone="blue">{t.recurrence}</Badge>}
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 text-xs">
        <span className={late ? "font-semibold text-rose-600" : "text-slate-500"}>{t.dueDate ? `${late ? "Overdue · " : "Due "}${prettyDate(t.dueDate)}` : "No due date"}</span>
        <span className="truncate text-slate-500">{t.assigneeId ? nameOf.get(t.assigneeId) : "Unassigned"}</span>
      </div>
      <div className="task-card-actions">
        <NextStepButton id={t.id} status={t.status} back={here} action={setTaskStatus} deliverableUrl={taskLinks(t)[0]?.url} />
        <StatusSelect id={t.id} status={t.status} back={here} action={setTaskStatus} />
      </div>
    </article>;
  };

  return <>
    <PageHeader
      title="Tasks"
      description={`All work the team does${client ? ` for ${client.name}` : " for every client"}: assign it, track progress and log time. Finished work feeds the monthly work report and the client's report.`}
      actions={<Link href={`/tasks/report?${new URLSearchParams({ client: client?.id ?? "" })}`} className="btn"><BarChart3 size={14} /> Monthly work report</Link>}
    />
    <Flash sp={sp} />
    <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {([
        ["Open", stats.open, "", href({ view: view === "done" ? "board" : view, due: "" }), view !== "done" && !due],
        ["Overdue", stats.overdue, stats.overdue ? "text-rose-600" : "", href({ view: "list", due: "overdue" }), due === "overdue"],
        ["Due in 7 days", stats.week, "", href({ view: "list", due: "week" }), due === "week"],
        [`Done in ${month.label.split(" ")[0]}`, stats.done, "text-emerald-600", href({ view: "done", due: "" }), view === "done"],
        [`Time logged in ${month.label.split(" ")[0]}`, fmtMinutes(hours.m), "", `/tasks/report?${new URLSearchParams({ client: client?.id ?? "" })}`, false],
      ] as const).map(([label, value, tone, link, active]) => <Stat key={label} label={label} value={<span className={tone}>{value}</span>} href={link} active={active} />)}
    </div>

    <Can permission="edit_content">
      <section className="hub-card task-add mb-5" aria-label="Add tasks">
        <form action={createTask} className="task-quick">
          <input type="hidden" name="back" value={here} /><input type="hidden" name="clientVisible" value="on" />
          <label className="block"><span className="label">New task</span><input name="title" required maxLength={200} className="input" placeholder="e.g. Design 6 Diwali posts" autoComplete="off" autoFocus={one(sp.ok) === "Task added."} /></label>
          <label className="block"><span className="label">Client</span><Select name="clientId" className="input" defaultValue={client?.id ?? ""} searchable><option value="">Internal (no client)</option>{clientList.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></label>
          <label className="block"><span className="label">Service</span><Select name="service" className="input" defaultValue={service || "seo"}>{TASK_SERVICES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</Select></label>
          <label className="block"><span className="label">Assigned to</span><Select name="assigneeId" className="input" defaultValue={/^[0-9a-f-]{36}$/i.test(who) ? who : who === "none" ? "" : user.userId} searchable><option value="">Unassigned</option>{people.map((m) => <option key={m.id} value={m.id}>{m.name}{m.id === user.userId ? " (me)" : ""}</option>)}</Select></label>
          <label className="block"><span className="label">Due</span><input type="date" name="dueDate" className="input" defaultValue={due === "today" ? today : ""} /></label>
          <SubmitButton className="btn-primary h-[42px]" pendingText="Adding…"><Plus size={14} /> Add</SubmitButton>
        </form>
      <details className="disclosure">
        <summary><span className="disclosure-icon"><ListChecks size={15} /></span><span className="disclosure-text"><strong>Add with full details</strong><small>Brief, priority, time estimate, repeats and deliverable link</small></span><ChevronDown size={16} className="disclosure-chevron" aria-hidden="true" /></summary>
        <div className="disclosure-body"><TaskForm action={createTask} back={here} clients={clientList} members={people} clientId={client?.id} me={user.userId} submit="Add task" /></div>
      </details>
      <details className="disclosure">
        <summary><span className="disclosure-icon"><CalendarClock size={15} /></span><span className="disclosure-text"><strong>Plan a month from a template</strong><small>Add a full month of standard retainer work for a client in one go</small></span><ChevronDown size={16} className="disclosure-chevron" aria-hidden="true" /></summary>
        <form action={addTaskPack} className="disclosure-body grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <input type="hidden" name="back" value={here} />
          <label className="block"><span className="label">Client</span><Select name="clientId" className="input" defaultValue={client?.id ?? ""} searchable required><option value="">Choose a client</option>{clientList.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></label>
          <label className="block"><span className="label">Template</span><Select name="pack" className="input">{TASK_PACKS.map((p) => <option key={p.key} value={p.key}>{p.label} ({p.items.length})</option>)}</Select></label>
          <label className="block"><span className="label">Month</span><input type="month" name="month" className="input" defaultValue={month.month} required /></label>
          <label className="block"><span className="label">Assign all to</span><Select name="assigneeId" className="input" defaultValue=""><option value="">Unassigned</option>{people.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select></label>
          <ul className="text-xs text-slate-500 sm:col-span-2 lg:col-span-4">{TASK_PACKS.map((p) => <li key={p.key}><strong className="text-slate-700">{p.label}:</strong> {p.description}</li>)}</ul>
          <div><SubmitButton className="btn-primary" pendingText="Adding…">Add tasks</SubmitButton></div>
        </form>
      </details>
      </section>
    </Can>

    <div className="task-chips mb-3 flex flex-wrap gap-2" aria-label="Quick filters">
      {([
        ["who", "me", "My tasks", stats.mine], ["who", "none", "Unassigned", stats.unassigned],
        ...(view === "done" ? [] : DUE_FILTERS.map((d) => ["due", d.key, d.label, ({ overdue: stats.overdue, today: stats.today, week: stats.week, nodate: stats.nodate } as Record<string, number>)[d.key]] as const)),
      ] as const).map(([key, value, label, count]) => {
        const on = params[key] === value;
        return <Link key={`${key}-${value}`} href={toggle(key, value)} className={`task-chip${on ? " is-active" : ""}`} aria-pressed={on}>{label}<span className="count">{count}</span></Link>;
      })}
    </div>

    <AutoFilterForm action="/tasks" className="task-filters mb-4 flex flex-wrap items-end gap-2">
      <input type="hidden" name="client" value={client?.id ?? ""} /><input type="hidden" name="view" value={view} />{due && <input type="hidden" name="due" value={due} />}
      <label className="block min-w-40"><span className="label">Assigned to</span><Select name="who" className="input" defaultValue={who}><option value="all">Everyone</option><option value="me">My tasks</option><option value="none">Unassigned</option>{people.filter((m) => m.id !== user.userId).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select></label>
      <label className="block min-w-40"><span className="label">Service</span><Select name="service" className="input" defaultValue={service}><option value="">All services</option>{TASK_SERVICES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</Select></label>
      <label className="block min-w-48 flex-1"><span className="label">Search</span><input name="q" className="input" defaultValue={q} placeholder="Task or brief text" /></label>
      <button className="sr-only">Apply filters</button>
      {filtered && <Link href={`/tasks?${new URLSearchParams({ client: client?.id ?? "", view })}`} className="btn">Clear filters</Link>}
    </AutoFilterForm>

    <Tabs active={view} items={[
      { key: "board", label: "Board", href: href({ view: "board" }) },
      { key: "list", label: "List", href: href({ view: "list" }) },
      { key: "done", label: `Done this month`, href: href({ view: "done" }) },
    ]} />

    {view === "board" && !list.length ? (
      <Card><Empty title={filtered ? "No open tasks match these filters" : "No open tasks"}>{filtered ? "Clear the filters to see everything." : "Type a task in the box above and press Add, or add a month of standard work from a template."}</Empty></Card>
    ) : view === "board" ? (
      <div className="task-board">
        {BOARD.map((s) => {
          const items = list.filter((r) => r.t.status === s.key);
          return <section key={s.key} className="task-column" aria-label={s.label}>
            <h2 className="mb-2 flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">{s.label}<span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">{items.length}</span></h2>
            <div className="space-y-2">{items.length ? items.map(card) : <p className="rounded-xl border border-dashed border-slate-200 p-3 text-center text-xs text-slate-400">Nothing here</p>}</div>
          </section>;
        })}
      </div>
    ) : (
      <Card padded={false}>
        {list.length ? (
          <Table head={["Task", ...(client ? [] : ["Client"]), "Service", "Assigned to", view === "done" ? "Done on" : "Due", "Status"]}>
            {list.map(({ t, clientName }) => {
              const late = isOverdue(t, today);
              return <tr key={t.id}>
                <td><Link href={`/tasks/${t.id}`} className="font-medium hover:text-indigo-600">{t.title}</Link>{t.type && <div className="text-xs text-slate-400">{t.type}</div>}</td>
                {!client && <td className="whitespace-nowrap">{clientName ?? "Internal"}</td>}
                <td className="whitespace-nowrap text-xs">{serviceLabel(t.service)}</td>
                <td className="whitespace-nowrap text-xs">{t.assigneeId ? nameOf.get(t.assigneeId) : "Unassigned"}</td>
                <td className={`whitespace-nowrap text-xs ${late ? "font-semibold text-rose-600" : "text-slate-500"}`}>{view === "done" ? prettyDate(t.completedAt) : t.dueDate ? prettyDate(t.dueDate) : "—"}</td>
                <td>{view === "done" ? <Badge tone="green">{statusLabel(t.status)}</Badge> : <div className="flex min-w-56 items-center gap-1.5"><StatusSelect id={t.id} status={t.status} back={here} action={setTaskStatus} /><NextStepButton id={t.id} status={t.status} back={here} action={setTaskStatus} deliverableUrl={taskLinks(t)[0]?.url} /></div>}</td>
              </tr>;
            })}
          </Table>
        ) : <div className="p-6"><Empty title={view === "done" ? "Nothing finished yet this month" : filtered ? "No open tasks match these filters" : "No open tasks here"}>{filtered ? "Clear the filters to see everything." : "Add a task above, or add a month of standard work from a template."}</Empty></div>}
      </Card>
    )}
  </>;
}
