"use client";
import { useState, type ReactNode } from "react";
import { settlePageChanges } from "@/app/(app)/seo/sop-actions/actions";
import { SubmitButton } from "@/components/client-widgets";

/** One group of changed pages. The buttons act on the ticked ones and say how many that is; all start ticked. */
export function ChangedGroup({ name, total, open, children }: { name: string; total: number; open: boolean; children: ReactNode }) {
  const [ticked, setTicked] = useState(total);
  const count = (f: HTMLFormElement) => setTicked(new FormData(f).getAll("ids").length);
  const pages = `${ticked} page${ticked === 1 ? "" : "s"}`;
  return <form action={settlePageChanges} className="changed-group" onChange={(e) => count(e.currentTarget)}>
    <div className="changed-head"><strong>{name}</strong><span>{ticked === total ? pages : `${ticked} of ${total} ticked`}</span>
      <SubmitButton name="as" value="done" className="btn-primary btn-sm" permission="edit_content" pendingText="Saving…" blockedReason={ticked ? undefined : "Tick at least one page."} confirm={ticked > 1 ? `Mark ${pages} as done? They are left alone for four weeks and then compared.` : undefined}>Mark {pages} as done</SubmitButton>
      <SubmitButton name="as" value="other" className="btn btn-sm" permission="edit_content" pendingText="Saving…" blockedReason={ticked ? undefined : "Tick at least one page."}>Not our work</SubmitButton>
    </div>
    <details open={open}><summary>{total === 1 ? "The page" : "Pages in this group"}</summary>{children}</details>
  </form>;
}
