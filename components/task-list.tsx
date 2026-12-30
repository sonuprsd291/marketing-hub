"use client";
import { useState, useTransition } from "react";
import { ChevronDown, Flag, Repeat } from "lucide-react";
import Link from "./client-link";
import { useAllowed } from "./permissions";
import { moveTask } from "@/app/(app)/tasks/actions";

export type ListTask = {
  id: string; title: string; client: string | null; service: string; priority: string; status: string;
  due: string; late: boolean; assignee: string | null; repeats: string | null; done: boolean;
};
export type ListSection = { key: string; label: string; tasks: ListTask[] };
const STAGE: Record<string, string> = { in_progress: "In progress", review: "In review", client_review: "With client" };

/** A plain checklist: tick a task to finish it, untick a finished one to reopen it. Repeating tasks move to their next day. */
export function TaskList({ sections, completed, showClient, empty }: { sections: ListSection[]; completed: ListTask[]; showClient: boolean; empty: React.ReactNode }) {
  const canEdit = useAllowed("edit_content");
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const [note, setNote] = useState<{ ok?: string; error?: string } | null>(null);
  const [, start] = useTransition();
  // Fresh data from the server replaces the optimistic ticks (derived during render, not in an effect).
  const [seen, setSeen] = useState(sections);
  if (seen !== sections) { setSeen(sections); setTicked({}); }

  const toggle = (t: ListTask, done: boolean) => {
    setNote(null);
    setTicked((m) => ({ ...m, [t.id]: done }));
    start(async () => {
      const r = await moveTask(t.id, done ? "done" : "todo");
      if (r.error) { setTicked((m) => { const n = { ...m }; delete n[t.id]; return n; }); setNote({ error: r.error }); }
      else setNote(r.ok ? { ok: r.ok } : done ? { ok: t.repeats ? "Done. It moves to its next day." : `Done: ${t.title}` } : null);
    });
  };

  const late = (s: ListSection) => s.tasks.filter((t) => t.late && !ticked[t.id]).length;
  const row = (t: ListTask) => {
    const done = ticked[t.id] ?? t.done;
    return <li key={t.id} className={`task-row${done ? " is-done" : ""}${t.id in ticked ? " is-saving" : ""}`}>
      <input type="checkbox" className="task-check" checked={done} disabled={!canEdit} onChange={(e) => toggle(t, e.target.checked)}
        aria-label={done ? `Reopen “${t.title}”` : `Mark “${t.title}” done`} title={canEdit ? (done ? "Reopen" : "Mark done") : undefined} />
      <div className="task-row-main">
        <Link href={`/tasks/${t.id}`} className="task-row-title">{t.title}</Link>
        <div className="task-row-meta">
          {showClient && <span className="task-row-client">{t.client ?? "Internal"}</span>}
          <span>{t.service}</span>
          {t.assignee && <span>{t.assignee}</span>}
          {t.repeats && <span className="task-row-repeat"><Repeat size={11} aria-hidden="true" />{t.repeats}</span>}
          {!done && STAGE[t.status] && <span className="task-row-stage">{STAGE[t.status]}</span>}
        </div>
      </div>
      {(t.priority === "urgent" || t.priority === "high") && !done && <Flag size={14} className={t.priority === "urgent" ? "task-flag is-urgent" : "task-flag"} aria-label={t.priority === "urgent" ? "Urgent" : "High priority"} />}
      {t.due && <span className={`task-row-due${t.late && !done ? " is-late" : ""}`}>{t.due}</span>}
    </li>;
  };

  return <div className="task-list">
    {note && <p className={`task-list-note${note.error ? " is-error" : ""}`} role="status">{note.error ?? note.ok} <button type="button" onClick={() => setNote(null)} aria-label="Dismiss">×</button></p>}
    {sections.length ? sections.map((s) => <section key={s.key} className="task-section" aria-label={s.label}>
      <h2 className="task-section-head">{s.label}<span>{s.tasks.length}</span>{late(s) > 0 && <em>{late(s)} overdue</em>}</h2>
      <ul>{s.tasks.map(row)}</ul>
    </section>) : empty}
    {completed.length > 0 && <details className="task-section task-done">
      <summary className="task-section-head"><ChevronDown size={14} className="task-done-chevron" aria-hidden="true" />Completed this month<span>{completed.length}</span></summary>
      <ul>{completed.map(row)}</ul>
    </details>}
  </div>;
}
