import Link from "@/components/client-link";
import { notFound } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { z } from "zod";
import { db, tasks, taskLogs, clients } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { type SP } from "@/lib/queries";
import { teamMembers, memberName, taskToday, taskClients } from "@/lib/tasks";
import { serviceLabel, isOverdue, fmtMinutes } from "@/lib/task-rules";
import { prettyDate } from "@/lib/dates";
import { PageHeader, Card, Badge, Flash } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { Can } from "@/components/permissions";
import { StatusSelect } from "@/components/task-widgets";
import { TaskForm } from "@/components/task-form";
import { updateTask, setTaskStatus, logTime, addComment, deleteLog, deleteTask } from "../actions";

export default async function TaskPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const [{ id }, sp, user] = await Promise.all([params, searchParams, requireUser()]);
  if (!z.uuid().safeParse(id).success) notFound();
  const [row] = await db.select({ t: tasks, clientName: clients.name }).from(tasks).leftJoin(clients, eq(tasks.clientId, clients.id)).where(eq(tasks.id, id));
  if (!row) notFound();
  const { t, clientName } = row;
  const [logs, members, clientList] = await Promise.all([
    db.select().from(taskLogs).where(eq(taskLogs.taskId, t.id)).orderBy(desc(taskLogs.createdAt)).limit(300),
    teamMembers(), taskClients(),
  ]);
  const nameOf = new Map(members.map((m) => [m.id, memberName(m)]));
  const people = members.filter((m) => m.active || m.id === t.assigneeId).map((m) => ({ id: m.id, name: memberName(m) }));
  const here = `/tasks/${t.id}`;
  const today = taskToday();
  const spent = logs.filter((l) => l.kind === "time").reduce((n, l) => n + l.minutes, 0);
  const late = isOverdue(t, today);
  const admin = hasPermission(user.role, "manage_team");

  return <>
    <Link href="/tasks" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-indigo-600"><ArrowLeft size={14} /> All tasks</Link>
    <PageHeader
      title={t.title}
      description={<span className="flex flex-wrap items-center gap-2">
        {t.clientId ? <Link href={`/clients/${t.clientId}`} className="font-medium text-slate-700 hover:text-indigo-600">{clientName}</Link> : <span>Internal</span>}
        <Badge tone="indigo">{serviceLabel(t.service)}</Badge>{t.type && <Badge>{t.type}</Badge>}
        <span className={late ? "font-semibold text-rose-600" : ""}>{t.dueDate ? `${late ? "Overdue · due" : "Due"} ${prettyDate(t.dueDate)}` : "No due date"}</span>
        <span>· {t.assigneeId ? nameOf.get(t.assigneeId) : "Unassigned"}</span>
      </span>}
      actions={<StatusSelect id={t.id} status={t.status} back={here} action={setTaskStatus} />}
    />
    <Flash sp={sp} />
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-5">
        <Card title="Details">
          <Can permission="edit_content"><TaskForm action={updateTask} back={here} task={t} clients={clientList} members={people} me={user.userId} submit="Save changes" /></Can>
          {!hasPermission(user.role, "edit_content") && <div className="space-y-2 text-sm text-slate-700"><p className="whitespace-pre-wrap">{t.description || "No details."}</p>{t.deliverableUrl && <a href={t.deliverableUrl} target="_blank" rel="noreferrer" className="text-indigo-600">Deliverable</a>}</div>}
        </Card>
        <Card title="Activity">
          <Can permission="edit_content">
            <form action={addComment} className="mb-4 space-y-2">
              <input type="hidden" name="id" value={t.id} /><input type="hidden" name="back" value={here} />
              <textarea name="note" rows={2} maxLength={5000} required className="input" placeholder="Add an update, question or note for the team…" />
              <SubmitButton className="btn btn-sm" pendingText="Posting…">Add comment</SubmitButton>
            </form>
          </Can>
          {logs.length ? <ol className="space-y-3">{logs.map((l) => <li key={l.id} className="flex gap-3 text-sm">
            <span className={`mt-1.5 size-2 shrink-0 rounded-full ${l.kind === "time" ? "bg-emerald-500" : l.kind === "comment" ? "bg-indigo-500" : "bg-slate-300"}`} />
            <div className="min-w-0 flex-1">
              <div className="text-xs text-slate-500"><strong className="text-slate-700">{l.userId ? nameOf.get(l.userId) ?? "Former member" : "System"}</strong> · {prettyDate(l.createdAt)}{l.kind === "time" && <> · <span className="font-semibold text-emerald-700">{fmtMinutes(l.minutes)}</span> on {prettyDate(l.day)}</>}</div>
              {l.note && <p className={l.kind === "comment" ? "mt-0.5 whitespace-pre-wrap text-slate-800" : "mt-0.5 text-slate-600"}>{l.note}</p>}
            </div>
            {(l.kind === "time" || l.kind === "comment") && (l.userId === user.userId || admin) && <form action={deleteLog}><input type="hidden" name="logId" value={l.id} /><input type="hidden" name="back" value={here} /><SubmitButton className="text-xs text-slate-400 hover:text-rose-600" confirm="Remove this entry?">Remove</SubmitButton></form>}
          </li>)}</ol> : <p className="text-sm text-slate-500">No activity yet.</p>}
        </Card>
      </div>
      <div className="space-y-5">
        <Card title="Time">
          <div className="mb-4 flex items-end justify-between"><div><div className="text-2xl font-semibold text-slate-900">{fmtMinutes(spent)}</div><div className="text-xs text-slate-500">{t.estimateMinutes ? `of ${fmtMinutes(t.estimateMinutes)} estimated` : "logged so far"}</div></div>
            {t.estimateMinutes ? <div className={`text-xs font-semibold ${spent > t.estimateMinutes ? "text-rose-600" : "text-emerald-600"}`}>{Math.round((spent / t.estimateMinutes) * 100)}%</div> : null}</div>
          <Can permission="edit_content">
            <form action={logTime} className="space-y-3">
              <input type="hidden" name="id" value={t.id} /><input type="hidden" name="back" value={here} />
              <div className="grid grid-cols-2 gap-2">
                <label className="block"><span className="label">Time spent</span><input name="time" required className="input" placeholder="1h 30m" /></label>
                <label className="block"><span className="label">Day</span><input type="date" name="day" max={today} defaultValue={today} className="input" /></label>
              </div>
              <input name="note" maxLength={1000} className="input" placeholder="What you did (optional)" />
              <SubmitButton className="btn-primary w-full" pendingText="Logging…">Log time</SubmitButton>
            </form>
          </Can>
        </Card>
        <Card title="About this task">
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-slate-500">Priority</dt><dd className="capitalize">{t.priority}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-slate-500">Repeats</dt><dd>{t.recurrence === "none" ? "No" : t.recurrence === "weekly" ? "Every week" : "Every month"}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-slate-500">In client report</dt><dd>{t.clientVisible ? "Yes" : "No"}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-slate-500">Created</dt><dd>{prettyDate(t.createdAt)}{t.createdBy && <> by {nameOf.get(t.createdBy)}</>}</dd></div>
            {t.completedAt && <div className="flex justify-between gap-3"><dt className="text-slate-500">Finished</dt><dd>{prettyDate(t.completedAt)}</dd></div>}
            {t.deliverableUrl && <div className="flex justify-between gap-3"><dt className="text-slate-500">Deliverable</dt><dd><a href={t.deliverableUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-indigo-600">Open <ExternalLink size={12} /></a></dd></div>}
          </dl>
          <Can permission="delete_content"><form action={deleteTask} className="mt-4 border-t border-slate-100 pt-4"><input type="hidden" name="id" value={t.id} /><input type="hidden" name="back" value={here} /><SubmitButton className="btn-danger btn-sm" permission="delete_content" confirm="Delete this task and its time entries? This can't be undone.">Delete task</SubmitButton></form></Can>
        </Card>
      </div>
    </div>
  </>;
}
