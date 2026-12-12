"use client";
import {Select} from "@/components/select";


import Link from "@/components/client-link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition, useRef, useEffect } from "react";
import { useNavLocation, startNavigation } from "./nav-progress";
import { useAllowed } from "./permissions";
import type { Permission } from "@/lib/permissions";
import { useFormStatus } from "react-dom";
import { clientSwitchHref } from "@/lib/client-scope";
import { clientOptionNodes } from "./client-options";
import { rememberClient } from "@/lib/remember-client";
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
  NotebookPen,
  Settings,
  Loader2,
  ChevronDown,
  Inbox,
  MoreHorizontal,
} from "lucide-react";
import { CHANNELS, menuItems, activeMenuHref, itemHref, menuLabel } from "@/lib/channel-navigation";
import { isReportPath } from "@/lib/workspace-nav";
import { channelOffered, type ServiceId } from "@/lib/client-services";
import { cn } from "@/lib/format";
import { toneClass } from "@/lib/tones";
import { Glide } from "./glide";

/** Daily work first (what needs me, what the team is doing, what went wrong, what we send clients), then the services, then the agency itself. */
const WORK_NAV = [
  { href: "/dashboard", label: "Home", icon: LayoutDashboard },
  { href: "/inbox", label: "Approvals", icon: Inbox },
  { href: "/tasks", label: "Tasks", icon: ListChecks },
  { href: "/worklog", label: "Work log", icon: NotebookPen },
  { href: "/alerts", label: "Alerts", icon: Bell },
  { href: "/reports", label: "Reports", icon: FileText },
];
const AGENCY_NAV = [
  { href: "/clients", label: "Clients", icon: Users },
  { href: "/settings", label: "Settings", icon: Settings },
];
const CORE_NAV = [...WORK_NAV, ...AGENCY_NAV];
/** Reachable from search, not the menu. */
const MORE_NAV = [
  { href: "/settings/automation", label: "Settings · Schedules & run history", icon: Zap },
];
const CHANNEL_ICONS = { seo: Search, paid: Megaphone, social: CalendarDays };
export const NAV = [...CORE_NAV,...MORE_NAV,{href:"/settings/team",label:"Settings · Team & roles",icon:Users},...CHANNELS.flatMap(channel=>channel.items.map(item=>({href:`${channel.root}${item.slug?`/${item.slug}`:""}`,label:`${channel.label} · ${item.label}`,icon:CHANNEL_ICONS[channel.key]})))];

export function SidebarNav({ counts, services }: { counts: Record<string, number>; services?: ServiceId[] | null }) {
  const { pathname } = useNavLocation();
  function core(href:string,label:string,Icon:typeof Search) {
    const active=href==="/reports"?isReportPath(pathname):(pathname===href||pathname.startsWith(href+"/"))&&!(href==="/tasks"&&isReportPath(pathname))||(href==="/inbox"&&(pathname==="/approvals"||pathname==="/seo/approvals"));
    // Approvals: what is waiting; Tasks: what is overdue; Alerts: what is open.
    const n=href==="/dashboard"?0:counts[href];
    return <Link key={href} href={href} aria-current={active?"page":undefined} className={cn("nav-item",toneClass(href),"flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition",active?"text-white":"text-gray-400")}><Icon className="size-4"/><span className="flex-1">{label}</span>{Boolean(n)&&<span className={cn("rounded-full px-1.5 text-[11px]",href==="/inbox"&&"bg-amber-400 font-semibold text-slate-900",(href==="/tasks"||href==="/alerts")&&"bg-rose-500 font-semibold text-white")} aria-label={`${n} ${href==="/tasks"?"overdue":href==="/alerts"?"open alerts":"waiting"}`}>{n}</span>}</Link>;
  }
  return <nav aria-label="Main navigation" className="space-y-1 glide-menu">
    <Glide className="glide-side" selector=".nav-item[aria-current=page], .channel-submenu a[aria-current=page]" />
    <p className="nav-group-label">Daily work</p>
    {WORK_NAV.map(item=>core(item.href,item.label,item.icon))}
    <p className="nav-group-label">Services</p>
    {CHANNELS.filter(channel=>!services||channelOffered(services,channel.key)).map(channel=>{
      const active=pathname===channel.root||pathname.startsWith(channel.root+"/");
      const Icon=CHANNEL_ICONS[channel.key];
      return <details key={`${channel.key}:${active}`} open={active||undefined} className={`channel-nav ${toneClass(channel.key)} ${active?"channel-active":""}`}><summary><Icon size={16}/><span>{channel.label}</span><ChevronDown size={13}/></summary><div className="channel-submenu">{menuItems(channel).filter(item=>!services||channelOffered(services,channel.key,item.slug)).map(item=>{const key=`${channel.root}${item.slug?`/${item.slug}`:""}`,href=itemHref(channel.root,item);const n=counts[href]??0;return <Link key={key} href={href} aria-current={activeMenuHref(channel.root,channel.items,pathname)===key?"page":undefined}><span className="submenu-dot"/>{menuLabel(item)}{n>0&&<span className="ml-auto rounded-full bg-amber-400 px-1.5 text-[10px] font-semibold text-slate-900">{n}</span>}</Link>;})}</div></details>;
    })}
    <p className="nav-group-label">Agency</p>
    {AGENCY_NAV.map(item=>core(item.href,item.label,item.icon))}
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
    const href = clientSwitchHref(pathname, sp.toString(), id || null);
    startNavigation(href);
    startTransition(async () => {
      await rememberClient(id || null);
      router.push(href);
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
          {clientOptionNodes(clients)}
        </Select>

      </div>
    </div>
  );
}

/** Phones and tablets: bottom tab bar with the main areas; "More" opens the full menu. */
export function MobileTabBar({ counts, services, onMore, moreOpen }: { counts: Record<string, number>; services?: ServiceId[] | null; onMore: () => void; moreOpen: boolean }) {
  const { pathname } = useNavLocation();
  const tabs = [
    { href: "/dashboard", label: "Home", icon: LayoutDashboard, show: true },
    { href: "/inbox", label: "Approvals", icon: Inbox, show: true },
    ...CHANNELS.map((c) => ({ href: c.root, label: c.label, icon: CHANNEL_ICONS[c.key], show: !services || channelOffered(services, c.key) })),
  ].filter((t) => t.show);
  const isActive = (href: string) => pathname === href || pathname.startsWith(href + "/");
  return <nav aria-label="Main sections" className="mobile-tabbar no-print">
    <Glide className="glide-tab" measure=".mobile-tab-icon" />
    {tabs.map(({ href, label, icon: Icon }) => { const active = isActive(href), n = counts[href] ?? 0; return <Link key={href} href={href} aria-current={active ? "page" : undefined} className={`mobile-tab ${toneClass(href)}`}><span className="mobile-tab-icon"><Icon size={21} strokeWidth={active ? 2.3 : 1.9} />{n > 0 && <span className="mobile-tab-badge">{n > 99 ? "99+" : n}</span>}</span><span>{label}</span></Link>; })}
    <button type="button" className="mobile-tab" aria-expanded={moreOpen} aria-controls="hub-navigation" onClick={onMore}><span className="mobile-tab-icon"><MoreHorizontal size={21} /></span><span>More</span></button>
  </nav>;
}

/** Phones and tablets: the current channel's pages as a scrollable row of tabs under the top bar. */
export function ChannelTabs({ counts, services }: { counts: Record<string, number>; services?: ServiceId[] | null }) {
  const { pathname } = useNavLocation();
  const channel = CHANNELS.find((c) => pathname === c.root || pathname.startsWith(c.root + "/"));
  const ref = useRef<HTMLDivElement>(null);
  const activeHref = channel ? activeMenuHref(channel.root, channel.items, pathname) : null;
  useEffect(() => { ref.current?.querySelector<HTMLElement>("[aria-current=page]")?.scrollIntoView({ inline: "center", block: "nearest" }); }, [activeHref]);
  // SEO has its own step bar (SeoFlowBar) on every screen size.
  if (!channel || channel.key === "seo") return null;
  const items = menuItems(channel).filter((i) => !services || channelOffered(services, channel.key, i.slug));
  return <div ref={ref} className={`channel-tabs no-print ${toneClass(channel.key)}`} role="navigation" aria-label={`${channel.label} pages`}>
    {items.map((i) => { const href = `${channel.root}${i.slug ? `/${i.slug}` : ""}`, n = counts[href] ?? 0; return <Link key={href} href={href} aria-current={activeHref === href ? "page" : undefined} className="channel-tab">{i.label}{n > 0 && <span className="channel-tab-badge">{n}</span>}</Link>; })}
  </div>;
}
