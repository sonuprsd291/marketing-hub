"use client";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";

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
    onChange={(e) => { const body = e.currentTarget.closest("tbody"); body?.querySelectorAll<HTMLInputElement>('input[type="checkbox"][name="id"]').forEach((i) => { i.checked = e.currentTarget.checked; }); }} />;
}

export function GroupsOpenAll() {
  const all = (open: boolean) => { toggles.forEach((t) => setOpen(t, open)); emit(); };
  return <span className="rank-seg" role="group" aria-label="Groups">
    <button type="button" onClick={() => all(true)}>Expand all</button>
    <button type="button" onClick={() => all(false)}>Collapse all</button>
  </span>;
}
