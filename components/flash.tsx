"use client";
import { useEffect, useState } from "react";
import { X } from "lucide-react";

/** Result banner for server actions: dismissible, success auto-hides, and the message is removed from the address so a refresh does not repeat it. */
export function FlashView({ ok, error }: { ok?: string; error?: string }) {
  const message = `${ok ?? ""}|${error ?? ""}`;
  const [open, setOpen] = useState(true);
  const [shown, setShown] = useState(message);
  // A new message re-opens the banner (state derived during render, not in an effect).
  if (shown !== message) { setShown(message); setOpen(true); }
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has("ok") || url.searchParams.has("error")) {
      url.searchParams.delete("ok"); url.searchParams.delete("error");
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    }
    if (error) return;
    const t = setTimeout(() => setOpen(false), 9000);
    return () => clearTimeout(t);
  }, [ok, error]);
  if (!open) return null;
  return (
    <div className={`flash-banner mb-5 flex items-start gap-3 rounded-lg border px-4 py-3 text-sm ${error ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>
      <span role={error ? "alert" : "status"} className="flex-1">{error ?? ok}</span>
      <button type="button" aria-label="Dismiss message" onClick={() => setOpen(false)} className="shrink-0 rounded p-0.5 opacity-60 hover:opacity-100"><X size={16} /></button>
    </div>
  );
}
