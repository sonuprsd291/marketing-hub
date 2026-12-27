import Link from "@/components/client-link";
import { and, desc, eq, ilike, inArray, isNull, or, type SQL } from "drizzle-orm";
import { BarChart3, ChevronDown, NotebookPen, Search } from "lucide-react";
import { db, tasks, clients } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { findClient, one, selectedClientId, type SP } from "@/lib/queries";
import { teamMembers, memberName, taskToday, taskClients, savedTaskTypes, doneIn } from "@/lib/tasks";
import { OPEN_STATUSES, TASK_SERVICES, dueFilterOf, matchesDue, serviceLabel, isOverdue, isRepeating, monthRange, recurrenceLabel, groupTasks, dueText } from "@/lib/task-rules";
import { shift } from "@/lib/dates";
import { PageHeader, Empty, Flash } from "@/components/ui";
import { PlanMonth } from "@/components/month-cycle-card";
import { Select } from "@/components/select";
import { Can } from "@/components/permissions";
import { AutoFilterForm } from "@/components/task-widgets";
import { TaskQuickAdd } from "@/components/task-quick-add";
import { TaskList, type ListTask } from "@/components/task-list";
import { createTask } from "./actions";

const UUID = /^[0-9a-f-]{36}$/i;

export default async function TasksPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const user = await requireUser();
  const client = await findClient(await selectedClientId(sp));
  // Two simple filters: when (the chips) and who. Old links put the person in `show`, so read it from there too.
  const rawShow = one(sp.show) ?? "";
  const rawWho = one(sp.who) ?? (["me", "none"].includes(rawShow) || UUID.test(rawShow) ? rawShow : "");
  const who = rawWho === "me" || rawWho === "none" || UUID.test(rawWho) ? rawWho : "";
  const due = dueFilterOf(rawShow);
  const show = due || (rawShow === "repeating" ? "repeating" : "all");
  const service = TASK_SERVICES.some((s) => s.key === one(sp.service)) ? one(sp.service)! : "";
  const q = (one(sp.q) ?? "").trim().slice(0, 100);
  const today = taskToday(), weekEnd = shift(today, 7);
  const month = monthRange(undefined, today.slice(0, 7));

  const params: Record<string, string> = { client: client?.id ?? "", ...(show !== "all" ? { show } : {}), ...(who ? { who } : {}), ...(service ? { service } : {}), ...(q ? { q } : {}) };
  const href = (over: Record<string, string>) => `/tasks?${new URLSearchParams(Object.entries({ ...params, ...over }).filter(([k, v]) => v || k === "client"))}`;
  const here = href({});

  const like = q ? `%${q.replace(/[%_\\]/g, "\\$&")}%` : "";
  const scope: (SQL | undefined)[] = [
    client ? eq(tasks.clientId, client.id) : undefined,
    who === "me" ? eq(tasks.assigneeId, user.userId) : who === "none" ? isNull(tasks.assigneeId) : who ? eq(tasks.assigneeId, who) : undefined,
    service ? eq(tasks.service, service) : undefined,
    q ? or(ilike(tasks.title, like), ilike(tasks.description, like)) : undefined,
  ];
  const [openRows, doneRows, members, clientList, savedTypes] = await Promise.all([
    db.select({ t: tasks, clientName: clients.name }).from(tasks).leftJoin(clients, eq(tasks.clientId, clients.id))
      .where(and(...scope, inArray(tasks.status, OPEN_STATUSES))).orderBy(desc(tasks.createdAt)).limit(1000),
    // "Completed this month" goes by the day the work was done, not the day it was closed.
    db.select({ t: tasks, clientName: clients.name }).from(tasks).leftJoin(clients, eq(tasks.clientId, clients.id))
      .where(and(...scope, doneIn(month))).orderBy(desc(tasks.completedAt)).limit(50),
    teamMembers(),
    taskClients(),
    savedTaskTypes(),
  ]);
  const people = members.filter((m) => m.active).map((m) => ({ id: m.id, name: memberName(m) }));
  const nameOf = new Map(members.map((m) => [m.id, m.id === user.userId ? "Me" : memberName(m)]));

  const count = { all: openRows.length, today: 0, overdue: 0, repeating: 0 };
  for (const { t } of openRows) {
    if (isOverdue(t, today)) count.overdue++; else if (t.dueDate === today) count.today++;
    if (isRepeating(t)) count.repeating++;
  }
  const shown = openRows.filter(({ t }) => (show === "repeating" ? isRepeating(t) : matchesDue(t, due, today, weekEnd)));
  const byId = new Map(shown.map((r) => [r.t.id, r]));
  const item = ({ t, clientName }: (typeof openRows)[number], done = false): ListTask => ({
    id: t.id, title: t.title, client: clientName, service: serviceLabel(t.service), priority: t.priority, status: t.status,
    due: done ? dueText(t.workDate ?? (t.completedAt ? t.completedAt.toISOString().slice(0, 10) : null), today) : dueText(t.dueDate, today),
    late: !done && isOverdue(t, today), assignee: t.assigneeId ? nameOf.get(t.assigneeId) ?? "Former member" : null,
    repeats: recurrenceLabel(t), done,
  });
  const sections = groupTasks(shown.map((r) => r.t), today).map((g) => ({ key: g.key, label: g.label, tasks: g.tasks.map((t) => item(byId.get(t.id)!)) }));
  const completed = show === "all" ? doneRows.map((r) => item(r, true)) : [];

  const chips = [
    { key: "all", label: "All", n: count.all },
    { key: "today", label: "Today", n: count.today },
    { key: "overdue", label: "Overdue", n: count.overdue },
    { key: "repeating", label: "Repeating", n: count.repeating },
  ];
  const others = people.filter((m) => m.id !== user.userId);
  const narrowed = !!who || !!service;
  const filtered = show !== "all" || narrowed || !!q;
  const reportHref = `/tasks/report?${new URLSearchParams({ client: client?.id ?? "" })}`;

  return <>
    <PageHeader title="Tasks" actions={<><Link href="/worklog" className="btn"><NotebookPen size={14} /> Work log</Link><Link href={reportHref} className="btn"><BarChart3 size={14} /> Work report</Link></>} />
    <Flash sp={sp} />

    <Can permission="edit_content">
      <section className="hub-card task-add mb-4" aria-label="Add a task">
        <TaskQuickAdd action={createTask} back={here} clients={clientList} members={people} clientId={client?.id} service={service} dueDate={due === "today" ? today : undefined} me={user.userId} autoFocus={one(sp.ok) === "Task added."} savedTypes={savedTypes} />
      </section>
    </Can>

    {client && <PlanMonth client={client} back={here} />}

    <div className="task-bar">
      <nav className="task-chips" aria-label="Show">
        {chips.map((c) => <Link key={c.key} href={href({ show: c.key === "all" ? "" : c.key })} aria-current={show === c.key ? "page" : undefined}
          className={`task-chip${show === c.key ? " is-active" : ""}${c.key === "overdue" && c.n ? " is-bad" : ""}`}>{c.label}<span>{c.n}</span></Link>)}
      </nav>
      <AutoFilterForm action="/tasks" className="task-find">
        <input type="hidden" name="client" value={client?.id ?? ""} />
        {show !== "all" && <input type="hidden" name="show" value={show} />}
        <label className="task-search"><Search size={14} aria-hidden="true" /><input name="q" defaultValue={q} placeholder="Search" aria-label="Search tasks" /></label>
        <details className="task-filter" open={narrowed || undefined}>
          <summary>Filter{narrowed ? ` (${[who, service].filter(Boolean).length})` : ""} <ChevronDown size={13} aria-hidden="true" /></summary>
          <div className="task-filter-body">
            <label className="block"><span className="label">Assigned to</span><Select name="who" className="input" defaultValue={who}>
              <option value="">Everyone</option><option value="me">Me</option><option value="none">No one</option>
              {others.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </Select></label>
            <label className="block"><span className="label">Service</span><Select name="service" className="input" defaultValue={service}><option value="">All services</option>{TASK_SERVICES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</Select></label>
          </div>
        </details>
        <button className="sr-only">Apply filters</button>
        {filtered && <Link href={`/tasks?${new URLSearchParams({ client: client?.id ?? "" })}`} className="task-clear">Clear</Link>}
      </AutoFilterForm>
    </div>

    <TaskList sections={sections} completed={completed} showClient={!client}
      empty={<div className="hub-card p-6"><Empty title={filtered ? "Nothing here" : "No tasks yet"}>{filtered ? "Clear the filter to see everything." : "Type a task above and press Add."}</Empty></div>} />
  </>;
}
