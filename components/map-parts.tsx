"use client";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/format";

/** A long list that only draws the rows on screen. Rows are all the same height. */
export function Rows<T>({ items, height, row, className, focus, header, ...rest }: { items: T[]; height: number; row: (item: T, index: number) => React.ReactNode; className?: string; /** Keeps this row in view. */ focus?: number; header?: React.ReactNode } & Omit<React.HTMLAttributes<HTMLDivElement>, "children">) {
  const box = useRef<HTMLDivElement>(null), [top, setTop] = useState(0), [size, setSize] = useState(600);
  useLayoutEffect(() => { const el = box.current!, o = new ResizeObserver(() => setSize(el.clientHeight)); o.observe(el); setSize(el.clientHeight); return () => o.disconnect(); }, []);
  useEffect(() => { const el = box.current; if (!el || focus === undefined || focus < 0) return; const y = focus * height; if (y < el.scrollTop) el.scrollTop = y; else if (y + height > el.scrollTop + el.clientHeight) el.scrollTop = y + height - el.clientHeight; }, [focus, height]);
  const from = Math.max(0, Math.floor(top / height) - 6), to = Math.min(items.length, Math.ceil((top + size) / height) + 6);
  return <div {...rest} ref={box} className={cn("map-rows", className)} onScroll={(e) => setTop(e.currentTarget.scrollTop)}>{header}<div style={{ height: items.length * height, position: "relative" }} role="presentation"><div style={{ transform: `translateY(${from * height}px)` }} role="presentation">{items.slice(from, to).map((x, i) => row(x, from + i))}</div></div></div>;
}

/** “?” beside a term: a one-sentence explanation. */
export function Help({ term, children }: { term: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false), id = useId(), ref = useRef<HTMLSpanElement>(null);
  useEffect(() => { if (!open) return; const off = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); }, key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } }; document.addEventListener("pointerdown", off); document.addEventListener("keydown", key, true); return () => { document.removeEventListener("pointerdown", off); document.removeEventListener("keydown", key, true); }; }, [open]);
  return <span ref={ref} className="map-help"><button type="button" aria-label={`What is ${term}?`} aria-expanded={open} aria-describedby={open ? id : undefined} onClick={(e) => { e.preventDefault(); setOpen(!open); }}>?</button>{open && <span role="tooltip" id={id}>{children}</span>}</span>;
}

/** Text you click to edit. Enter or leaving the field saves, Escape cancels. */
export function Inline({ value, placeholder, label, onSave, className, area, lines, disabled, hint, show }: { value: string; placeholder: string; label: string; onSave: (v: string) => void; className?: string; area?: boolean; /** One entry per line: Enter starts a new line, leaving the box (or Ctrl+Enter) saves. */ lines?: boolean; disabled?: boolean; /** What to type and how, shown under the box while it is open. */ hint?: string; /** What the closed text says, when that isn't the value itself. */ show?: string }) {
  const note = useId();
  const [edit, setEdit] = useState<string | null>(null), done = useRef(false), back = useRef<HTMLButtonElement>(null);
  if (edit === null) return <button ref={back} type="button" disabled={disabled} className={cn("map-inline", !value && "is-empty", className)} aria-label={`${label}: ${value || placeholder}. Edit`} onClick={() => { done.current = false; setEdit(value); }}>{show || value || placeholder}</button>;
  const finish = (save: boolean, focus = false) => { if (done.current) return; done.current = true; if (save && edit.trim() !== value) onSave(edit.trim()); setEdit(null); if (focus) requestAnimationFrame(() => back.current?.focus()); };
  const p = { autoFocus: true, value: edit, placeholder, "aria-label": label, "aria-describedby": hint ? note : undefined, className: cn("input", className), onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setEdit(e.target.value), onBlur: () => finish(true), onKeyDown: (e: React.KeyboardEvent) => { e.stopPropagation(); if (e.key === "Enter" && !(lines ? !(e.ctrlKey || e.metaKey) : area && e.shiftKey)) { e.preventDefault(); finish(true, true); } if (e.key === "Escape") { e.preventDefault(); finish(false, true); } } };
  const box = area || lines ? <textarea rows={lines ? Math.min(12, Math.max(4, edit.split("\n").length + 1)) : 2} {...p} /> : <input {...p} />;
  return hint ? <span className="map-inline-open">{box}<small id={note} className="field-note">{hint}</small></span> : box;
}

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); d.querySelector<HTMLElement>("[data-first]")?.focus(); return () => d.close(); }, []);
  return <dialog ref={ref} aria-labelledby={id} className={cn("map-dialog", wide && "is-wide")} onCancel={(e) => { e.preventDefault(); onClose(); }} onKeyDown={(e) => e.stopPropagation()} onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="map-dialog-in"><header><h2 id={id}>{title}</h2><button type="button" className="map-icon" aria-label="Close" onClick={onClose}><X size={16} /></button></header>{children}</div></dialog>;
}

export type Choice = { id: string; name: string; sub: string; find: string };
/** Type to find a page, arrow keys and Enter to choose. */
export function PagePicker({ title, choices, onPick, onClose, first }: { title: string; choices: Choice[]; onPick: (id: string) => void; onClose: () => void; /** Shown before the pages, such as “Leave unassigned”. */ first?: Choice[] }) {
  const [q, setQ] = useState(""), [at, setAt] = useState(0), id = useId(), words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = [...(first ?? []), ...choices].filter((c) => words.every((w) => c.find.includes(w))), n = Math.min(at, hits.length - 1);
  return <Dialog title={title} onClose={onClose}>
    <input className="input" data-first role="combobox" aria-expanded aria-controls={id} aria-activedescendant={hits[n] ? `${id}-${n}` : undefined} aria-label="Find a page" placeholder="Find a page by name, address or keyword…" value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }}
      onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); setAt(Math.min(hits.length - 1, n + 1)); } else if (e.key === "ArrowUp") { e.preventDefault(); setAt(Math.max(0, n - 1)); } else if (e.key === "Enter" && hits[n]) { e.preventDefault(); onPick(hits[n].id); } }} />
    {hits.length ? <Rows id={id} role="listbox" aria-label="Pages" className="map-picks" items={hits} height={50} focus={n} row={(c, i) => <div key={c.id} id={`${id}-${i}`} role="option" aria-selected={i === n} className={cn("map-pick", i === n && "is-on")} onPointerMove={() => i !== n && setAt(i)} onClick={() => onPick(c.id)}><strong>{c.name}</strong><span>{c.sub}</span></div>} /> : <p className="map-none">No page matches. Close this and use “New page”.</p>}
  </Dialog>;
}
