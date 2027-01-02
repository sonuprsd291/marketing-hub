"use client";
import { Check, Copy } from "lucide-react";
import { useState } from "react";

/** Copies an article with its headings and link, so it can be pasted into an editor as is. Plain text goes along for simple boxes. */
export function CopyDraft({ html, text, label = "Copy with link" }: { html: string; text: string; label?: string }) {
  const [state, setState] = useState<"" | "done" | "failed">("");
  const copy = async () => {
    try {
      if (typeof ClipboardItem === "undefined") await navigator.clipboard.writeText(text);
      else await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([text], { type: "text/plain" }) })]);
      setState("done"); setTimeout(() => setState(""), 2000);
    } catch { setState("failed"); }
  };
  return <><button type="button" className="btn btn-sm" onClick={copy}>{state === "done" ? <Check size={12} /> : <Copy size={12} />} {state === "done" ? "Copied" : label}</button>{state === "failed" && <span role="status" className="text-xs text-amber-700">Select the text and copy it by hand.</span>}</>;
}
