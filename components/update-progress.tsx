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

  if (done) return <div className="upd-ok" role="status"><strong>Updated to <code>{done}</code></strong> · refreshing the page…</div>;
  if (p.stage === "error") return <div className="upd-fail" role="alert"><strong>Update failed.</strong> {p.message}</div>;
  const elapsed = p.startedAt ? Math.max(0, Math.round((now - Date.parse(p.startedAt)) / 1000)) : p.elapsedSec;
  const idx = Math.max(0, STAGES.findIndex((s) => s.key === p.stage));
  return <div className="upd" role="status" aria-live="polite">
    <div className="upd-top"><div><div className="upd-eyebrow">Marketing Hub · software update</div><h3>Updating to <code>{p.target}</code></h3>{p.latestTitle && <p className="mt-1 text-xs" style={{ color: "#b9c8f5" }}>{p.latestTitle}</p>}</div><span className="upd-timer">{fmtElapsed(elapsed)}</span></div>
    <div className="upd-bar" aria-hidden><span style={{ width: `${Math.max(6, (idx / (STAGES.length - 1)) * 100)}%` }} /></div>
    <ol className="upd-steps">{STAGES.map((s, i) => {
      const state = i < idx ? "is-done" : i === idx ? "is-now" : "";
      return <li key={s.key} className={`upd-step ${state}`} aria-current={i === idx ? "step" : undefined}><span className="upd-dot" aria-hidden>{i < idx ? "✓" : ""}</span><span>{s.label}{i === idx && s.key !== "done" ? "…" : ""}</span></li>;
    })}</ol>
    {offline && <p className="upd-note">The app is restarting for a moment. This page reconnects by itself.</p>}
    {p.slow && <div className="upd-warn" role="alert"><strong>This is taking longer than expected</strong> (over 12 minutes). Check /var/log/mh-update.log on the server, or ask for help.</div>}
    <p className="upd-note">Keep this page open or come back later. Progress is kept if you reload.</p>
  </div>;
}
