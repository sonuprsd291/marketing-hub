"use client";
import { useRef, useState, type ReactNode } from "react";

/** One tick for a group of ticks inside it. Shows a dash when only some are ticked. */
export function TickGroup({ label, children, className }: { label: ReactNode; children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null), all = useRef<HTMLInputElement>(null), [n, setN] = useState(0);
  const items = () => [...(box.current?.querySelectorAll<HTMLInputElement>("input[type=checkbox][name]") ?? [])];
  const sync = () => { const list = items(), on = list.filter((x) => x.checked).length; if (all.current) { all.current.checked = on > 0 && on === list.length; all.current.indeterminate = on > 0 && on < list.length; } setN(on); };
  return <div ref={box} className={className} onChange={sync}>
    <label className="tick-head"><input ref={all} type="checkbox" onChange={(e) => { const on = e.currentTarget.checked; for (const x of items()) x.checked = on; }} /><span>{label}</span>{n > 0 && <span className="tick-n">{n} ticked</span>}</label>
    {children}
  </div>;
}
