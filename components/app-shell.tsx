"use client";

import { BrandMark, BrandWordmark } from "@/components/brand-mark";
import { usePathname, useSearchParams } from "next/navigation";
import { useState, useEffect, useRef } from "react";
import { Menu, X, ArrowUpRight, Layers3, Bell, Plus, ChevronRight, LogOut, KeyRound } from "lucide-react";
import { RoleContext, Can } from "./permissions";
import { ROLE_LABEL, type UserRole } from "@/lib/permissions";
import { channelPage } from "@/lib/channel-navigation";
import { servicesOf, channelOffered } from "@/lib/client-services";
import { CommandMenu } from "./command-menu";
import { NavProgress } from "./nav-progress";
import { CountUp } from "./count-up";
import { clientHue } from "@/lib/tones";
import { ClientScope } from "./client-link";
import Link from "./client-link";
import { ClientSwitcher, SidebarNav, MobileTabBar, ChannelTabs } from "./client-widgets";
import { ReportsNav, IdeasNav, TasksNav } from "./workspace-nav";
import { SeoFlowBar } from "./seo-flow";
import { AdsFlowBar } from "./ads-flow";
import { LocalFlowBar } from "./local-flow";
import { localPageName, localPart } from "@/lib/local-parts";
import { adPlace } from "@/lib/ad-workflow-steps";
import { searchGroupOf, searchGroup } from "@/lib/seo-workflow";
import { clientInitials, breadcrumbName } from "@/lib/workspace-nav";
import { logout } from "@/app/(app)/actions";

type Count = { clientId: string; n: number };
export function AppShell({ children, options, selected, name, email, counts, role, liveResults }: {
  children: React.ReactNode; options: { id: string; name: string; clientGroup?: string | null; services?: unknown; websiteType?: string | null; store?: boolean }[];
  selected: string | null; name: string; email: string; counts: Record<string, Count[]>; role:UserRole; liveResults: boolean;
}) {
  const pathname = usePathname();
  const search = useSearchParams();
  const detail = /^\/clients\/([0-9a-f-]{36})(?:\/|$)/i.exec(pathname)?.[1];
  const current = detail ?? search.get("client") ?? selected;
  const client = options.find(c => c.id === current);
  const scope = client?.id ?? null;
  const agency = pathname.startsWith("/settings") || pathname === "/clients/new" || pathname === "/vault";
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLButtonElement>(null);
  const drawer = useRef<HTMLElement>(null);
  // Menus that open from a button close on a click elsewhere or Escape, like every other dropdown.
  useEffect(() => {
    const MENUS = ".row-menu[open],.map-more[open],.task-filter[open],.report-new[open],.studio-date[open],.custom-date-panel[open]";
    const away = (event: PointerEvent) => {
      const target = event.target as Element;
      if (target.closest(".dbs-select-popover")) return;
      document.querySelectorAll<HTMLDetailsElement>(MENUS).forEach((m) => { if (!m.contains(target)) m.open = false; });
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      document.querySelectorAll<HTMLDetailsElement>(MENUS).forEach((m) => { const inside = m.contains(document.activeElement); m.open = false; if (inside) m.querySelector("summary")?.focus(); });
    };
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", escape); };
  }, []);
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
  const channel = channelPage(pathname);
  // Search pages name their group too ("Search / Pages / Internal links"), matching the bar under the header.
  const seoAt = searchGroupOf(pathname), adsAt = adPlace(pathname), phaseName = seoAt ? searchGroup(seoAt.group).label : adsAt ? adsAt.phase.title : "";
  const pageName = pathname === "/local" ? localPageName(localPart(search.get("part"), search.has("step"), liveResults)) : breadcrumbName(pathname, channel ? `${channel.channel.label} / ${phaseName && `${phaseName} / `}${channel.label.replace(" (AI)", "")}` : null);
  // A page for a service this client doesn't get from the agency (e.g. an old link): say so instead of hiding it silently.
  const area = pathname.startsWith("/seo") ? "seo" : pathname.startsWith("/ads") ? "paid" : pathname.startsWith("/social") ? "social" : null;
  const areaSlug = area === "paid" ? pathname.split("/")[2] ?? "" : "";
  const offNote = client && area && !channelOffered(servicesOf(client), area, areaSlug) ? `${area === "seo" ? "SEO" : area === "social" ? "Social media" : areaSlug === "google" ? "Google Ads" : areaSlug === "meta" ? "Meta Ads" : "Paid ads"} isn't one of the services you provide to ${client.name}, so it's hidden from the menu.` : null;
  const ideaCounts = Object.fromEntries((["seo", "paid", "social"] as const).map((k) => [k, (counts[`/ideas/${k}`] ?? []).reduce((n, row) => n + (!scope || row.clientId === scope ? row.n : 0), 0)]));
  const badges = Object.fromEntries(Object.entries(counts).map(([route, rows]) => [route, rows.reduce((n, row) => n + (!scope || row.clientId === scope ? row.n : 0), 0)]));
  return (
    <RoleContext value={role}><ClientScope value={scope}>
      <div className="hub-shell">
        <NavProgress /><CountUp />
        <a href="#main-content" className="skip-link">Skip to content</a>
        {open && <button aria-label="Close navigation" className="drawer-backdrop" onClick={() => { setOpen(false); menu.current?.focus(); }} />}
        <aside ref={drawer} id="hub-navigation" className={`hub-sidebar no-print ${open ? "is-open" : ""}`} onClick={e => { if ((e.target as HTMLElement).closest("a")) setOpen(false); }}>
          <div className="sidebar-brand">
            <BrandMark />
            <div className="min-w-0"><BrandWordmark onDark /><div className="brand-agency">{name}</div></div>
            <button className="ml-auto lg:hidden" aria-label="Close navigation" onClick={() => { setOpen(false); menu.current?.focus(); }}><X size={19}/></button>
          </div>
          <ClientSwitcher clients={options} selected={scope} />
          <SidebarNav counts={badges} services={client ? servicesOf(client) : null} client={client ?? null} />
          <div className="sidebar-footer">
            <Can permission="manage_clients"><Link href="/clients/new" className="sidebar-add"><Plus size={16}/> Add client <ArrowUpRight size={14}/></Link></Can>
            {role === "owner" && <Link href="/vault" className="sidebar-add" aria-current={pathname === "/vault" ? "page" : undefined}><KeyRound size={16}/> Client logins <ArrowUpRight size={14}/></Link>}
            <div className="sidebar-account"><Link href="/settings?tab=account" className="sidebar-account-link" title="Account settings"><span className="account-avatar">{email.slice(0, 1).toUpperCase()}</span><div className="min-w-0"><p>{ROLE_LABEL[role]} account</p><span className="block truncate">{email}</span></div></Link><form action={logout}><button aria-label="Sign out" title="Sign out"><LogOut size={15}/></button></form></div>
          </div>
        </aside>
        <div className="hub-workspace" inert={open || undefined}>
          <header className="hub-topbar no-print">
            <button ref={menu} className="btn topbar-menu-button hidden" onClick={() => setOpen(true)} aria-label="Open navigation" aria-expanded={open} aria-controls="hub-navigation"><Menu size={18}/></button>
            {!agency && <div className="topbar-client lg:hidden"><ClientSwitcher clients={options} selected={scope} compact /></div>}
            {agency && <span className="topbar-client-agency lg:hidden">Agency settings</span>}
            <div className="topbar-breadcrumb"><span className={`workspace-avatar${client && !agency ? " has-hue" : ""}`} style={client && !agency ? { "--avatar-h": clientHue(client.name) } as React.CSSProperties : undefined}>{agency ? <Layers3 size={15}/> : client ? clientInitials(client.name) : <Layers3 size={15}/>}</span><span className="breadcrumb-client">{agency ? "Agency" : client?.name ?? "All clients"}</span><ChevronRight size={13}/><span>{pageName}</span></div>
            <div className="topbar-actions"><CommandMenu clients={options} liveResults={liveResults}/><Link href="/dashboard?tab=alerts" className="icon-button notification-button" aria-label={`${badges["/alerts"] || 0} open alerts`}><Bell size={18}/>{Boolean(badges["/alerts"]) && <span/>}</Link></div>
          </header>
          <main id="main-content" className="hub-main" key={`${scope ?? "all"}:${pathname}`}><div className="page-enter">{role==="viewer"&&<div className="role-notice">Viewer access · You can explore all client data and reports. Editing and publishing are disabled.</div>}{offNote&&<div className="mb-5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">{offNote} <Link href={`/clients/${client!.id}/edit#business`} className="font-semibold underline">Change services</Link></div>}<ReportsNav services={client ? servicesOf(client) : null} /><IdeasNav services={client ? servicesOf(client) : null} counts={ideaCounts} /><TasksNav /><ChannelTabs counts={badges} services={client ? servicesOf(client) : null} /><AdsFlowBar services={client ? servicesOf(client) : null} waiting={badges["/ads/changes"] ?? 0} /><LocalFlowBar liveResults={liveResults} waiting={{ profile: badges["/local/profile"], photos: badges["/local/photos"], posts: badges["/local/posts"], reviews: badges["/local/reviews"] }} />{(!client || channelOffered(servicesOf(client), "seo")) && <SeoFlowBar websiteType={client?.websiteType} clientChosen={Boolean(client)} liveResults={liveResults} />}{children}</div></main>
        </div>
        <MobileTabBar counts={badges} services={client ? servicesOf(client) : null} moreOpen={open} onMore={() => setOpen(true)} />
      </div>
    </ClientScope></RoleContext>
  );
}
