"use client";
import { useEffect, useRef, useState } from "react";
import Form from "next/form";
import { useFormStatus } from "react-dom";
import { ArrowRight, Check, Plus, X } from "lucide-react";
import { useAllowed } from "./permissions";
import { Select } from "./select";
import { TASK_SERVICES, taskTypeOptions, REPEAT_CHOICES, WEEKDAYS, nextStep, MAX_TASK_LINKS, statusChoices, type TaskLink, type RepeatChoice } from "@/lib/task-rules";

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

/** One click to move a task to its next stage (To do → In progress → Review → Client → Done). Repeating work goes straight to "Mark done" (it moves to its next day). */
export function NextStepButton({ id, status, back, action, repeating }: { id: string; status: string; back: string; action: (fd: FormData) => void | Promise<void>; repeating?: boolean }) {
  const allowed = useAllowed("edit_content");
  const step = repeating ? (status === "done" ? null : { status: "done", label: "Mark done" }) : nextStep(status);
  if (!step || !allowed) return null;
  return <form action={action}>
    <input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={back} /><input type="hidden" name="status" value={step.status} />
    <StepSubmit done={step.status === "done"} label={step.label} />
  </form>;
}

/** Status dropdown that saves as soon as it changes. Done on repeating work moves it to its next day. */
export function StatusSelect({ id, status, back, action }: { id: string; status: string; back: string; action: (fd: FormData) => void | Promise<void>; repeating?: boolean }) {
  const form = useRef<HTMLFormElement>(null);
  const allowed = useAllowed("edit_content");
  return <form ref={form} action={action}>
    <input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={back} />
    <Select name="status" defaultValue={status} disabled={!allowed} aria-label="Task status" onChange={() => form.current?.requestSubmit()} className="task-status-select">
      {statusChoices().map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
    </Select>
  </form>;
}

/** Service + work type pickers: the type list follows the chosen service. */
export function ServiceTypeFields({ service = "seo", type = "", saved }: { service?: string; type?: string; saved?: Record<string, string[]> }) {
  const [current, setCurrent] = useState(service);
  return <>
    <label className="block"><span className="label">Service</span>
      <Select name="service" className="input" value={current} onChange={(e) => setCurrent(e.target.value)}>
        {TASK_SERVICES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
      </Select>
    </label>
    <TypeField key={current} service={current} type={current === service ? type : ""} saved={saved} />
  </>;
}

/** "Type of work": pick one, or type your own. A custom type is kept on the task and offered again for that service next time. */
export function TypeField({ service, type = "", saved }: { service: string; type?: string; saved?: Record<string, string[]> }) {
  return <label className="block"><span className="label">Type of work</span>
    <Select name="type" className="input" defaultValue={type} searchable allowCustom menuLabel="Pick a type, or type your own">
      <option value="">Not set</option>
      {taskTypeOptions(service, saved).map((t) => <option key={t} value={t}>{t}</option>)}
    </Select>
  </label>;
}

/** Deliverable links editor: one row per piece of finished work (e.g. each article), with an optional label. */
let linkKey = 0;
const linkRow = (l?: TaskLink) => ({ key: linkKey++, url: l?.url ?? "", label: l?.label ?? "" });
export function LinksField({ links }: { links: TaskLink[] }) {
  const row = linkRow;
  const [rows, setRows] = useState(() => (links.length ? links : [undefined]).map(row));
  const set = (key: number, patch: Partial<{ url: string; label: string }>) => setRows((r) => r.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  return <fieldset className="task-links">
    <legend className="label">Links to the finished work</legend>
    <small className="field-note">One web address per row, starting with https://. The label is optional.</small>
    {rows.map((r, i) => <div key={r.key} className="task-link-row">
      <input name="linkLabel" className="input" value={r.label} onChange={(e) => set(r.key, { label: e.target.value })} maxLength={80} placeholder={`Label, e.g. Article ${i + 1}`} aria-label={`Link ${i + 1} label`} />
      <input name="linkUrl" type="url" className="input" value={r.url} onChange={(e) => set(r.key, { url: e.target.value })} maxLength={1000} placeholder="https://… post, doc, page" aria-label={`Link ${i + 1} address`} />
      <button type="button" className="task-link-remove" aria-label={`Remove link ${i + 1}`} title="Remove" onClick={() => setRows((all) => all.length > 1 ? all.filter((x) => x.key !== r.key) : [row()])}><X size={15} /></button>
    </div>)}
    {rows.length < MAX_TASK_LINKS && <button type="button" className="task-link-add" onClick={() => setRows((all) => [...all, row()])}><Plus size={14} /> Add another link</button>}
  </fieldset>;
}

/** "Repeats" picker: a dropdown, plus weekday ticks when "Chosen days" is picked. */
export function RepeatField({ choice = "none", days = [] }: { choice?: RepeatChoice; days?: number[] }) {
  const [current, setCurrent] = useState<string>(choice);
  return <div className="block min-w-0">
    <label className="block"><span className="label">Repeats</span>
      <Select name="repeat" className="input" value={current} onChange={(e) => setCurrent(e.target.value)}>
        {REPEAT_CHOICES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
      </Select>
    </label>
    {current === "days" && <div className="task-days" role="group" aria-label="Days of the week">
      {WEEKDAYS.map((d, i) => <label key={d}><input type="checkbox" name="repeatDay" value={i} defaultChecked={days.includes(i)} /><span>{d}</span></label>)}
    </div>}
  </div>;
}
