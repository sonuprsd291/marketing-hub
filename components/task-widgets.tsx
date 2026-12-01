"use client";
import { useEffect, useRef, useState } from "react";
import Form from "next/form";
import { useFormStatus } from "react-dom";
import { ArrowRight, Check, Link as LinkIcon, Plus, X } from "lucide-react";
import Link from "./client-link";
import { useAllowed } from "./permissions";
import { Select } from "./select";
import { TASK_SERVICES, TASK_STATUSES, nextStep, deliverableError, MAX_TASK_LINKS, type TaskLink } from "@/lib/task-rules";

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

/** Deliverable links editor: one row per piece of finished work (e.g. each article), with an optional label. */
let linkKey = 0;
const linkRow = (l?: TaskLink) => ({ key: linkKey++, url: l?.url ?? "", label: l?.label ?? "" });
export function LinksField({ links }: { links: TaskLink[] }) {
  const row = linkRow;
  const [rows, setRows] = useState(() => (links.length ? links : [undefined]).map(row));
  const set = (key: number, patch: Partial<{ url: string; label: string }>) => setRows((r) => r.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  return <fieldset className="task-links">
    <legend className="label">Deliverable links <span className="font-normal text-slate-500">(at least one needed to mark done)</span></legend>
    {rows.map((r, i) => <div key={r.key} className="task-link-row">
      <input name="linkLabel" className="input" value={r.label} onChange={(e) => set(r.key, { label: e.target.value })} maxLength={80} placeholder={`Label, e.g. Article ${i + 1}`} aria-label={`Link ${i + 1} label`} />
      <input name="linkUrl" type="url" className="input" value={r.url} onChange={(e) => set(r.key, { url: e.target.value })} maxLength={1000} placeholder="https://… (post, doc, design, page)" aria-label={`Link ${i + 1} address`} />
      <button type="button" className="task-link-remove" aria-label={`Remove link ${i + 1}`} title="Remove" onClick={() => setRows((all) => all.length > 1 ? all.filter((x) => x.key !== r.key) : [row()])}><X size={15} /></button>
    </div>)}
    {rows.length < MAX_TASK_LINKS && <button type="button" className="task-link-add" onClick={() => setRows((all) => [...all, row()])}><Plus size={14} /> Add another link</button>}
  </fieldset>;
}
