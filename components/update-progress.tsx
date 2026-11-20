"use client";
import { useEffect, useRef, useState } from "react";
import { STAGES, fmtElapsed, isActive, isFinished, type UpdateProgress } from "@/lib/update-progress";

/** Live progress for a running software update: Queued → Starting → Backing up and building → Restarting → Done. */
export function UpdateProgressCard({ initial }: { initial: UpdateProgress }) {
  const [p, setP] = useState(initial);
  const [offline, setOffline] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const seen = useRef(isActive(initial.stage));
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  useEffect(() => {
    if (done) { const t = setTimeout(() => window.location.reload(), 1800); return () => clearTimeout(t); }
    const poll = async () => {
      try {
        const r = await fetch("/api/update-status", { cache: "no-store" });
        if (!r.ok) throw new Error(String(r.status));
        const next = (await r.json()) as UpdateProgress | null;
        setOffline(false);
        if (!next) return;
        if (isActive(next.stage)) seen.current = true;
        if (isFinished(seen.current, next)) { setDone(next.current); return; }
        setP(next);
      } catch { setOffline(true); }
    };
    const t = setInterval(poll, 3000);
    return () => clearInterval(t);
  }, [done]);

  if (done) return <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900" role="status">Updated to <code>{done}</code>. Refreshing…</div>;
  if (p.stage === "error") return <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900" role="alert"><strong>Update failed.</strong> {p.message}</div>;
  const elapsed = p.startedAt ? Math.max(0, Math.round((now - Date.parse(p.startedAt)) / 1000)) : p.elapsedSec;
  const idx = STAGES.findIndex((s) => s.key === p.stage);
  return <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4" role="status" aria-live="polite">
    <div className="flex items-center justify-between text-sm"><strong>Updating to <code>{p.target}</code></strong><span className="tabular-nums text-xs text-slate-600">{fmtElapsed(elapsed)}</span></div>
    <ol className="space-y-1.5 text-sm">{STAGES.map((s, i) => {
      const state = i < idx ? "done" : i === idx ? "now" : "todo";
      return <li key={s.key} className={state === "todo" ? "text-slate-400" : state === "now" ? "font-semibold text-slate-900" : "text-emerald-700"}>
        <span aria-hidden className="mr-2 inline-block w-4 text-center">{state === "done" ? "✓" : state === "now" ? "●" : "○"}</span>{s.label}{state === "now" && s.key !== "done" ? "…" : ""}
      </li>;
    })}</ol>
    {offline && <p className="text-xs text-slate-600">The app is restarting. This page reconnects by itself.</p>}
    {p.slow && <p className="text-sm text-red-700"><strong>This is taking longer than expected</strong> (over 12 minutes). Check the server log at /var/log/mh-update.log, or ask for help.</p>}
    <p className="text-xs text-slate-600">Keep this page open or come back later; progress is kept if you reload.</p>
  </div>;
}
