"use client";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";
import { WEEK_HEAD, addDays, addMonths, dateLabel, inRange, isIsoDate, istToday, monthGrid, monthTitle, quickPicks } from "@/lib/date-picker-rules";

/** Date picker in the Hub's style. Posts "YYYY-MM-DD" under `name`, like <input type="date">.
 * Shows "Today" / "Wed, 9 Dec", one-click picks, and a Monday-first calendar. Keyboard: arrows move, Enter picks, Esc closes. */
export function DateField({ id: buttonId, name, defaultValue, min, max, required, placeholder = "Pick a date", picks = "future", className = "", ariaLabel, onChange }: {
  id?: string; name: string; defaultValue?: string | null; min?: string; max?: string; required?: boolean; placeholder?: string;
  picks?: "past" | "future" | "none"; className?: string; ariaLabel?: string; onChange?: (value: string) => void;
}) {
  const today = istToday();
  const [value, setValue] = useState(isIsoDate(defaultValue) ? defaultValue : "");
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(`${(value || today).slice(0, 7)}-01`);
  const [focus, setFocus] = useState(value || today);
  const [pos, setPos] = useState<React.CSSProperties>({});
  const wrap = useRef<HTMLDivElement>(null), pop = useRef<HTMLDivElement>(null), grid = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null), hidden = useRef<HTMLInputElement>(null);
  const id = useId();

  const show = () => {
    const start = value || (inRange(today, min, max) ? today : min ?? max ?? today);
    setFocus(start); setMonth(`${start.slice(0, 7)}-01`);
    setOpen(true);
  };
  const close = (refocus = true) => { setOpen(false); if (refocus) button.current?.focus(); };
  const set = (day: string) => {
    setValue(day); onChange?.(day);
    hidden.current?.setCustomValidity("");
    // Let form listeners (e.g. auto-submitting filters) hear the change.
    queueMicrotask(() => hidden.current?.dispatchEvent(new Event("change", { bubbles: true })));
  };
  const pick = (day: string) => { set(day); close(); };

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { const t = e.target as Node; if (!wrap.current?.contains(t) && !pop.current?.contains(t)) close(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  // The calendar floats above the page (so cards never clip it): under the field, or above it when there's no room below.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = button.current?.getBoundingClientRect(), h = pop.current?.offsetHeight ?? 380, w = 292;
      if (!r) return;
      const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
      const below = window.innerHeight - r.bottom >= h + 12 || r.top < h + 12;
      setPos(below ? { top: r.bottom + 6, left } : { top: r.top - h - 6, left });
    };
    place();
    window.addEventListener("resize", place); window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [open, month]);
  useEffect(() => { if (open) grid.current?.querySelector<HTMLButtonElement>(`[data-day="${focus}"]`)?.focus({ preventScroll: true }); }, [open, focus, month]);

  const move = (day: string) => { setFocus(day); if (day.slice(0, 7) !== month.slice(0, 7)) setMonth(`${day.slice(0, 7)}-01`); };
  const onKey = (e: React.KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (step) { e.preventDefault(); move(addDays(focus, step)); }
    else if (e.key === "PageUp" || e.key === "PageDown") { e.preventDefault(); const m = addMonths(focus, e.key === "PageUp" ? -1 : 1); move(`${m.slice(0, 8)}${String(Math.min(Number(focus.slice(8)), 28)).padStart(2, "0")}`); }
    else if (e.key === "Home") { e.preventDefault(); move(today); }
  };

  const prevOk = !min || month > min;
  const nextOk = !max || addMonths(month, 1) <= max;
  const quick = picks === "none" ? [] : quickPicks(picks, today, min, max);

  return <div ref={wrap} className={`date-field${open ? " is-open" : ""} ${className}`} onKeyDown={(e) => { if (e.key === "Escape" && open) { e.stopPropagation(); close(); } }}>
    <button ref={button} id={buttonId} type="button" className={`input date-field-button${value ? "" : " is-empty"}`} aria-haspopup="dialog" aria-expanded={open} aria-controls={id}
      aria-label={ariaLabel ? `${ariaLabel}: ${value ? dateLabel(value, today) : "not set"}` : undefined} onClick={() => (open ? close() : show())}>
      <CalendarDays size={15} aria-hidden="true" />
      <span>{value ? dateLabel(value, today) : placeholder}</span>
    </button>
    <input ref={hidden} type="text" name={name} value={value} required={required} readOnly tabIndex={-1} aria-hidden="true" className="date-field-value"
      onInvalid={(e) => { e.currentTarget.setCustomValidity("Pick a date."); button.current?.focus(); }} />
    {value && !required && <button type="button" className="date-field-clear" aria-label="Clear date" onClick={() => set("")}><X size={13} /></button>}
    {open && createPortal(<div ref={pop} id={id} role="dialog" aria-label="Choose a date" className="date-pop" style={pos}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } }}>
      {quick.length > 0 && <div className="date-quick">{quick.map((p) => <button key={p.label} type="button" className={p.day === value ? "is-on" : ""} onClick={() => pick(p.day)}>{p.label}</button>)}</div>}
      <div className="date-head">
        <button type="button" aria-label="Previous month" disabled={!prevOk} onClick={() => setMonth(addMonths(month, -1))}><ChevronLeft size={16} /></button>
        <strong aria-live="polite">{monthTitle(month)}</strong>
        <button type="button" aria-label="Next month" disabled={!nextOk} onClick={() => setMonth(addMonths(month, 1))}><ChevronRight size={16} /></button>
      </div>
      <div className="date-grid" role="grid" ref={grid} onKeyDown={onKey}>
        {WEEK_HEAD.map((d) => <span key={d} className="date-dow" aria-hidden="true">{d}</span>)}
        {monthGrid(month).map((d) => {
          const ok = inRange(d, min, max), outside = d.slice(0, 7) !== month.slice(0, 7);
          return <button key={d} type="button" data-day={d} tabIndex={d === focus ? 0 : -1} disabled={!ok}
            className={`date-day${outside ? " is-outside" : ""}${d === today ? " is-today" : ""}${d === value ? " is-on" : ""}`}
            aria-label={dateLabel(d, today) + (d === today || d === addDays(today, 1) || d === addDays(today, -1) ? `, ${monthTitle(d)}` : "")} aria-pressed={d === value}
            onClick={() => pick(d)}>{Number(d.slice(8))}</button>;
        })}
      </div>
      {((!required && value) || (!quick.some((p) => p.day === today) && inRange(today, min, max))) && <div className="date-foot">
        {!required && value ? <button type="button" onClick={() => { set(""); close(); }}>Clear</button> : <span />}
        {!quick.some((p) => p.day === today) && inRange(today, min, max) && <button type="button" onClick={() => pick(today)}>Today</button>}
      </div>}
    </div>, document.body)}
  </div>;
}
