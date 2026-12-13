"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { navTarget } from "@/lib/nav-target";

/**
 * Instant feedback for page changes. A click on an in-app link (or a call to startNavigation)
 * marks the target as pending right away, so menus highlight it before the server answers,
 * and a thin bar at the top shows that the page is on its way. Both clear when the URL changes.
 */
let pending: URL | null = null;
let navigated = false;
/** True once the user has moved to another page inside the app (not on the first, server-rendered load). */
export const hasNavigated = () => navigated;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const key = (u: URL | Location) => `${u.pathname}${u.search}`;

export function startNavigation(href: string) {
  if (typeof window === "undefined") return;
  const url = new URL(href, window.location.href);
  if (url.origin !== window.location.origin || key(url) === key(window.location)) return;
  pending = url;
  navigated = true;
  document.documentElement.dataset.navigating = "";
  if (timer) clearTimeout(timer);
  // A navigation that never lands (blocked, offline) must not leave the bar running.
  timer = setTimeout(finishNavigation, 12000);
  emit();
}

export function finishNavigation() {
  if (!pending) return;
  pending = null;
  if (timer) clearTimeout(timer);
  timer = null;
  delete document.documentElement.dataset.navigating;
  emit();
}

/** Where the user is, or where they just clicked: use for "active" menu states, not for data. */
export function useNavLocation() {
  const pathname = usePathname();
  const search = useSearchParams();
  const target = useSyncExternalStore(subscribe, () => pending, () => null);
  return useMemo(() => target ? { pathname: target.pathname, search: target.searchParams } : { pathname, search: new URLSearchParams(search.toString()) }, [target, pathname, search]);
}

function linkTarget(event: MouseEvent) {
  const a = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
  if (!a) return null;
  return navTarget(a.getAttribute("href"), window.location.href, { button: event.button, modifier: event.metaKey || event.ctrlKey || event.shiftKey || event.altKey, target: a.target, download: a.hasAttribute("download"), optOut: a.dataset.noProgress !== undefined });
}

export function NavProgress() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const bar = useRef<HTMLDivElement>(null);

  // The new page has arrived.
  useEffect(() => { finishNavigation(); }, [pathname, search]);

  useEffect(() => {
    const click = (event: MouseEvent) => { const url = linkTarget(event); if (url) startNavigation(url.href); };
    // Capture phase: next/link cancels the native click itself, so a bubbling listener would never see it.
    document.addEventListener("click", click, true);
    window.addEventListener("popstate", finishNavigation);
    return () => { document.removeEventListener("click", click, true); window.removeEventListener("popstate", finishNavigation); };
  }, []);

  useEffect(() => {
    let show: ReturnType<typeof setTimeout> | null = null, tick: ReturnType<typeof setInterval> | null = null, hide: ReturnType<typeof setTimeout> | null = null;
    let progress = 0, visible = false;
    const set = (value: number) => { progress = value; bar.current?.style.setProperty("--nav-progress", String(value)); };
    const stop = () => { if (show) clearTimeout(show); if (tick) clearInterval(tick); show = tick = null; };
    const update = () => {
      const el = bar.current;
      if (!el) return;
      if (pending) {
        if (show || tick) return;
        if (hide) { clearTimeout(hide); hide = null; }
        // Pages that answer quickly (cached, prefetched) never show the bar.
        show = setTimeout(() => {
          show = null; visible = true; set(0.08); el.dataset.state = "loading";
          tick = setInterval(() => set(progress + (0.9 - progress) * 0.09), 180);
        }, 120);
      } else {
        stop();
        if (!visible) return;
        visible = false; set(1); el.dataset.state = "done";
        hide = setTimeout(() => { el.dataset.state = "idle"; set(0); hide = null; }, 320);
      }
    };
    const unsubscribe = subscribe(update);
    return () => { unsubscribe(); stop(); if (hide) clearTimeout(hide); };
  }, []);

  return <div ref={bar} className="nav-progress no-print" data-state="idle" aria-hidden="true"><span /></div>;
}
