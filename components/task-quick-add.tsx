"use client";
import { useState } from "react";
import { ChevronDown, Plus } from "lucide-react";
import { Select } from "./select";
import { clientOptionNodes, type ClientOption } from "./client-options";
import { SubmitButton } from "./client-widgets";
import { LinksField, RepeatField, TypeField } from "./task-widgets";
import { TASK_PRIORITIES, TASK_SERVICES } from "@/lib/task-rules";
import { DateField } from "./date-field";

type Opt = { id: string; name: string };
/** Add a task in one line: what, when, Add. Everything else sits under "More options". The service is guessed from the title unless picked. */
export function TaskQuickAdd({ action, back, clients, members, clientId, service, dueDate, me, autoFocus, savedTypes }: {
  action: (fd: FormData) => void | Promise<void>; back: string; clients: ClientOption[]; members: Opt[]; clientId?: string | null; service?: string; dueDate?: string; me: string; autoFocus?: boolean; savedTypes?: Record<string, string[]>;
}) {
  const [current, setCurrent] = useState(service ?? "");
  const clientField = <label className="block"><span className="label">Client</span><Select name="clientId" className="input" defaultValue={clientId ?? ""} searchable><option value="">Internal</option>{clientOptionNodes(clients)}</Select></label>;
  return <form action={action} className="task-add-form">
    <input type="hidden" name="back" value={back} />
    <div className={`task-quick${clientId ? " is-scoped" : ""}`}>
      <input name="title" required maxLength={200} className="input task-quick-title" placeholder="Add a task, e.g. Design 6 Diwali posts" aria-label="New task" autoComplete="off" autoFocus={autoFocus} />
      {!clientId && <div className="task-quick-client">{clientField}</div>}
      <DateField name="dueDate" defaultValue={dueDate} className="task-quick-due" placeholder="Due date" ariaLabel="Due date" />
      <SubmitButton className="btn-primary" pendingText="Adding…"><Plus size={14} /> Add</SubmitButton>
    </div>
    <details className="task-more">
      <summary><ChevronDown size={14} aria-hidden="true" /> More options</summary>
      <div className="task-more-body space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {clientId && clientField}
          <label className="block"><span className="label">Service</span><Select name="service" className="input" value={current} onChange={(e) => setCurrent(e.target.value)}><option value="">Guess from the title</option>{TASK_SERVICES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</Select></label>
          <RepeatField />
          <label className="block"><span className="label">Assigned to</span>
            <Select name="assigneeId" className="input" defaultValue={me} searchable><option value="">Unassigned</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}{m.id === me ? " (me)" : ""}</option>)}</Select>
          </label>
          <label className="block"><span className="label">Priority</span>
            <Select name="priority" className="input" defaultValue="normal">{TASK_PRIORITIES.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</Select>
          </label>
          {current && <TypeField key={current} service={current} saved={savedTypes} />}
          <label className="block"><span className="label">Time estimate</span><input name="estimate" className="input" placeholder="e.g. 2h or 45m" /></label>
        </div>
        <label className="block"><span className="label">Details / brief</span><textarea name="description" rows={3} maxLength={5000} className="input" placeholder="What needs doing, links to the brief, references…" /></label>
        <LinksField links={[]} />
        <input type="hidden" name="clientVisible" value="" />
        <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" name="clientVisible" value="on" defaultChecked /> Show in the client&apos;s report</label>
        <SubmitButton className="btn" name="open" value="1" pendingText="Adding…">Add and open</SubmitButton>
      </div>
    </details>
  </form>;
}
