"use client";
import { useEffect, useRef, useState } from "react";

export type SectionLink = { id: string; label: string; group?: string; danger?: boolean };

/** Jump links for a long page: a sticky side list on desktop, a sticky chip bar on phones. Highlights the section in view. */
export function SectionNav({ items, label }: { items: SectionLink[]; label: string }) {
  const [active, setActive] = useState(items[0]?.id ?? "");
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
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
  }, [items]);
  useEffect(() => {
    const chip = bar.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(active)}"]`);
    const box = bar.current;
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
