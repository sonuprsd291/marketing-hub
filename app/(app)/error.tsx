"use client";
import { useEffect } from "react";
import Link from "next/link";
import { unstable_isUnrecognizedActionError } from "next/navigation";
import { isStaleBuildError } from "@/lib/stale-build";

const KEY = "hub:stale-reload";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  // The Hub was redeployed while this tab was open: its buttons point at the old version. Reload once to pick up the new one.
  const caught: unknown = error;
  const stale = unstable_isUnrecognizedActionError(caught) || isStaleBuildError(caught);
  useEffect(() => {
    if (!stale) return;
    let last = 0;
    try { last = Number(sessionStorage.getItem(KEY) ?? 0); sessionStorage.setItem(KEY, String(Date.now())); } catch {}
    if (Date.now() - last < 30_000) return; // reloaded moments ago and still failing: show the message instead of looping
    window.location.reload();
  }, [stale]);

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

  return (
    <div role="alert" className="mx-auto mt-16 max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
      <h1 className="text-lg font-semibold text-slate-900">This page could not load</h1>
      <p className="mt-2 text-sm text-slate-600">Something went wrong while loading this page. Your data is safe. Try again, or go back to the overview.</p>
      {error.digest && <p className="mt-2 text-xs text-slate-400">Reference: {error.digest}</p>}
      <div className="mt-5 flex justify-center gap-2">
        <button type="button" onClick={reset} className="btn-primary">Try again</button>
        <Link href="/dashboard" className="btn">Go to overview</Link>
      </div>
    </div>
  );
}
