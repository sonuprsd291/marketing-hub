"use client";
import { useRef } from "react";
import { markIdeaOpened } from "@/app/(app)/ideas/actions";

/** Notes that a person opened this idea (its details, a link or Copy). Buttons that save something record themselves. */
export function IdeaOpened({ id, children }: { id: string; children: React.ReactNode }) {
  const sent = useRef(false);
  return <div onClickCapture={(e) => {
    const hit = (e.target as HTMLElement).closest("summary, a, button");
    if (sent.current || !hit || (hit instanceof HTMLButtonElement && hit.type === "submit")) return;
    sent.current = true;
    markIdeaOpened(id).catch(() => { sent.current = false; });
  }}>{children}</div>;
}
