"use client";
import { useEffect, useRef, useState } from "react";
import Form from "next/form";
import { useFormStatus } from "react-dom";
import { ArrowRight, Check, Link as LinkIcon } from "lucide-react";
import Link from "./client-link";
import { useAllowed } from "./permissions";
import { Select } from "./select";
import { TASK_SERVICES, TASK_STATUSES, nextStep, deliverableError } from "@/lib/task-rules";

/** GET filter form that applies itself: dropdowns at once, search after a short pause. No "Filter" click needed. */
export function AutoFilterForm({ action, className, children }: { action: string; className?: string; children: React.ReactNode }) {
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return <Form ref={form} action={action} className={className} onChange={(e) => {
    clearTimeout(timer.current);
    const el = e.target as EventTarget;
    const typing = el instanceof HTMLInputElement && el.type !== "hidden";
    timer.current = setTimeout(() => form.current?.requestSubmit(), typing ? 450 : 0);
  }}>{children}</Form>;
}

function StepSubmit({ done, label }: { done: boolean; label: string }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} className={`task-next${done ? " is-done" : ""}`} title={label}>
    {done ? <Check size={13} aria-hidden="true" /> : <ArrowRight size={13} aria-hidden="true" />}{pending ? "Saving…" : label}
  </button>;
}

/** One click to move a task to its next stage (To do → In progress → Review → Client → Done). */
export function NextStepButton({ id, status, back, action, deliverableUrl }: { id: string; status: string; back: string; action: (fd: FormData) => void | Promise<void>; deliverableUrl?: string | null }) {
  const allowed = useAllowed("edit_content");
  const step = nextStep(status);
  if (!step || !allowed) return null;
  // Done needs a deliverable link: send people straight to the task to add it.
  if (deliverableError(step.status, deliverableUrl)) return <Link href={`/tasks/${id}`} className="task-next" title="Add the deliverable link, then mark it done"><LinkIcon size={13} aria-hidden="true" />Add link to finish</Link>;
  return <form action={action}>
    <input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={back} /><input type="hidden" name="status" value={step.status} />
    <StepSubmit done={step.status === "done"} label={step.label} />
  </form>;
}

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
