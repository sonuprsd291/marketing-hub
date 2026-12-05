"use client";
import { useEffect, useState } from "react";
import { SETUP_TABS, SETUP_SECTIONS, setupTabFor, type SetupTab } from "@/lib/client-setup-tabs";

/**
 * Client setup in tabs. Every section stays on the page (so the one client form still saves everything);
 * the tab only decides what is shown. The #hash picks the tab, so old links like #paid-limits keep working.
 */
export function SetupTabs({ hide, children }: { hide: string[]; children: React.ReactNode }) {
  const [tab, setTab] = useState<SetupTab>("profile");
  useEffect(() => {
    function sync() {
      const hash = location.hash.slice(1);
      setTab(setupTabFor(hash));
      if (hash && !SETUP_TABS.some((t) => t.id === hash)) requestAnimationFrame(() => document.getElementById(hash)?.scrollIntoView({ block: "start" }));
    }
    // The client form asks for a section when a field on another tab needs fixing.
    function show(event: Event) {
      const id = String((event as CustomEvent).detail ?? "");
      window.history.replaceState(null, "", `#${id}`);
      setTab(setupTabFor(id));
      requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: "start" }));
    }
    sync();
    window.addEventListener("hashchange", sync);
    window.addEventListener("setup-section", show);
    return () => { window.removeEventListener("hashchange", sync); window.removeEventListener("setup-section", show); };
  }, []);
  const sections = SETUP_SECTIONS.filter((s) => s[2] === tab && !hide.includes(s[0]));
  return <div className="setup-panels" data-active={tab}>
    <nav aria-label="Client setup" className="reports-nav mb-6">
      {SETUP_TABS.map((t) => <a key={t.id} href={`#${t.id}`} aria-current={tab === t.id ? "page" : undefined}>{t.label}</a>)}
    </nav>
    <div className={sections.length > 1 ? "grid gap-8 lg:grid-cols-[190px_minmax(0,1fr)]" : ""}>
      {sections.length > 1 && <nav aria-label="Sections on this tab" className="hidden lg:block">
        <div className="sticky top-24 space-y-1 text-sm">
          {sections.map(([id, label]) => <a key={id} href={`#${id}`} className={`block rounded-md px-2 py-1.5 hover:bg-slate-100 ${id === "danger" ? "text-red-600" : "text-slate-700"}`}>{label}</a>)}
        </div>
      </nav>}
      <div className="min-w-0 space-y-12">{children}</div>
    </div>
  </div>;
}
