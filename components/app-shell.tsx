"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useState, useEffect, useRef } from "react";
import { Menu, X, ArrowUpRight, Layers3, Sparkles } from "lucide-react";
import { ClientScope } from "./client-link";
import Link from "./client-link";
import { ClientSwitcher, SidebarNav } from "./client-widgets";
import { logout } from "@/app/(app)/actions";

type Count = { clientId: string; n: number };
export function AppShell({ children, options, selected, name, email, counts }: {
  children: React.ReactNode; options: { id: string; name: string }[];
  selected: string | null; name: string; email: string; counts: Record<string, Count[]>;
}) {
  const pathname = usePathname();
  const search = useSearchParams();
  const detail = /^\/clients\/([0-9a-f-]{36})(?:\/|$)/i.exec(pathname)?.[1];
  const current = detail ?? search.get("client") ?? selected;
  const client = options.find(c => c.id === current);
  const scope = client?.id ?? null;
  const agency = pathname === "/settings" || pathname === "/automation" || pathname === "/clients/new";
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLButtonElement>(null);
  const drawer = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    drawer.current?.querySelector<HTMLElement>("select, a, button")?.focus();
    function keydown(event: KeyboardEvent) {
      if (event.key === "Escape") { setOpen(false); menu.current?.focus(); }
      if (event.key === "Tab") {
        const nodes = drawer.current?.querySelectorAll<HTMLElement>("a, button, select");
        if (!nodes?.length) return;
        const first = nodes[0], last = nodes[nodes.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    }
    window.addEventListener("keydown", keydown);
    return () => { document.body.style.overflow = previous; window.removeEventListener("keydown", keydown); };
  }, [open]);
  const badges = Object.fromEntries(Object.entries(counts).map(([route, rows]) => [route, rows.reduce((n, row) => n + (!scope || row.clientId === scope ? row.n : 0), 0)]));
  return (
    <ClientScope value={scope}>
      <div className="hub-shell">
        <a href="#main-content" className="skip-link">Skip to content</a>
        {open && <button aria-label="Close navigation" className="drawer-backdrop" onClick={() => { setOpen(false); menu.current?.focus(); }} />}
        <aside ref={drawer} id="hub-navigation" className={`hub-sidebar no-print ${open ? "is-open" : ""}`} onClick={e => { if ((e.target as HTMLElement).closest("a")) setOpen(false); }}>
          <div className="mb-8 flex items-center gap-3 px-3">
            <span className="brand-mark"><Layers3 size={21} /></span>
            <div className="min-w-0"><div className="text-[10px] font-semibold uppercase tracking-[.2em] text-indigo-300">Marketing Hub</div><div className="mt-1 truncate text-sm font-semibold text-white">{name}</div></div>
            <button className="ml-auto lg:hidden" aria-label="Close navigation" onClick={() => { setOpen(false); menu.current?.focus(); }}><X size={19}/></button>
          </div>
          <ClientSwitcher clients={options} selected={scope} />
          <div className="mb-3 px-4 text-[10px] font-semibold uppercase tracking-[.18em] text-slate-500">Workspace</div>
          <SidebarNav counts={badges} />
          <div className="sidebar-footer">
            <div className="mb-3 flex items-center gap-2 text-xs text-slate-400"><span className="size-1.5 rounded-full bg-emerald-400"/> Your growth workspace</div>
            <div className="truncate text-xs text-slate-300">{email}</div>
            <form action={logout}><button className="mt-2 text-xs text-slate-400 hover:text-white">Sign out ↗</button></form>
          </div>
        </aside>
        <div className="hub-workspace" inert={open || undefined}>
          <header className="hub-topbar no-print">
            <button ref={menu} className="btn lg:hidden" onClick={() => setOpen(true)} aria-label="Open navigation" aria-expanded={open} aria-controls="hub-navigation"><Menu size={18}/></button>
            <div className="flex min-w-0 items-center gap-2.5"><span className="workspace-avatar">{agency ? <Layers3 size={16}/> : client ? client.name.slice(0, 2).toUpperCase() : <Layers3 size={16}/>}</span><div className="min-w-0"><p className="truncate text-sm font-semibold">{agency ? "Agency workspace" : client?.name ?? "All clients"}</p><p className="text-[11px] text-slate-500">{agency ? "Shared connections & operations" : client ? "Client workspace" : "Agency overview"}</p></div></div>
            <div className="ml-auto flex items-center gap-3"><span className="hidden items-center gap-1.5 text-xs text-slate-500 sm:flex"><Sparkles size={13} className="text-indigo-500"/> Built for momentum</span>{client && !agency && <Link href={`/clients/${client.id}`} className="btn btn-sm whitespace-nowrap">Client details <ArrowUpRight size={13}/></Link>}</div>
          </header>
          <main id="main-content" className="hub-main" key={`${scope ?? "all"}:${pathname}`}><div className="page-enter">{children}</div></main>
        </div>
      </div>
    </ClientScope>
  );
}
