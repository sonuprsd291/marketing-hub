"use client";
import { useId, useState, type ReactNode } from "react";

/** Two or three ways to do the same thing, one shown at a time. What was typed in the other stays. */
export function Panes({ label, items }: { label: string; items: { label: string; body: ReactNode }[] }) {
  const [at, setAt] = useState(0), id = useId();
  return <div>
    <div role="group" aria-label={label} className="panes">{items.map((x, i) => <button key={x.label} type="button" aria-pressed={i === at} aria-controls={`${id}${i}`} onClick={() => setAt(i)}>{x.label}</button>)}</div>
    {items.map((x, i) => <div key={x.label} id={`${id}${i}`} hidden={i !== at} className="mt-4">{x.body}</div>)}
  </div>;
}
