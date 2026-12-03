"use client";
import {Select} from "@/components/select";


import Link from "@/components/client-link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition, useRef, useEffect } from "react";
import { useAllowed } from "./permissions";
import type { Permission } from "@/lib/permissions";
import { useFormStatus } from "react-dom";
import { clientSwitchHref } from "@/lib/client-scope";
import { groupByClient } from "@/lib/client-groups";
import { setActiveClient } from "@/app/(app)/actions";
import {
  LayoutDashboard,
  Users,
  Search,
  Megaphone,
  CalendarDays,
  FileText,
  Bell,
  Zap,
  ListChecks,
  Settings,
  Loader2,
  ChevronDown,
  Inbox,
  MoreHorizontal,
} from "lucide-react";
import { CHANNELS, menuItems, activeMenuHref } from "@/lib/channel-navigation";
import { isReportPath } from "@/lib/workspace-nav";
import { channelOffered, type ServiceId } from "@/lib/client-services";
import { cn } from "@/lib/format";

/** The menu answers four questions: what needs me (Home, Approvals), who we work for (Clients), what the team is doing (Tasks), and how it is set up. */
const CORE_NAV = [
  { href: "/dashboard", label: "Home", icon: LayoutDashboard },
  { href: "/inbox", label: "Approvals", icon: Inbox },
  { href: "/clients", label: "Clients", icon: Users },
  { href: "/tasks", label: "Tasks", icon: ListChecks },
  { href: "/reports", label: "Reports", icon: FileText },
  { href: "/settings", label: "Settings", icon: Settings },
];
/** Reachable from Home, the bell and search, not the menu. */
const MORE_NAV = [
  { href: "/alerts", label: "Alerts", icon: Bell },
  { href: "/settings/automation", label: "Settings · Schedules & run history", icon: Zap },
];
const CHANNEL_ICONS = { seo: Search, paid: Megaphone, social: CalendarDays };
export const NAV = [...CORE_NAV,...MORE_NAV,{href:"/settings/team",label:"Settings · Team & roles",icon:Users},...CHANNELS.flatMap(channel=>channel.items.map(item=>({href:`${channel.root}${item.slug?`/${item.slug}`:""}`,label:`${channel.label} · ${item.label}`,icon:CHANNEL_ICONS[channel.key]})))];

export function SidebarNav({ counts, services }: { counts: Record<string, number>; services?: ServiceId[] | null }) {
  const pathname = usePathname();
  function core(href:string,label:string,Icon:typeof Search) {
    const active=href==="/reports"?isReportPath(pathname):(pathname===href||pathname.startsWith(href+"/"))&&!(href==="/tasks"&&isReportPath(pathname))||(href==="/dashboard"&&pathname==="/alerts");
    // Home carries the urgent count (open alerts); Approvals what is waiting; Tasks what is overdue.
    const n=href==="/dashboard"?counts["/alerts"]:counts[href];
    return <Link key={href} href={href} aria-current={active?"page":undefined} className={cn("nav-item flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition",active?"text-white":"text-gray-400")}><Icon className="size-4"/><span className="flex-1">{label}</span>{Boolean(n)&&<span className={cn("rounded-full px-1.5 text-[11px]",href==="/inbox"&&"bg-amber-400 font-semibold text-slate-900",(href==="/tasks"||href==="/dashboard")&&"bg-rose-500 font-semibold text-white")} aria-label={`${n} ${href==="/tasks"?"overdue":href==="/dashboard"?"open alerts":"waiting"}`}>{n}</span>}</Link>;
  }
  return <nav aria-label="Main navigation" className="space-y-1">
    <p className="nav-group-label">Workspace</p>
    {CORE_NAV.slice(0,4).map(item=>core(item.href,item.label,item.icon))}
    <p className="nav-group-label">Channels</p>
    {CHANNELS.filter(channel=>!services||channelOffered(services,channel.key)).map(channel=>{
      const active=pathname===channel.root||pathname.startsWith(channel.root+"/");
      const Icon=CHANNEL_ICONS[channel.key];
      return <details key={`${channel.key}:${active}`} open={active||undefined} className={`channel-nav ${active?"channel-active":""}`}><summary><Icon size={16}/><span>{channel.label}</span><ChevronDown size={13}/></summary><div className="channel-submenu">{menuItems(channel).filter(item=>!services||channelOffered(services,channel.key,item.slug)).map(item=>{const href=`${channel.root}${item.slug?`/${item.slug}`:""}`;const n=counts[href]??0;return <Link key={href} href={href} aria-current={activeMenuHref(channel.root,channel.items,pathname)===href?"page":undefined}><span className="submenu-dot"/>{item.label}{n>0&&<span className="ml-auto rounded-full bg-amber-400 px-1.5 text-[10px] font-semibold text-slate-900">{n}</span>}</Link>;})}</div></details>;
    })}
    <p className="nav-group-label">Agency</p>
    {CORE_NAV.slice(4).map(item=>core(item.href,item.label,item.icon))}
  </nav>;
}

export function SubmitButton({
  children,
  className = "btn",
  pendingText,
  name,
  value,
  confirm,
  formAction,
  permission="edit_content",
  blockedReason,
}: {
  blockedReason?: string;
  permission?: Permission;
  formAction?: (fd: FormData) => void | Promise<void>;
  children: React.ReactNode;
  className?: string;
  pendingText?: string;
  name?: string;
  value?: string;
  confirm?: string;
}) {
  const { pending } = useFormStatus();
  const allowed=useAllowed(permission);
  return (
    <button
      type="submit"
      name={name}
      value={value}
      disabled={pending||!allowed||!!blockedReason}
      aria-busy={pending||undefined}
      title={!allowed?"Your role does not have permission for this action.":blockedReason}
      formAction={formAction}
      className={className}
      onClick={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {pending && <Loader2 className="size-3.5 animate-spin" />}
      {pending && pendingText ? pendingText : children}
    </button>
  );
}

export function ClientSwitcher({ clients, selected, compact = false }: { clients: { id: string; name: string; clientGroup?: string | null }[]; selected: string | null; compact?: boolean }) {
  // Businesses sit under the client that owns them; a client with one business is listed on its own.
  const groups = groupByClient(clients);
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [pending, startTransition] = useTransition();
  const onClientPage = /^\/clients\/([0-9a-f-]{36})/i.exec(pathname)?.[1] ?? null;
  const fromUrl = onClientPage ?? sp.get("client");
  const known = (id: string | null) => Boolean(id && clients.some((c) => c.id === id));
  const current = fromUrl === "" ? "" : known(fromUrl) ? fromUrl! : known(selected) ? selected! : "";

  function choose(id: string) {
    const fields = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("main form input:not([type=hidden]), main form textarea, main form select");
    const dirty = [...fields].some(field => {
      if (field instanceof HTMLInputElement && ["checkbox", "radio"].includes(field.type)) return field.checked !== field.defaultChecked;
      if (field instanceof HTMLSelectElement && field.dataset.initialValue!==undefined) return field.value!==field.dataset.initialValue;
      if (field instanceof HTMLSelectElement) return [...field.options].some(option => option.selected !== option.defaultSelected && (option.defaultSelected || field.value !== field.options[0]?.value));
      return field.value !== (field as HTMLInputElement | HTMLTextAreaElement).defaultValue;
    });
    if (dirty && !window.confirm("Switch clients and discard unsaved form changes?")) return;
    startTransition(async () => {
      await setActiveClient(id || null);
      router.push(clientSwitchHref(pathname, sp.toString(), id || null));
    });
  }

  return (
    <div className={compact ? "client-switcher-compact" : "client-switcher"}>
      {!compact && <label className="mb-1 block px-2 text-[11px] font-medium uppercase tracking-wide text-gray-500">Client workspace</label>}
      <div className="relative">
        <Select
          searchable menuLabel="Switch workspace"
          aria-label="Select client workspace"
          value={current}
          disabled={pending}
          aria-busy={pending}
          onChange={(e) => choose(e.target.value)}
          className="w-full appearance-none rounded-lg border border-white/10 bg-white/5 py-2 pl-3 pr-8 text-sm font-medium text-white outline-none hover:bg-white/10 focus:border-indigo-400 disabled:opacity-60"
        >
          <option value="" className="text-gray-900">All clients</option>
          {groups.map((g) => g.businesses.length > 1
            ? <optgroup key={g.name} label={g.name}>{g.businesses.map((c) => <option key={c.id} value={c.id} className="text-gray-900">{c.name}</option>)}</optgroup>
            : g.businesses.map((c) => <option key={c.id} value={c.id} className="text-gray-900">{c.name}</option>))}
        </Select>

      </div>
    </div>
  );
}

/** Phones and tablets: bottom tab bar with the main areas; "More" opens the full menu. */
export function MobileTabBar({ counts, services, onMore, moreOpen }: { counts: Record<string, number>; services?: ServiceId[] | null; onMore: () => void; moreOpen: boolean }) {
  const pathname = usePathname();
  const tabs = [
    { href: "/dashboard", label: "Home", icon: LayoutDashboard, show: true },
    { href: "/inbox", label: "Approve", icon: Inbox, show: true },
    ...CHANNELS.map((c) => ({ href: c.root, label: c.key === "social" ? "Social" : c.label, icon: CHANNEL_ICONS[c.key], show: !services || channelOffered(services, c.key) })),
  ].filter((t) => t.show);
  const isActive = (href: string) => pathname === href || pathname.startsWith(href + "/");
  return <nav aria-label="Main sections" className="mobile-tabbar no-print">
    {tabs.map(({ href, label, icon: Icon }) => { const active = isActive(href), n = counts[href] ?? 0; return <Link key={href} href={href} aria-current={active ? "page" : undefined} className="mobile-tab"><span className="mobile-tab-icon"><Icon size={21} strokeWidth={active ? 2.3 : 1.9} />{n > 0 && <span className="mobile-tab-badge">{n > 99 ? "99+" : n}</span>}</span><span>{label}</span></Link>; })}
    <button type="button" className="mobile-tab" aria-expanded={moreOpen} aria-controls="hub-navigation" onClick={onMore}><span className="mobile-tab-icon"><MoreHorizontal size={21} /></span><span>More</span></button>
  </nav>;
}

/** Phones and tablets: the current channel's pages as a scrollable row of tabs under the top bar. */
export function ChannelTabs({ counts, services }: { counts: Record<string, number>; services?: ServiceId[] | null }) {
  const pathname = usePathname();
  const channel = CHANNELS.find((c) => pathname === c.root || pathname.startsWith(c.root + "/"));
  const ref = useRef<HTMLDivElement>(null);
  const activeHref = channel ? activeMenuHref(channel.root, channel.items, pathname) : null;
  useEffect(() => { ref.current?.querySelector<HTMLElement>("[aria-current=page]")?.scrollIntoView({ inline: "center", block: "nearest" }); }, [activeHref]);
  if (!channel) return null;
  const items = menuItems(channel).filter((i) => !services || channelOffered(services, channel.key, i.slug));
  return <div ref={ref} className="channel-tabs no-print" role="navigation" aria-label={`${channel.label} pages`}>
    {items.map((i) => { const href = `${channel.root}${i.slug ? `/${i.slug}` : ""}`, n = counts[href] ?? 0; return <Link key={href} href={href} aria-current={activeHref === href ? "page" : undefined} className="channel-tab">{i.label}{n > 0 && <span className="channel-tab-badge">{n}</span>}</Link>; })}
  </div>;
}
