import { Select } from "./select";
import { SubmitButton } from "./client-widgets";
import { ServiceTypeFields } from "./task-widgets";
import { TASK_PRIORITIES, TASK_STATUSES, RECURRENCES, fmtMinutes } from "@/lib/task-rules";
import type { Task } from "@/lib/db";

type Opt = { id: string; name: string };
/** Fields shared by "Add task" and "Edit task". */
export function TaskForm({ action, back, task, clients, members, clientId, me, submit }: {
  action: (fd: FormData) => void | Promise<void>; back: string; task?: Task; clients: Opt[]; members: Opt[]; clientId?: string | null; me: string; submit: string;
}) {
  const t = task;
  return <form action={action} className="space-y-4">
    {t && <input type="hidden" name="id" value={t.id} />}
    <input type="hidden" name="back" value={back} />
    <label className="block"><span className="label">Task</span><input name="title" required maxLength={200} className="input" defaultValue={t?.title} placeholder="e.g. Design 6 Diwali posts" /></label>
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <label className="block"><span className="label">Client</span>
        <Select name="clientId" className="input" defaultValue={t ? t.clientId ?? "" : clientId ?? ""} searchable>
          <option value="">Internal (no client)</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
      </label>
      <ServiceTypeFields service={t?.service} type={t?.type ?? ""} />
      <label className="block"><span className="label">Assigned to</span>
        <Select name="assigneeId" className="input" defaultValue={t ? t.assigneeId ?? "" : me} searchable>
          <option value="">Unassigned</option>
          {members.map((m) => <option key={m.id} value={m.id}>{m.name}{m.id === me ? " (me)" : ""}</option>)}
        </Select>
      </label>
      <label className="block"><span className="label">Due date</span><input type="date" name="dueDate" className="input" defaultValue={t?.dueDate ?? ""} /></label>
      <label className="block"><span className="label">Priority</span>
        <Select name="priority" className="input" defaultValue={t?.priority ?? "normal"}>{TASK_PRIORITIES.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</Select>
      </label>
      {!t && <label className="block"><span className="label">Status</span>
        <Select name="status" className="input" defaultValue="todo">{TASK_STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</Select>
      </label>}
      <label className="block"><span className="label">Time estimate</span><input name="estimate" className="input" defaultValue={t?.estimateMinutes ? fmtMinutes(t.estimateMinutes) : ""} placeholder="e.g. 2h or 45m" /></label>
      <label className="block"><span className="label">Repeats</span>
        <Select name="recurrence" className="input" defaultValue={t?.recurrence ?? "none"}>{RECURRENCES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</Select>
      </label>
    </div>
    <label className="block"><span className="label">Details / brief</span><textarea name="description" rows={t ? 5 : 3} maxLength={5000} className="input" defaultValue={t?.description ?? ""} placeholder="What needs doing, links to the brief, references…" /></label>
    <label className="block"><span className="label">Deliverable link <span className="font-normal text-slate-500">(required to mark done)</span></span><input name="deliverableUrl" type="url" required={t?.status === "done"} className="input" defaultValue={t?.deliverableUrl ?? ""} placeholder="https://… (post, doc, design, page)" /></label>
    <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" name="clientVisible" defaultChecked={t ? t.clientVisible : true} /> Show in the client&apos;s report when done</label>
    <div className="flex flex-wrap gap-2">
      <SubmitButton className="btn-primary" pendingText="Saving…">{submit}</SubmitButton>
      {!t && <SubmitButton className="btn" name="open" value="1">{submit} and open</SubmitButton>}
    </div>
  </form>;
}
