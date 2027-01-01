"use client";
import { useEffect, useRef, useState } from "react";

export type SectionLink = { id: string; label: string; group?: string; danger?: boolean };

const HIDDEN = "data-section-hidden";
const hashId = () => decodeURIComponent(location.hash.slice(1));
/** The section named by the hash, or the section that holds the element it names (e.g. #brand-search inside #business). */
const idFromHash = (ids: string[]) => {
  const h = hashId();
  if (!h) return null;
  if (ids.includes(h)) return h;
  const el = document.getElementById(h);
  return (el && ids.find((x) => document.getElementById(x)?.contains(el))) || null;
};

/**
 * Shows one section of a long page at a time, chosen by the URL hash (#id), so links, Back and
 * redirects like `…#paid-limits` keep working. Hidden sections stay in the page, so a form that
 * spans several of them still sends every field; a field that fails validation opens its section.
 * Every `<a href="#id">` on the page gets aria-current while its section shows.
 */
function useSectionSwitch(ids: string[], on: boolean, onChange: (id: string) => void) {
  const key = ids.join(",");
  useEffect(() => {
    if (!on) return;
    const list = key.split(",");
    const show = (id: string, scroll: boolean) => {
      for (const x of list) {
        const el = document.getElementById(x);
        if (el) { if (x === id) el.removeAttribute(HIDDEN); else el.setAttribute(HIDDEN, ""); }
      }
      document.querySelectorAll<HTMLAnchorElement>("a[href^='#']").forEach((a) => {
        const h = a.getAttribute("href")!.slice(1);
        if (list.includes(h)) { if (h === id) a.setAttribute("aria-current", "location"); else a.removeAttribute("aria-current"); }
      });
      onChange(id);
      if (scroll) {
        const inner = hashId() !== id ? document.getElementById(hashId()) : null;
        const el = inner && document.getElementById(id)?.contains(inner) ? inner : document.getElementById(id), top = el ? el.getBoundingClientRect().top : 0;
        if (el && (top < 70 || top > innerHeight * 0.6)) scrollTo({ top: Math.max(0, scrollY + top - 120), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      }
    };
    const current = () => idFromHash(list) ?? list.find((x) => document.getElementById(x)) ?? list[0];
    show(current(), false);
    if (idFromHash(list)) requestAnimationFrame(() => show(current(), true));
    // No hash at all (the browser's Back button) means the first section again.
    const onHash = () => { const id = idFromHash(list) ?? (hashId() ? null : list[0]); if (id) show(id, true); };
    // A required field in a hidden section: open that section before the browser points at the field.
    const onInvalid = (e: Event) => {
      const t = e.target as HTMLElement;
      const sec = list.find((x) => document.getElementById(x)?.contains(t));
      if (sec && document.getElementById(sec)?.hasAttribute(HIDDEN)) { history.replaceState(null, "", `#${sec}`); show(sec, false); }
    };
    addEventListener("hashchange", onHash);
    document.addEventListener("invalid", onInvalid, true);
    return () => {
      removeEventListener("hashchange", onHash);
      document.removeEventListener("invalid", onInvalid, true);
      for (const x of list) document.getElementById(x)?.removeAttribute(HIDDEN);
    };
  }, [key, on, onChange]);
}

/** Switches sections for links that are already on the page (e.g. overview tiles). Renders nothing. */
export function SectionSwitch({ ids }: { ids: string[] }) {
  useSectionSwitch(ids, true, noop);
  const key = ids.join(",");
  // The link that was clicked is now hidden, so keyboard and screen-reader users continue from the new section's title.
  useEffect(() => {
    const onHash = () => {
      const open = key.split(",").map((id) => document.getElementById(id)).find((el) => el && !el.hasAttribute(HIDDEN));
      if (document.activeElement === document.body) (open?.matches('[tabindex="-1"]') ? open : open?.querySelector<HTMLElement>('[tabindex="-1"]'))?.focus({ preventScroll: true });
    };
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  }, [key]);
  return null;
}
const noop = () => {};

/** Section links for a long page: a sticky side list on desktop, a sticky chip bar on phones. With `switching`, only the chosen section shows. */
export function SectionNav({ items, label, switching = false }: { items: SectionLink[]; label: string; switching?: boolean }) {
  const [active, setActive] = useState(items[0]?.id ?? "");
  const bar = useRef<HTMLDivElement>(null);
  useSectionSwitch(items.map((i) => i.id), switching, setActive);
  useEffect(() => {
    if (switching) return;
    const els = items.map((i) => document.getElementById(i.id)).filter((e): e is HTMLElement => !!e);
    if (!els.length) return;
    const pick = () => {
      const line = Math.min(innerHeight * 0.3, 220);
      let cur = els[0].id;
      for (const el of els) if (el.getBoundingClientRect().top - line <= 0) cur = el.id;
      if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) cur = els[els.length - 1].id;
      setActive(cur);
    };
    let raf = 0;
    const onScroll = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(pick); };
    pick();
    addEventListener("scroll", onScroll, { passive: true });
    addEventListener("resize", onScroll);
    return () => { cancelAnimationFrame(raf); removeEventListener("scroll", onScroll); removeEventListener("resize", onScroll); };
  }, [items, switching]);
  useEffect(() => {
    const box = bar.current, chip = box?.querySelector<HTMLElement>(`[data-id="${CSS.escape(active)}"]`);
    if (chip && box && box.offsetParent) box.scrollTo({ left: chip.offsetLeft - box.clientWidth / 2 + chip.clientWidth / 2, behavior: "smooth" });
  }, [active]);
  const groups = [...new Set(items.map((i) => i.group ?? ""))];
  const link = (i: SectionLink, cls: string) => <a key={i.id} data-id={i.id} href={`#${i.id}`} className={`${cls}${i.danger ? " is-danger" : ""}`} aria-current={active === i.id ? "location" : undefined} onClick={() => setActive(i.id)}>{i.label}</a>;
  return <>
    <nav aria-label={label} className="section-nav hidden lg:block">
      <div className="section-nav-inner">
        {groups.map((g) => <div key={g}>
          {g && <p className="section-nav-group">{g}</p>}
          {items.filter((i) => (i.group ?? "") === g).map((i) => link(i, "section-nav-link"))}
        </div>)}
      </div>
    </nav>
    <div ref={bar} className="section-chips lg:hidden" role="navigation" aria-label={label}>
      {items.map((i) => link(i, "section-chip"))}
    </div>
  </>;
}
