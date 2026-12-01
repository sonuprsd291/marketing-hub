"use client";
import { useRef, useState } from "react";
import { useAllowed } from "./permissions";
import { Select } from "./select";
import { TASK_SERVICES, TASK_STATUSES } from "@/lib/task-rules";

/** Status dropdown that saves as soon as it changes. */
export function StatusSelect({ id, status, back, action }: { id: string; status: string; back: string; action: (fd: FormData) => void | Promise<void> }) {
  const form = useRef<HTMLFormElement>(null);
  const allowed = useAllowed("edit_content");
  return <form ref={form} action={action}>
    <input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={back} />
    <select name="status" defaultValue={status} disabled={!allowed} aria-label="Task status" onChange={() => form.current?.requestSubmit()} className="task-status-select">
      {TASK_STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
    </select>
  </form>;
}

/** Service + work type pickers: the type list follows the chosen service. */
export function ServiceTypeFields({ service = "seo", type = "" }: { service?: string; type?: string }) {
  const [current, setCurrent] = useState(service);
  const types = TASK_SERVICES.find((s) => s.key === current)?.types ?? [];
  return <>
    <label className="block"><span className="label">Service</span>
      <Select name="service" className="input" value={current} onChange={(e) => setCurrent(e.target.value)}>
        {TASK_SERVICES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
      </Select>
    </label>
    <label className="block"><span className="label">Type of work</span>
      <input name="type" className="input" list={`types-${current}`} defaultValue={type} placeholder={types[0]} maxLength={80} />
      <datalist id={`types-${current}`}>{types.map((t) => <option key={t} value={t} />)}</datalist>
    </label>
  </>;
}
