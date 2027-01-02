"use client";
import { useEffect } from "react";

/** A plain link to #something in a closed box opens that box, and the ones around it, and goes there. Put it on a page once; links must be <a href="#…">. */
export function OpenFold() {
  useEffect(() => {
    const show = () => {
      const el = window.location.hash.length > 1 ? document.getElementById(decodeURIComponent(window.location.hash.slice(1))) : null;
      if (!el) return;
      for (let box = el.closest("details"); box; box = box.parentElement?.closest("details") ?? null) box.open = true;
      el.scrollIntoView({ block: "start" });
    };
    // The same link pressed again doesn't change the address, so no hashchange comes for it.
    const again = (e: MouseEvent) => { const a = (e.target as Element).closest?.('a[href^="#"]'); if (a?.getAttribute("href") === window.location.hash) show(); };
    show();
    window.addEventListener("hashchange", show); document.addEventListener("click", again);
    return () => { window.removeEventListener("hashchange", show); document.removeEventListener("click", again); };
  }, []);
  return null;
}
