"use client";
import { createContext, useCallback, useContext, useRef, useState } from "react";
import { rereadSitemap } from "@/app/(app)/seo/sop-actions/actions";
import { isStale, otherPages, type PageList } from "@/lib/page-address";
import { Select } from "./select";
import { useAllowed } from "./permissions";

type Ctx = PageList & { busy: boolean; error: string; refresh: () => void; opened: () => void };
const Pages = createContext<Ctx | null>(null);

/** Holds one client's sitemap pages for every page field below it, so the list is sent once however many fields there are. */
export function PageListProvider({ clientId, list, children }: { clientId: string; list: PageList; children: React.ReactNode }) {
  const [fresh, setFresh] = useState<PageList | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const asked = useRef(false), allowed = useAllowed("edit_content"), now = fresh ?? list;
  const refresh = useCallback(async () => {
    asked.current = true; setBusy(true); setError("");
    try { const r = await rereadSitemap(clientId); if ("error" in r) setError(r.error); else setFresh(r); } catch { setError("The sitemap couldn't be read. Try again."); }
    setBusy(false);
  }, [clientId]);
  // An old list is reread once, when someone first reaches for it.
  const opened = () => { if (!asked.current && allowed && isStale(now.readAt)) void refresh(); };
  return <Pages.Provider value={{ ...now, busy, error, refresh, opened }}>{children}</Pages.Provider>;
}

/** A page of the client's website: search the sitemap, or type an address that isn't in it. The full list is added only when the field is reached. */
export function PageSelect({ name, value = "", empty, label, className, disabled, onPick }: { name?: string; value?: string | null; empty: string; label: string; className?: string; disabled?: boolean; /** Saves at once instead of with a form. */ onPick?: (url: string) => void }) {
  const ctx = useContext(Pages)!, [near, setNear] = useState(false), current = value ?? "";
  const reach = () => { setNear(true); ctx.opened(); };
  return <span className="block" onPointerEnter={() => setNear(true)} onPointerDown={reach} onFocus={reach}>
    <Select name={name} {...(onPick ? { value: current, onChange: (e) => onPick(e.target.value) } : { defaultValue: current })} aria-label={onPick ? label : undefined} disabled={disabled} menuLabel={label} className={className} searchable allowCustom customLabel="Use" limit={200} searchPlaceholder="Search the sitemap or type an address…">
      <option value="">{empty}</option>
      {current && <option value={current}>{current}</option>}
      {near && <optgroup label={`Sitemap (${ctx.pages.length} pages)`}>{otherPages(ctx.pages, current).map((p) => <option key={p} value={p}>{p}</option>)}</optgroup>}
    </Select>
  </span>;
}

/** When the list was read, and a way to read it again without losing what is typed in the form. */
export function PageListNote() {
  const ctx = useContext(Pages)!, allowed = useAllowed("edit_content");
  return <span className="mt-1 block text-xs text-slate-500" role="status">
    {ctx.busy ? "Reading the sitemap…" : ctx.error ? <span className="text-red-700">{ctx.error}</span> : ctx.readAt ? `${ctx.pages.length} pages in the sitemap, read ${new Date(ctx.readAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" })}.` : "The sitemap hasn't been read yet."}
    {allowed && !ctx.busy && <> <button type="button" className="link" onClick={ctx.refresh}>Refresh</button></>}
  </span>;
}
