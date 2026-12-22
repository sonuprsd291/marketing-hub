"use client";
import { useEffect, useRef, useState } from "react";

const LEAVE = "Leave without saving? Your changes to the keywords will be lost.";
/**
 * The keyword sheet's form: counts ticked rows (the bulk bar shows only then), counts unsaved edits, and asks before they
 * are lost by a link, a heading click or another button. `data-saves` marks the button that saves them.
 */
export function SheetForm({ action, children, bulk, save }: { action: (fd: FormData) => void | Promise<void>; children: React.ReactNode; bulk: React.ReactNode; save: React.ReactNode }) {
  const ref = useRef<HTMLFormElement>(null);
  const [ticked, setTicked] = useState(0), [edits, setEdits] = useState(0);
  const [needsReason, setNeedsReason] = useState(false);
  const dirty = useRef(0), recount = useRef(() => {});
  useEffect(() => {
    const form = ref.current!;
    // The same five fields, in the same order, that saveSheet compares.
    const value = (id: string, f: string) => form.querySelector<HTMLSelectElement>(`[name="${f}_${id}"]`)?.value ?? "";
    const edited = () => [...form.querySelectorAll<HTMLInputElement>('input[name="row"]')].map((r) => r.value).filter((id) => ["v", "r", "p", "s", "i"].map((f) => value(id, f)).join("|") !== value(id, "o"));
    const count = () => {
      setTicked(form.querySelectorAll('input[name="ids"]:checked').length);
      dirty.current = edited().length;
      setEdits(dirty.current); setNeedsReason(false);
    };
    recount.current = count;
    const click = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!dirty.current || !a || a.target === "_blank" || a.hasAttribute("download") || e.metaKey || e.ctrlKey || e.shiftKey || e.button || a.getAttribute("href")!.startsWith("#")) return;
      if (window.confirm(LEAVE)) dirty.current = 0; else { e.preventDefault(); e.stopImmediatePropagation(); }
    };
    const submit = (e: SubmitEvent) => {
      const by = e.submitter as HTMLElement | null, mine = e.target === form, saves = mine && (!by || by.closest("[data-saves]"));
      const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
      if (saves) {
        // Only rows being saved: an old exclusion without a reason must not block other edits.
        const missing = edited().find((id) => value(id, "v") === "exclude" && !value(id, "r"));
        if (missing) { stop(); setNeedsReason(true); form.querySelector<HTMLSelectElement>(`[name="r_${missing}"]`)?.focus(); return; }
        dirty.current = 0; return;
      }
      if (mine && form.querySelector<HTMLSelectElement>('select[name="bulk"]')?.value === "delete") {
        const n = form.querySelectorAll('input[name="ids"]:checked').length;
        if (!window.confirm(`Delete ${n} keyword${n === 1 ? "" : "s"} from the sheet? This can't be undone. To keep a record of why, exclude them instead.`)) return stop();
      }
      if (dirty.current) { if (window.confirm(LEAVE)) dirty.current = 0; else stop(); }
    };
    const unload = (e: BeforeUnloadEvent) => { if (dirty.current) e.preventDefault(); };
    const reset = () => setTimeout(count);
    count();
    form.addEventListener("change", count); form.addEventListener("reset", reset);
    // Window capture runs before next/link and the progress bar see the click.
    window.addEventListener("click", click, true); window.addEventListener("submit", submit, true); window.addEventListener("beforeunload", unload);
    return () => { form.removeEventListener("change", count); form.removeEventListener("reset", reset); window.removeEventListener("click", click, true); window.removeEventListener("submit", submit, true); window.removeEventListener("beforeunload", unload); };
  }, []);
  // Saved rows come back with new values.
  useEffect(() => { recount.current(); }, [children]);
  const clear = () => { ref.current!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach((i) => { i.checked = false; }); setTicked(0); };
  return <form ref={ref} action={action}>
    {children}
    {(ticked > 0 || edits > 0) && <div className="kw-bar">
      {ticked > 0 && <><span className="kw-bar-n">{ticked} ticked</span><button type="button" className="btn btn-sm" onClick={clear}>Clear</button>{bulk}</>}
      {edits > 0 && <span className="kw-bar-save" data-saves><span className="kw-bar-n">{needsReason ? "Pick a reason for every excluded keyword" : `${edits} unsaved`}</span>{save}</span>}
    </div>}
  </form>;
}
/** The heading tick box: ticks every keyword on this page of the sheet. */
export function TickAll() {
  return <input type="checkbox" aria-label="Tick every keyword shown" onChange={(e) => {
    const form = e.currentTarget.form!;
    form.querySelectorAll<HTMLInputElement>('input[name="ids"]').forEach((i) => { i.checked = e.currentTarget.checked; });
    form.dispatchEvent(new Event("change")); // counts again, now that the rows are ticked
  }} />;
}
