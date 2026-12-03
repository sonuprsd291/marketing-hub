"use client";
import { useEffect, useRef, useState } from "react";
import Form from "next/form";
import { useFormStatus } from "react-dom";
import { ArrowRight, Check, Link as LinkIcon, Plus, X } from "lucide-react";
import Link from "./client-link";
import { useAllowed } from "./permissions";
import { Select } from "./select";
import { SubmitButton } from "./client-widgets";
import { TASK_SERVICES, TASK_STATUSES, taskTypeOptions, REPEAT_CHOICES, WEEKDAYS, nextStep, deliverableError, MAX_TASK_LINKS, type TaskLink, type RepeatChoice } from "@/lib/task-rules";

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
  // Done needs a link to the finished work: send people straight to the task to add it.
  if (deliverableError(step.status, deliverableUrl)) return <Link href={`/tasks/${id}#log`} className="task-next" title="Add a link to the finished work, then mark it done"><LinkIcon size={13} aria-hidden="true" />Add link to finish</Link>;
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
    <legend className="label">Links to the finished work <span className="font-normal text-slate-500">(a link here or in the work log is needed to mark done)</span></legend>
    {rows.map((r, i) => <div key={r.key} className="task-link-row">
      <input name="linkLabel" className="input" value={r.label} onChange={(e) => set(r.key, { label: e.target.value })} maxLength={80} placeholder={`Label, e.g. Article ${i + 1}`} aria-label={`Link ${i + 1} label`} />
      <input name="linkUrl" type="url" className="input" value={r.url} onChange={(e) => set(r.key, { url: e.target.value })} maxLength={1000} placeholder="https://… (post, doc, design, page)" aria-label={`Link ${i + 1} address`} />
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

/**
 * Log a day's work: what was done, links to it (one per line) and time spent. Used on the task page and inline on the board.
 * `compact` hides the day picker (today) and keeps it small enough for a card.
 */
export function WorkForm({ id, back, today, action, compact, repeating, autoFocus }: { id: string; back: string; today: string; action: (fd: FormData) => void | Promise<void>; compact?: boolean; repeating?: boolean; autoFocus?: boolean }) {
  return <form action={action} className={`task-work-form${compact ? " is-compact" : ""}`} id={compact ? undefined : "log"}>
    <input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={back} />
    {compact && <input type="hidden" name="day" value={today} />}
    <label className="block"><span className="label">{repeating ? "What did you do today?" : "What did you do?"}</span><textarea name="note" rows={compact ? 2 : 3} maxLength={5000} className="input" placeholder={repeating ? "e.g. 2 guest posts live, 3 directory listings submitted" : "An update, what got done, or a note for the team"} autoFocus={autoFocus} /></label>
    <label className="block"><span className="label">Links <span className="font-normal text-slate-400">(one per line)</span></span><textarea name="links" rows={compact ? 2 : 3} className="input font-mono text-xs" placeholder={"https://example.com/guest-post\nhttps://directory.com/listing"} /></label>
    <div className={compact ? "flex items-end gap-2" : "grid grid-cols-2 gap-3"}>
      <label className="block flex-1"><span className="label">Time spent <span className="font-normal text-slate-400">(optional)</span></span><input name="time" className="input" placeholder="e.g. 45m or 1h 30m" /></label>
      {!compact && <label className="block"><span className="label">Day</span><input type="date" name="day" max={today} defaultValue={today} className="input" /></label>}
      {compact && <SubmitButton className="btn-primary h-[42px]" pendingText="Saving…">Save</SubmitButton>}
    </div>
    {!compact && <SubmitButton className="btn-primary" pendingText="Saving…">Add to the log</SubmitButton>}
  </form>;
}
