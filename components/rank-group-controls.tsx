"use client";
import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import { moveKey } from "@/lib/rank-math";
import { saveGroupOrder } from "@/app/(app)/seo/rank-actions/actions";

/*
 * Rankings, grouped table: each group is a <tbody> whose first row is the group's summary.
 * These controls open and close a group (remembered per client in this browser), open or close all,
 * and tick every keyword of a group. Rows are server-rendered; only their visibility changes here.
 */
const key = (clientId: string) => `rank-open:${clientId}`;
const read = (clientId: string): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(key(clientId)) ?? "{}"); } catch { return {}; } };
const save = (clientId: string, k: string, open: boolean) => { try { localStorage.setItem(key(clientId), JSON.stringify({ ...read(clientId), [k]: open })); } catch { /* private mode */ } };

// Filtered views are not remembered between visits, only while the page is open (keyed by its URL).
const session = new Map<string, boolean>();
const listeners = new Set<() => void>();
type Toggle = { clientId: string; groupKey: string; remember: boolean };
const toggles = new Set<Toggle>();
const emit = () => listeners.forEach((l) => l());
const sessionKey = (k: string) => `${location.pathname}${location.search}|${k}`;
const setOpen = (t: Toggle, open: boolean) => { if (t.remember) save(t.clientId, t.groupKey, open); else session.set(sessionKey(t.groupKey), open); };
const subscribe = (l: () => void) => { listeners.add(l); window.addEventListener("storage", l); return () => { listeners.delete(l); window.removeEventListener("storage", l); }; };

export function GroupToggle({ clientId, groupKey, label, count, shown, open: initial, remember }: { clientId: string; groupKey: string; label: string; count: number; shown: number; open: boolean; remember: boolean }) {
  const t = useMemo<Toggle>(() => ({ clientId, groupKey, remember }), [clientId, groupKey, remember]);
  const open = useSyncExternalStore(subscribe, () => { const v = remember ? read(clientId)[groupKey] : session.get(sessionKey(groupKey)); return typeof v === "boolean" ? v : initial; }, () => initial);
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => { toggles.add(t); return () => { toggles.delete(t); }; }, [t]);
  useEffect(() => { const body = ref.current?.closest("tbody"); if (body) body.dataset.open = String(open); }, [open]);
  return <button ref={ref} type="button" className="rank-gtoggle" aria-expanded={open} onClick={() => { setOpen(t, !open); emit(); }}>
    <span className="rank-chev" aria-hidden="true" />
    <span className="rank-gname">{label}</span>
    <span className="rank-gcount" title={shown < count ? `${shown} of ${count} keywords match the filter` : `${count} keyword${count === 1 ? "" : "s"}`}>{shown < count ? `${shown}/${count}` : count}</span>
  </button>;
}

export function GroupTick({ label }: { label: string }) {
  return <input type="checkbox" aria-label={`Tick every keyword in ${label}`} title="Tick every keyword in this group"
    onChange={(e) => { const body = e.currentTarget.closest("tbody"); body?.querySelectorAll<HTMLInputElement>('input[type="checkbox"][name="id"]').forEach((i) => { i.checked = e.currentTarget.checked; }); e.currentTarget.dispatchEvent(new Event("ticked", { bubbles: true })); }} />;
}

export function GroupsOpenAll() {
  const all = (open: boolean) => { toggles.forEach((t) => setOpen(t, open)); emit(); };
  return <span className="rank-ghosts" role="group" aria-label="Groups">
    <button type="button" className="rank-ghost" onClick={() => all(true)}>Expand all</button>
    <button type="button" className="rank-ghost" onClick={() => all(false)}>Collapse all</button>
  </span>;
}

/*
 * Manual group order: drag a group by its handle (mouse or finger), or focus the handle and press ↑/↓.
 * The new order is saved for the client straight away. Ungrouped always stays last.
 */
type Sort = { start: (key: string, e: React.PointerEvent<HTMLElement>) => void; nudge: (key: string, delta: number) => void };
const SortCtx = createContext<Sort | null>(null);

export function GroupOrder({ clientId, enabled, groups }: { clientId: string; enabled: boolean; groups: { key: string; node: ReactNode }[] }) {
  const [order, setState] = useState(() => groups.map((g) => g.key));
  // When the page's own order changes (after a save, or Sort A–Z), follow it without remounting, so focus stays put.
  const fromPage = groups.map((g) => g.key).join("|");
  const [seen, setSeen] = useState(fromPage);
  if (seen !== fromPage) { setSeen(fromPage); setState(fromPage.split("|")); }
  const [, start] = useTransition();
  // The latest order, readable inside drag handlers before React re-renders.
  const live = useRef(order);
  useEffect(() => { live.current = order; }, [order]);
  const setOrder = (next: string[]) => { live.current = next; setState(next); };
  const nodes = useMemo(() => new Map(groups.map((g) => [g.key, g.node])), [groups]);
  const save = (next: string[], before: string[]) => start(async () => {
    const r = await saveGroupOrder(clientId, next.filter((k) => k !== "_none"));
    if (r.error) { setOrder(before); window.alert(`The group order wasn't saved: ${r.error}`); }
  });
  const sort = useMemo<Sort>(() => ({
    nudge: (key, delta) => {
      const before = live.current, next = moveKey(before.filter((k) => k !== "_none"), key, delta).concat(before.includes("_none") ? ["_none"] : []);
      if (next.join("|") === before.join("|")) return;
      setOrder(next); save(next, before);
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-ghandle="${CSS.escape(key)}"]`)?.focus());
    },
    start: (key, e) => {
      const table = e.currentTarget.closest("table"), body = e.currentTarget.closest("tbody");
      if (!table || !body) return;
      e.preventDefault();
      const before = live.current;
      body.dataset.dragging = "true"; document.body.classList.add("rank-dragging");
      const move = (ev: PointerEvent) => {
        // Near the top or bottom of the screen the page scrolls, so a group can travel past what fits on screen.
        if (ev.clientY < 80) window.scrollBy(0, -16); else if (ev.clientY > window.innerHeight - 60) window.scrollBy(0, 16);
        // The dragged group goes before the first other group whose header row sits below the pointer.
        const heads = [...table.querySelectorAll<HTMLElement>("tbody[data-gkey]")].filter((b) => b.dataset.gkey !== key && b.dataset.gkey !== "_none")
          .map((b) => { const r = b.querySelector("tr")!.getBoundingClientRect(); return { k: b.dataset.gkey!, mid: r.top + r.height / 2 }; });
        const others = heads.map((h) => h.k), at = heads.filter((h) => h.mid < ev.clientY).length;
        const next = [...others.slice(0, at), key, ...others.slice(at)].concat(live.current.includes("_none") ? ["_none"] : []);
        if (next.join("|") !== live.current.join("|")) setOrder(next);
      };
      const end = () => {
        window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", end); window.removeEventListener("pointercancel", end);
        delete body.dataset.dragging; document.body.classList.remove("rank-dragging");
        if (live.current.join("|") !== before.join("|")) save(live.current, before);
      };
      window.addEventListener("pointermove", move); window.addEventListener("pointerup", end); window.addEventListener("pointercancel", end);
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [clientId]);
  return <SortCtx.Provider value={enabled ? sort : null}>{order.map((k) => nodes.get(k))}</SortCtx.Provider>;
}

export function GroupHandle({ groupKey, label }: { groupKey: string; label: string }) {
  const sort = useContext(SortCtx);
  if (!sort) return null;
  if (groupKey === "_none") return <span className="rank-ghandle-gap" aria-hidden="true" />;
  return <button type="button" className="rank-ghandle" data-ghandle={groupKey} aria-label={`Move group ${label}. Drag, or use the up and down arrow keys.`} title="Drag to reorder"
    onPointerDown={(e) => { if (e.button === 0) sort.start(groupKey, e); }}
    onKeyDown={(e) => { if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); sort.nudge(groupKey, e.key === "ArrowUp" ? -1 : 1); } }}>
    <svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor" aria-hidden="true"><circle cx="2" cy="2" r="1.5" /><circle cx="8" cy="2" r="1.5" /><circle cx="2" cy="8" r="1.5" /><circle cx="8" cy="8" r="1.5" /><circle cx="2" cy="14" r="1.5" /><circle cx="8" cy="14" r="1.5" /></svg>
  </button>;
}

/** How many keywords are ticked; the bulk bar shows only while there are some (its wrapper gets data-ticked). */
export function TickedCount({ form }: { form: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    const recount = () => { const k = document.querySelectorAll(`input[type="checkbox"][name="id"][form="${form}"]:checked`).length; setN(k); const w = ref.current?.closest<HTMLElement>("[data-ticked]"); if (w) w.dataset.ticked = String(k); };
    document.addEventListener("change", recount); document.addEventListener("ticked", recount);
    return () => { document.removeEventListener("change", recount); document.removeEventListener("ticked", recount); };
  }, [form]);
  return <span ref={ref} className="rank-bulk-count">{n} selected</span>;
}

/** A button that opens a closed section further down the page and moves to it. */
export function OpenPanel({ target, className, children }: { target: string; className?: string; children: ReactNode }) {
  return <button type="button" className={className} onClick={() => {
    const d = document.getElementById(target);
    if (!d) return;
    if (d instanceof HTMLDetailsElement) d.open = true;
    d.scrollIntoView({ behavior: "smooth", block: "start" });
    d.querySelector<HTMLElement>("textarea, input:not([type=hidden])")?.focus({ preventScroll: true });
  }}>{children}</button>;
}
