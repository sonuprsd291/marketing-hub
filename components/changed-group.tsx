"use client";
import { useRef, useState, type ReactNode } from "react";
import { settlePageChanges } from "@/app/(app)/seo/sop-actions/actions";
import { SubmitButton } from "@/components/client-widgets";

/** One group of changed pages. Nothing starts ticked: a page marked as done is left alone for four weeks, so a person picks them, or ticks the whole group. */
export function ChangedGroup({ name, total, open, children }: { name: string; total: number; open: boolean; children: ReactNode }) {
  const [ticked, setTicked] = useState(0), form = useRef<HTMLFormElement>(null);
  const tickAll = (on: boolean) => { form.current?.querySelectorAll<HTMLInputElement>("input[name=ids]").forEach((x) => { x.checked = on; }); setTicked(on ? total : 0); };
  const count = (f: HTMLFormElement) => setTicked(new FormData(f).getAll("ids").length);
  const pages = `${ticked} page${ticked === 1 ? "" : "s"}`;
  return <form ref={form} action={settlePageChanges} className="changed-group" onChange={(e) => count(e.currentTarget)}>
    <div className="changed-head"><strong>{name}</strong><span>{ticked ? `${ticked} of ${total} ticked` : `${total} page${total === 1 ? "" : "s"}`}</span>
      <button type="button" className="btn btn-sm" onClick={() => tickAll(ticked < total)}>{ticked < total ? (total === 1 ? "Tick it" : `Tick all ${total}`) : "Untick"}</button>
      <SubmitButton name="as" value="done" className="btn-primary btn-sm" permission="edit_content" pendingText="Saving…" blockedReason={ticked ? undefined : "Tick at least one page."} confirm={ticked > 1 ? `Mark ${pages} as done? They are left alone for four weeks and then compared.` : undefined}>{ticked ? `Mark ${pages} as done` : "Mark as done"}</SubmitButton>
      <SubmitButton name="as" value="other" className="btn btn-sm" permission="edit_content" pendingText="Saving…" blockedReason={ticked ? undefined : "Tick at least one page."}>Not our work</SubmitButton>
    </div>
    <details open={open}><summary>{total === 1 ? "The page" : "Pages in this group"}</summary>{children}</details>
  </form>;
}
