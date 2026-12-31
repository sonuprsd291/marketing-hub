import { Select } from "./select";
import { clientOptionNodes } from "./client-options";
import { SubmitButton } from "./client-widgets";
import { ServiceTypeFields, LinksField, RepeatField } from "./task-widgets";
import { TASK_PRIORITIES, TASK_STATUSES, fmtMinutes, taskLinks, repeatChoice, type TaskLink } from "@/lib/task-rules";
import { ExternalLink } from "lucide-react";
import type { Task } from "@/lib/db";

type Opt = { id: string; name: string; clientGroup?: string | null };
/** Fields shared by "Add task" and "Edit task". */
export function TaskForm({ action, back, task, clients, members, clientId, me, submit, savedTypes }: {
  action: (fd: FormData) => void | Promise<void>; back: string; task?: Task; clients: Opt[]; members: Opt[]; clientId?: string | null; me: string; submit: string; savedTypes?: Record<string, string[]>;
}) {
  const t = task;
  return <form action={action} className="space-y-4">
    {t && <input type="hidden" name="id" value={t.id} />}
    <input type="hidden" name="back" value={back} />
    <label className="block"><span className="label">Task</span><input name="title" required maxLength={200} className="input" defaultValue={t?.title} placeholder="e.g. Design Diwali posts" /><small className="field-note">What needs doing, in one line. Put how many in Target.</small></label>
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <label className="block"><span className="label">Client</span>
        <Select name="clientId" className="input" defaultValue={t ? t.clientId ?? "" : clientId ?? ""} searchable>
          <option value="">Internal (no client)</option>
          {clientOptionNodes(clients)}
        </Select>
      </label>
      <ServiceTypeFields service={t?.service} type={t?.type ?? ""} saved={savedTypes} />
      <label className="block"><span className="label">Assigned to</span>
        <Select name="assigneeId" className="input" defaultValue={t ? t.assigneeId ?? "" : me} searchable>
          <option value="">Unassigned</option>
          {members.map((m) => <option key={m.id} value={m.id}>{m.name}{m.id === me ? " (me)" : ""}</option>)}
        </Select>
      </label>
      <label className="block"><span className="label">{t && t.recurrence !== "none" ? "Next due" : "Due date"}</span><input type="date" name="dueDate" className="input" defaultValue={t?.dueDate ?? ""} /></label>
      <label className="block"><span className="label">Priority</span>
        <Select name="priority" className="input" defaultValue={t?.priority ?? "normal"}>{TASK_PRIORITIES.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</Select>
      </label>
      {!t && <label className="block"><span className="label">Status</span>
        <Select name="status" className="input" defaultValue="todo">{TASK_STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</Select>
      </label>}
      <label className="block"><span className="label">Time estimate</span><input name="estimate" className="input" defaultValue={t?.estimateMinutes ? fmtMinutes(t.estimateMinutes) : ""} placeholder="e.g. 2h or 45m" /><small className="field-note">Hours and minutes: 2h, 45m or 1h 30m. Up to 24h.</small></label>
      <RepeatField {...(t ? repeatChoice(t) : {})} />
      <label className="block"><span className="label">Target <span className="font-normal text-slate-500">(per day if it repeats)</span></span><input name="target" type="number" min={1} max={1000} step={1} className="input" defaultValue={t?.target ?? ""} placeholder="e.g. 3" /><small className="field-note">How many to make. A whole number, 1 to 1,000.</small></label>
      <label className="block"><span className="label">Repeat until <span className="font-normal text-slate-500">(repeating work)</span></span><input type="date" name="endDate" className="input" defaultValue={t?.endDate ?? ""} /></label>
      {t?.status === "done" && <label className="block"><span className="label">Work date <span className="font-normal text-slate-500">(month it counts in)</span></span><input type="date" name="workDate" className="input" defaultValue={t.workDate ?? ""} /></label>}
    </div>
    <label className="block"><span className="label">Details / brief</span><textarea name="description" rows={t ? 5 : 3} maxLength={5000} className="input" defaultValue={t?.description ?? ""} placeholder="What needs doing, links to the brief, references…" /><small className="field-note">Everything the person needs to start. Several lines are fine.</small></label>
    <LinksField links={t ? taskLinks(t) : []} />
    <input type="hidden" name="clientVisible" value="" />
    <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" name="clientVisible" value="on" defaultChecked={t ? t.clientVisible : true} /> Show in the client&apos;s report</label>
    <div className="flex flex-wrap gap-2">
      <SubmitButton className="btn-primary" pendingText="Saving…">{submit}</SubmitButton>
      {!t && <SubmitButton className="btn" name="open" value="1">{submit} and open</SubmitButton>}
    </div>
  </form>;
}

/** Read-only list of a task's deliverable links. */
export function LinkList({ links }: { links: TaskLink[] }) {
  if (!links.length) return null;
  return <ul className="space-y-1">{links.map((l, i) => <li key={`${i}:${l.url}`} className="min-w-0">
    <a href={l.url} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-1 text-sm text-indigo-600 hover:underline" title={l.url}>
      <ExternalLink size={12} className="shrink-0" /><span className="truncate">{l.label || hostOf(l.url)}</span>
    </a>
  </li>)}</ul>;
}
const hostOf = (u: string) => { try { const x = new URL(u); return `${x.hostname.replace(/^www\./, "")}${x.pathname.length > 1 ? x.pathname : ""}`; } catch { return u; } };
