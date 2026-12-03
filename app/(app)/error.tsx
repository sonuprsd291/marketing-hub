"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { unstable_isUnrecognizedActionError } from "next/navigation";
import { isStaleBuildError } from "@/lib/stale-build";
import { looksLikeRestart, RESTART_POLL_MS, RESTART_WAIT_MS } from "@/lib/restart-error";

const KEY = "hub:stale-reload";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  // The Hub was redeployed while this tab was open: its buttons point at the old version. Reload once to pick up the new one.
  const caught: unknown = error;
  const stale = unstable_isUnrecognizedActionError(caught) || isStaleBuildError(caught);
  // After "Update now" (or the automatic update) the Hub restarts for a minute or two. Wait for the server and reload instead of showing an error.
  const restarting = !stale && looksLikeRestart(error);
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    if (!stale) return;
    let last = 0;
    try { last = Number(sessionStorage.getItem(KEY) ?? 0); sessionStorage.setItem(KEY, String(Date.now())); } catch {}
    if (Date.now() - last < 30_000) return; // reloaded moments ago and still failing: show the message instead of looping
    window.location.reload();
  }, [stale]);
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

  if (stale) return (
    <div role="alert" className="mx-auto mt-16 max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
      <h1 className="text-lg font-semibold text-slate-900">The Hub was just updated</h1>
      <p className="mt-2 text-sm text-slate-600">This page was open from before the update, so your last click was not saved. The page reloads by itself; then do it again. Your data is safe.</p>
      <div className="mt-5 flex justify-center gap-2">
        <button type="button" onClick={() => window.location.reload()} className="btn-primary">Reload page</button>
        <Link href="/dashboard" className="btn">Go to overview</Link>
      </div>
    </div>
  );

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
