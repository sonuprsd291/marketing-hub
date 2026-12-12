"use client";

import { useLayoutEffect, useRef } from "react";

/**
 * One highlight that slides between a menu's items instead of jumping. Put it as the first child of
 * a menu: it follows whichever item matches `selector` (by default the current page), including
 * while sections open and close. CSS draws it (see .glide-* in globals.css) from --gx/--gy/--gw/--gh;
 * --glide-tone carries the active item's area colour.
 */
export function Glide({ className, selector = "[aria-current=page]", measure }: { className: string; selector?: string; measure?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const glide = ref.current, menu = glide?.parentElement;
    if (!glide || !menu) return;
    let frame = 0;
    const place = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const item = menu.querySelector<HTMLElement>(selector);
        const target = item && measure ? item.querySelector<HTMLElement>(measure) ?? item : item;
        if (!target || !target.offsetParent) { glide.dataset.on = "false"; return; }
        const box = menu.getBoundingClientRect(), r = target.getBoundingClientRect();
        glide.style.setProperty("--gx", `${r.left - box.left + menu.scrollLeft}px`);
        glide.style.setProperty("--gy", `${r.top - box.top + menu.scrollTop}px`);
        glide.style.setProperty("--gw", `${r.width}px`);
        glide.style.setProperty("--gh", `${r.height}px`);
        glide.style.setProperty("--glide-tone", getComputedStyle(item!).getPropertyValue("--tone") || "var(--accent)");
        // First placement: appear in place; after that, slide.
        if (glide.dataset.on !== "true") { glide.dataset.on = "true"; glide.dataset.ready = "false"; requestAnimationFrame(() => { glide.dataset.ready = "true"; }); }
        menu.dataset.glide = "on";
      });
    };
    place();
    const resize = new ResizeObserver(place);
    resize.observe(menu);
    const mutate = new MutationObserver(place);
    mutate.observe(menu, { subtree: true, attributes: true, attributeFilter: ["aria-current", "open", "class"], childList: true });
    window.addEventListener("resize", place);
    return () => { cancelAnimationFrame(frame); resize.disconnect(); mutate.disconnect(); window.removeEventListener("resize", place); delete menu.dataset.glide; };
  }, [selector, measure]);
  return <span ref={ref} className={`glide ${className}`} aria-hidden="true" data-on="false" />;
}
