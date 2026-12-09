import Link from "@/components/client-link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { ArrowLeft, ChevronDown, ExternalLink, NotebookPen, Pencil, Repeat } from "lucide-react";
import { z } from "zod";
import { db, tasks, clients } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { one, type SP } from "@/lib/queries";
import { teamMembers, memberName, taskToday, taskClients, workEntries, savedTaskTypes } from "@/lib/tasks";
import { workLogForTask } from "@/lib/work-log";
import { serviceLabel, isOverdue, taskLinks, recurrenceLabel, isRepeating, worked, outcomeLabel, countLabel } from "@/lib/task-rules";
import { prettyDate } from "@/lib/dates";
import { PageHeader, Card, Badge, Flash } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { Can } from "@/components/permissions";
import { StatusSelect } from "@/components/task-widgets";
import { TaskForm, LinkList } from "@/components/task-form";
import { updateTask, setTaskStatus, deleteTask } from "../actions";

export default async function TaskPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const [{ id }, sp, user] = await Promise.all([params, searchParams, requireUser()]);
  if (!z.uuid().safeParse(id).success) notFound();
  const [row] = await db.select({ t: tasks, clientName: clients.name }).from(tasks).leftJoin(clients, eq(tasks.clientId, clients.id)).where(eq(tasks.id, id));
  if (!row) notFound();
  const { t, clientName } = row;
  const [logs, entries, members, clientList, savedTypes] = await Promise.all([workEntries(t.id), workLogForTask(t.id), teamMembers(), taskClients(), savedTaskTypes()]);
  const nameOf = new Map(members.map((m) => [m.id, memberName(m)]));
  const people = members.filter((m) => m.active || m.id === t.assigneeId).map((m) => ({ id: m.id, name: memberName(m) }));
  const here = `/tasks/${t.id}`;
  const today = taskToday();
  const repeating = isRepeating(t);
  // Older entries written on the task itself, before logging moved to the Work log. Read-only; automatic "done" turns are hidden.
  const earlier = logs.filter((l) => (l.kind === "work" || l.kind === "time" || l.kind === "comment") && (l.note || l.links?.length || l.reason));
  const history = logs.filter((l) => l.kind === "status" || l.kind === "created");
  const late = isOverdue(t, today);
  const links = taskLinks(t);
  const canEdit = hasPermission(user.role, "edit_content");
  const name = (id: string | null) => (id ? nameOf.get(id) ?? "Former member" : "Hub");

  const logCard = <Card id="work" title="Work log" actions={<Can permission="edit_content"><Link href={`/worklog?task=${t.id}`} className="btn btn-sm"><NotebookPen size={13} /> Add to Work log</Link></Can>}>
    {entries.length ? <ol className="task-log">{entries.map((e) => <li key={e.id} className="task-log-entry">
      <div className="task-log-day">{prettyDate(e.day)}</div>
      <div className="min-w-0 flex-1">
        <div className="text-xs text-slate-500"><strong className="text-slate-700">{name(e.userId)}</strong></div>
        <p className="mt-0.5 whitespace-pre-wrap text-sm text-slate-800">{e.note}</p>
        {e.link && <a href={e.link} target="_blank" rel="noreferrer" className="mt-1 inline-flex max-w-full items-center gap-1 text-xs text-indigo-600 hover:underline"><ExternalLink size={11} className="shrink-0" /><span className="truncate">{e.link.replace(/^https?:\/\/(www\.)?/, "")}</span></a>}
      </div>
    </li>)}</ol> : <p className="text-sm text-slate-500">Nothing in the Work log for this task yet. Your team writes what they did in the <Link href="/worklog" className="link">Work log</Link> and picks this task.</p>}
    {earlier.length > 0 && <details className="mt-4 border-t border-slate-100 pt-4 text-sm"><summary className="cursor-pointer text-xs text-slate-500">Earlier notes on this task ({earlier.length})</summary>
      <ol className="task-log mt-3">{earlier.map((l) => <li key={l.id} className="task-log-entry">
        <div className="task-log-day">{prettyDate(l.day)}</div>
        <div className="min-w-0 flex-1">
          <div className="text-xs text-slate-500"><strong className="text-slate-700">{name(l.userId)}</strong>{l.outcome && <> · {outcomeLabel(l.outcome)}{worked(l.outcome) && countLabel(l) ? ` ${countLabel(l)}` : ""}</>}</div>
          {l.reason && <p className="mt-0.5 text-sm text-slate-700"><span className="text-slate-500">Why:</span> {l.reason}</p>}
          {l.note && <p className="mt-0.5 whitespace-pre-wrap text-sm text-slate-800">{l.note}</p>}
          {l.links?.length > 0 && <ul className="mt-1 space-y-0.5">{l.links.map((x, i) => <li key={i}><a href={x.url} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-1 text-xs text-indigo-600 hover:underline"><ExternalLink size={11} className="shrink-0" /><span className="truncate">{x.label || x.url.replace(/^https?:\/\/(www\.)?/, "")}</span></a></li>)}</ul>}
        </div>
      </li>)}</ol>
    </details>}
  </Card>;

  const detailsCard = <Card title="Brief" padded={false}>
    <div className="space-y-2 p-5 text-sm text-slate-700 sm:p-6"><p className="whitespace-pre-wrap">{t.description || <span className="text-slate-400">No brief yet.</span>}</p><LinkList links={links} /></div>
    {canEdit && <details className="disclosure" open={one(sp.edit) === "1"}>
      <summary><span className="disclosure-icon"><Pencil size={15} /></span><span className="disclosure-text"><strong>Edit task</strong><small>Title, client, service, owner, due date, repeats, priority, brief and links</small></span><ChevronDown size={16} className="disclosure-chevron" aria-hidden="true" /></summary>
      <div className="disclosure-body"><TaskForm action={updateTask} back={`${here}?edit=1`} task={t} clients={clientList} members={people} me={user.userId} submit="Save changes" savedTypes={savedTypes} /></div>
    </details>}
  </Card>;

  return <>
    <Link href="/tasks" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-indigo-600"><ArrowLeft size={14} /> All tasks</Link>
    <PageHeader
      title={t.title}
      description={<span className="flex flex-wrap items-center gap-2">
        {t.clientId ? <Link href={`/clients/${t.clientId}`} className="font-medium text-slate-700 hover:text-indigo-600">{clientName}</Link> : <span>Internal</span>}
        <Badge tone="indigo">{serviceLabel(t.service)}</Badge>{t.type && <Badge>{t.type}</Badge>}
        {repeating && <Badge tone="blue"><Repeat size={11} className="mr-1 inline" aria-hidden="true" />{recurrenceLabel(t)}</Badge>}
        {t.target && <Badge>{repeating ? `Target ${t.target} a day` : `Target ${t.target}`}</Badge>}
        <span className={late ? "font-semibold text-rose-600" : ""}>{t.dueDate ? `${late ? "Overdue · " : repeating && t.dueDate !== today ? "Next " : "Due "}${t.dueDate === today ? "today" : prettyDate(t.dueDate)}` : "No due date"}</span>
        <span>· {t.assigneeId ? nameOf.get(t.assigneeId) : "Unassigned"}</span>
      </span>}
      actions={<StatusSelect id={t.id} status={t.status} back={here} action={setTaskStatus} />}
    />
    <Flash sp={sp} />
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="space-y-5">{detailsCard}{logCard}</div>
      <div className="space-y-5">
        <Card title="At a glance">
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-slate-500">Work log entries</dt><dd>{entries.length}</dd></div>
            {repeating && t.endDate && <div className="flex justify-between gap-3"><dt className="text-slate-500">Repeats until</dt><dd>{prettyDate(t.endDate)}</dd></div>}
            {!t.clientVisible && <div className="flex justify-between gap-3"><dt className="text-slate-500">In client report</dt><dd>No</dd></div>}
            <div className="flex justify-between gap-3"><dt className="text-slate-500">Created</dt><dd>{prettyDate(t.createdAt).split(",")[0]}{t.createdBy && <> by {nameOf.get(t.createdBy)}</>}</dd></div>
            {t.workDate && <div className="flex justify-between gap-3"><dt className="text-slate-500">Work date</dt><dd>{prettyDate(t.workDate)}</dd></div>}
            {t.completedAt && <div className="flex justify-between gap-3"><dt className="text-slate-500">Closed</dt><dd>{prettyDate(t.completedAt)}</dd></div>}
          </dl>
          {history.length > 0 && <details className="mt-4 text-xs text-slate-500"><summary className="cursor-pointer">History ({history.length})</summary><ul className="mt-2 space-y-1">{history.map((l) => <li key={l.id}>{prettyDate(l.createdAt)} · {l.note}{l.userId && <> · {nameOf.get(l.userId) ?? "Former member"}</>}</li>)}</ul></details>}
          <Can permission="delete_content"><form action={deleteTask} className="mt-4 border-t border-slate-100 pt-4"><input type="hidden" name="id" value={t.id} /><input type="hidden" name="back" value={here} /><SubmitButton className="btn-danger btn-sm" permission="delete_content" confirm="Delete this task? This can't be undone. Its Work log entries stay.">Delete task</SubmitButton></form></Can>
        </Card>
      </div>
    </div>
  </>;
}
