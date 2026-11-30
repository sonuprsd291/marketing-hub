"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { looksLikeRestart, RESTART_POLL_MS, RESTART_WAIT_MS } from "@/lib/restart-error";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  // After "Update now" (or the automatic update) the Hub restarts for a minute or two, and an open page
  // may still hold the previous version's code. Wait for the server and reload instead of showing an error.
  const restarting = looksLikeRestart(error);
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    if (!restarting) return;
    const started = Date.now();
    let stop = false;
    const tick = async () => {
      if (stop) return;
      if (Date.now() - started > RESTART_WAIT_MS) { setGaveUp(true); return; }
      try {
        const r = await fetch(`/login?ping=${Date.now()}`, { cache: "no-store", redirect: "manual" });
        // Any answer from the app (page or redirect) means it is back up: load this page fresh.
        if (r.status < 500) { window.location.reload(); return; }
      } catch { /* still restarting */ }
      setTimeout(tick, RESTART_POLL_MS);
    };
    const t = setTimeout(tick, 1500);
    return () => { stop = true; clearTimeout(t); };
  }, [restarting]);

  if (restarting && !gaveUp) return (
    <div role="status" aria-live="polite" className="mx-auto mt-16 max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
      <h1 className="text-lg font-semibold text-slate-900">The Hub is updating</h1>
      <p className="mt-2 text-sm text-slate-600">It restarts for a minute or two after an update. This page reloads by itself as soon as it&apos;s back. Your data is safe.</p>
      <div className="mt-5 flex justify-center"><button type="button" onClick={() => window.location.reload()} className="btn">Reload now</button></div>
    </div>
  );
  return (
    <div role="alert" className="mx-auto mt-16 max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
      <h1 className="text-lg font-semibold text-slate-900">This page could not load</h1>
      <p className="mt-2 text-sm text-slate-600">Something went wrong while loading this page. Your data is safe. Try again, or go back to the overview.</p>
      {error.digest && <p className="mt-2 text-xs text-slate-400">Reference: {error.digest}</p>}
      <div className="mt-5 flex justify-center gap-2">
        <button type="button" onClick={() => (restarting ? window.location.reload() : reset())} className="btn-primary">Try again</button>
        <Link href="/dashboard" className="btn">Go to overview</Link>
      </div>
    </div>
  );
}
