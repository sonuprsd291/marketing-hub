"use client";
import { useState } from "react";
import { ChevronDown, Plus, SlidersHorizontal } from "lucide-react";
import { Select } from "./select";
import { clientOptionNodes, type ClientOption } from "./client-options";
import { SubmitButton } from "./client-widgets";
import { LinksField, RepeatField, TypeField } from "./task-widgets";
import { TASK_SERVICES, TASK_PRIORITIES, TASK_STATUSES } from "@/lib/task-rules";

/**
 * "Add a task": one form. The quick row holds name, client, service, due date and repeats;
 * "More options" only adds the extra fields, so nothing is asked twice and the brief is saved with the same click.
 */
export function TaskAddForm({ action, back, clients, members, clientId, me, service = "seo", due = "", autoFocus, savedTypes }: {
  action: (fd: FormData) => void | Promise<void>; back: string; clients: ClientOption[]; members: { id: string; name: string }[];
  clientId?: string | null; me: string; service?: string; due?: string; autoFocus?: boolean; savedTypes?: Record<string, string[]>;
}) {
  const [current, setCurrent] = useState(service);
  return <form action={action} className="hub-card task-add mb-5" aria-label="Add a task">
    <input type="hidden" name="back" value={back} />
    <div className="task-quick">
      <label className="block"><span className="label">New task</span><input name="title" required maxLength={200} className="input" placeholder="e.g. Link building, Design 6 Diwali posts" autoComplete="off" autoFocus={autoFocus} /></label>
      <label className="block"><span className="label">Client</span><Select name="clientId" className="input" defaultValue={clientId ?? ""} searchable><option value="">Internal</option>{clientOptionNodes(clients)}</Select></label>
      <label className="block"><span className="label">Service</span><Select name="service" className="input" value={current} onChange={(e) => setCurrent(e.target.value)}>{TASK_SERVICES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</Select></label>
      <label className="block"><span className="label">Due</span><input type="date" name="dueDate" className="input" defaultValue={due} /></label>
      <RepeatField />
      <SubmitButton className="btn-primary h-[42px]" pendingText="Adding…"><Plus size={14} /> Add</SubmitButton>
    </div>
    <details className="disclosure">
      <summary><span className="disclosure-icon"><SlidersHorizontal size={15} /></span><span className="disclosure-text"><strong>More options</strong><small>Assign to someone else, brief, priority, time estimate, links. Saved with the task when you press Add.</small></span><ChevronDown size={16} className="disclosure-chevron" aria-hidden="true" /></summary>
      <div className="disclosure-body space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="block"><span className="label">Assigned to</span>
            <Select name="assigneeId" className="input" defaultValue={me} searchable>
              <option value="">Unassigned</option>
              {members.map((m) => <option key={m.id} value={m.id}>{m.name}{m.id === me ? " (me)" : ""}</option>)}
            </Select>
          </label>
          <TypeField key={current} service={current} saved={savedTypes} />
          <label className="block"><span className="label">Priority</span>
            <Select name="priority" className="input" defaultValue="normal">{TASK_PRIORITIES.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</Select>
          </label>
          <label className="block"><span className="label">Status</span>
            <Select name="status" className="input" defaultValue="todo">{TASK_STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</Select>
          </label>
          <label className="block"><span className="label">Time estimate</span><input name="estimate" className="input" placeholder="e.g. 2h or 45m" /></label>
        </div>
        <label className="block"><span className="label">Details / brief</span><textarea name="description" rows={3} maxLength={5000} className="input" placeholder="What needs doing, links to the brief, references…" /></label>
        <LinksField links={[]} />
        <input type="hidden" name="clientVisible" value="" />
        <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" name="clientVisible" value="on" defaultChecked /> Show in the client&apos;s report</label>
        <div className="flex flex-wrap gap-2">
          <SubmitButton className="btn-primary" pendingText="Adding…">Add task</SubmitButton>
          <SubmitButton className="btn" name="open" value="1">Add task and open</SubmitButton>
        </div>
      </div>
    </details>
  </form>;
}
