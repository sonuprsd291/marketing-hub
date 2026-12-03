"use client";
import { useState, useTransition } from "react";
import { Check, GripVertical, Repeat, PenLine, X } from "lucide-react";
import Link from "./client-link";
import { useAllowed } from "./permissions";
import { NextStepButton, StatusSelect, WorkForm } from "./task-widgets";
import { setTaskStatus, moveTask, addWork } from "@/app/(app)/tasks/actions";

export type BoardTask = {
  id: string; title: string; client: string | null; service: string; priority: string; status: string;
  due: string | null; dueLabel: string; late: boolean; assignee: string;
  /** "Every day", "Weekdays", "Mon, Thu"… for repeating tasks. */
  repeats: string | null; loggedToday: boolean; daysThisMonth: number; hasLink: boolean;
};
type Column = { key: string; label: string };
const PRIORITY_CLASS: Record<string, string> = { urgent: "is-urgent", high: "is-high" };

/** Kanban board: drag a card between columns (or use its dropdown). Repeating tasks log the day's work right on the card. */
export function TaskBoard({ columns, tasks, back, today, showClient }: { columns: Column[]; tasks: BoardTask[]; back: string; today: string; showClient: boolean }) {
  const canEdit = useAllowed("edit_content");
  const [moved, setMoved] = useState<Record<string, string>>({});
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [logging, setLogging] = useState<string | null>(null);
  const [, start] = useTransition();
  // Fresh data from the server wins over optimistic moves (state derived during render, not in an effect).
  const [seen, setSeen] = useState(tasks);
  if (seen !== tasks) { setSeen(tasks); setMoved({}); setLogging(null); }

  const drop = (id: string, status: string) => {
    setDragging(null); setOver(null);
    const t = tasks.find((x) => x.id === id);
    if (!t || (moved[id] ?? t.status) === status) return;
    setError(null);
    setMoved((m) => ({ ...m, [id]: status }));
    start(async () => {
      const r = await moveTask(id, status);
      if (r.error) { setMoved((m) => { const n = { ...m }; delete n[id]; return n; }); setError(r.error); }
    });
  };

  return <div className="task-board-wrap">
    {error && <p className="task-board-error" role="alert">{error} <button type="button" className="underline" onClick={() => setError(null)}>Dismiss</button></p>}
    <div className="task-board">
      {columns.map((c) => {
        const items = tasks.filter((t) => (moved[t.id] ?? t.status) === c.key);
        return <section key={c.key} className={`task-column${over === c.key && dragging ? " is-over" : ""}`} aria-label={c.label}
          onDragOver={(e) => { if (!canEdit || !dragging) return; e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (over !== c.key) setOver(c.key); }}
          onDragLeave={(e) => { if (e.currentTarget.contains(e.relatedTarget as Node)) return; if (over === c.key) setOver(null); }}
          onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData("text/plain") || dragging; if (id) drop(id, c.key); }}>
          <h2 className="task-column-head">{c.label}<span>{items.length}</span></h2>
          <div className="space-y-2">
            {items.length ? items.map((t) => <article key={t.id} className={`task-card${t.late ? " is-late" : ""}${dragging === t.id ? " is-dragging" : ""}${moved[t.id] ? " is-saving" : ""}`}
              draggable={canEdit} onDragStart={(e) => { e.dataTransfer.setData("text/plain", t.id); e.dataTransfer.effectAllowed = "move"; setDragging(t.id); }} onDragEnd={() => { setDragging(null); setOver(null); }}>
              <div className="flex items-start gap-1.5">
                {canEdit && <GripVertical size={14} className="task-grip" aria-hidden="true" />}
                <Link href={`/tasks/${t.id}`} className="min-w-0 flex-1 font-medium text-slate-900 hover:text-indigo-600">{t.title}</Link>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                {showClient && <span className="font-medium text-slate-700">{t.client ?? "Internal"}</span>}
                <span className="task-tag">{t.service}</span>
                {PRIORITY_CLASS[t.priority] && <span className={`task-tag ${PRIORITY_CLASS[t.priority]}`}>{t.priority}</span>}
                {t.repeats && <span className="task-tag is-repeat"><Repeat size={11} aria-hidden="true" />{t.repeats}</span>}
              </div>
              <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                <span className={t.late ? "font-semibold text-rose-600" : "text-slate-500"}>{t.dueLabel}</span>
                <span className="truncate text-slate-500">{t.assignee}</span>
              </div>
              {t.repeats ? <div className="task-card-actions">
                {t.loggedToday
                  ? <span className="task-logged"><Check size={13} aria-hidden="true" />Logged today{t.daysThisMonth > 1 ? ` · ${t.daysThisMonth} days this month` : ""}</span>
                  : canEdit && <button type="button" className={`task-next${logging === t.id ? " is-open" : ""}`} onClick={() => setLogging(logging === t.id ? null : t.id)}>{logging === t.id ? <X size={13} aria-hidden="true" /> : <PenLine size={13} aria-hidden="true" />}{logging === t.id ? "Cancel" : "Log today's work"}</button>}
                <StatusSelect id={t.id} status={moved[t.id] ?? t.status} back={back} action={setTaskStatus} />
              </div> : <div className="task-card-actions">
                <NextStepButton id={t.id} status={moved[t.id] ?? t.status} back={back} action={setTaskStatus} deliverableUrl={t.hasLink ? "https://logged" : null} />
                <StatusSelect id={t.id} status={moved[t.id] ?? t.status} back={back} action={setTaskStatus} />
              </div>}
              {t.repeats && !t.loggedToday && logging === t.id && <div className="task-card-log"><WorkForm id={t.id} back={back} today={today} action={addWork} compact repeating autoFocus /></div>}
            </article>) : <p className="task-column-empty">{dragging ? "Drop here" : "Nothing here"}</p>}
          </div>
        </section>;
      })}
    </div>
  </div>;
}
