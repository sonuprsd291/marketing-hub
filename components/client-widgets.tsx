"use client";
import {Select} from "@/components/select";


import Link from "@/components/client-link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition, useRef, useEffect, useState } from "react";
import { createPortal } from "react-dom";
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
  Inbox,
  MoreHorizontal,
  Gauge,
  TrendingUp,
  IndianRupee,
  MapPin,
  Lightbulb,
  SlidersHorizontal,
  Clapperboard,
  Download,
  Layers3,
} from "lucide-react";
import { CHANNELS, menuItems, activeMenuHref, itemHref } from "@/lib/channel-navigation";
import { AGENCY_SECTIONS, agencySectionOf, clientSections, clientSectionOf, clientInitials } from "@/lib/workspace-nav";
import { channelOffered, type ServiceId } from "@/lib/client-services";
import { cn } from "@/lib/format";
import { toneClass, clientHue } from "@/lib/tones";
import { Glide } from "./glide";
import { Dialog } from "./map-parts";

const AGENCY_ICONS: Record<string, typeof Search> = { "/dashboard": LayoutDashboard, "/inbox": Inbox, "/tasks": ListChecks, "/alerts": Bell, "/reports": FileText, "/clients": Users, "/settings": Settings };
/** Reachable from search, not the menu. */
const MORE_NAV = [ { href: "/dashboard?tab=alerts", label: "Today · Alerts", icon: Bell },
  { href: "/settings/automation", label: "Settings · Schedules & run history", icon: Zap },
  { href: "/worklog", label: "Tasks · Done (work log)", icon: NotebookPen },
  { href: "/results", label: "Results · Leads and sales", icon: TrendingUp },
  { href: "/profit", label: "Results · Orders & profit", icon: IndianRupee },
  { href: "/local", label: "Local · Google Business Profile", icon: MapPin },
  { href: "/content", label: "Content · Graphics and videos", icon: Clapperboard },
  { href: "/ideas", label: "Ideas", icon: Lightbulb },
];
const CHANNEL_ICONS = { seo: Search, paid: Megaphone, social: CalendarDays };
/** Agency pages you set up once and rarely visit: listed last, under their own label. */
const SETUP_HREFS: string[] = ["/clients", "/settings"];
const SECTION_ICONS = { overview: Gauge, results: TrendingUp, profit: IndianRupee, local: MapPin, content: Clapperboard, ideas: Lightbulb, setup: SlidersHorizontal } as const;
export const NAV = [...AGENCY_SECTIONS.map((s) => ({ href: s.href, label: s.label, icon: AGENCY_ICONS[s.href] })), ...MORE_NAV, { href: "/settings/team", label: "Settings · Team & roles", icon: Users }, { href: "/settings/addons", label: "Settings · Plugins & add-ons", icon: Download }, ...CHANNELS.flatMap(channel=>channel.items.filter(item=>item.slug!=="opportunities").map(item=>({href:`${channel.root}${item.slug?`/${item.slug}`:""}`,label:`${channel.label} · ${item.label}`,icon:CHANNEL_ICONS[channel.key]}))), { href: "/seo/opportunities", label: "Ideas · Search ideas", icon: Lightbulb }, { href: "/ads/opportunities", label: "Ideas · Ad ideas", icon: Lightbulb }, { href: "/social/opportunities", label: "Ideas · Social ideas", icon: Lightbulb }];

/** One menu: the agency's own pages first, then the chosen client's workspace (or every client's services when none is chosen). */
export function SidebarNav({ counts, services, client }: { counts: Record<string, number>; services?: ServiceId[] | null; client?: { id: string; name: string; store?: boolean } | null }) {
  const { pathname } = useNavLocation();
  const canManage = useAllowed("manage_clients");
  const agencyActive = agencySectionOf(pathname), sectionActive = clientSectionOf(pathname, client?.id ?? null);
  const badge = (href: string, n: number) => n > 0 && <span className={cn("rounded-full px-1.5 text-[11px] font-semibold", href === "/inbox" || href === "/ideas" ? "bg-amber-400 text-slate-900" : "bg-rose-500 text-white")} aria-label={`${n} ${href === "/tasks" ? "overdue" : href === "/dashboard" ? "open alerts" : href === "/ideas" ? "new ideas" : "waiting"}`}>{n}</span>;
  const link = (href: string, label: string, Icon: typeof Search, active: boolean, n = 0) => <Link key={href} href={href} aria-current={active ? "page" : undefined} className={cn("nav-item", toneClass(href), "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition", active ? "text-white" : "text-gray-400")}><Icon className="size-4" /><span className="flex-1">{label}</span>{badge(href, n)}</Link>;
  const offer = { seo: !services || channelOffered(services, "seo"), paid: !services || channelOffered(services, "paid"), social: !services || channelOffered(services, "social"), store: Boolean(client?.store) };
  return <nav aria-label="Main navigation" className="space-y-1 glide-menu">
    <Glide className="glide-side" selector=".nav-item[aria-current=page], .channel-submenu a[aria-current=page]" />
    <p className="nav-group-label">Agency</p>
    {AGENCY_SECTIONS.filter((s) => !SETUP_HREFS.includes(s.href)).map((s) => link(s.href, s.label, AGENCY_ICONS[s.href], agencyActive === s.href, s.href === "/dashboard" ? counts["/alerts"] ?? 0 : counts[s.href] ?? 0))}
    <p className="nav-group-label" title={client?.name}>{client ? client.name : "All clients"}</p>
    {clientSections(client?.id ?? null, offer, canManage).map((sec) => {
      if (!sec.channel) return link(sec.href, sec.label, SECTION_ICONS[sec.key as keyof typeof SECTION_ICONS], sectionActive === sec.key, sec.key === "ideas" ? counts["/ideas"] ?? 0 : 0);
      const channel = CHANNELS.find((c) => c.key === sec.channel)!, active = sectionActive === sec.key, Icon = CHANNEL_ICONS[channel.key];
      // One link per channel: its pages are tabs at the top of the page, not a second menu here.
      return link(sec.href, sec.label, Icon, active, menuItems(channel).reduce((n, item) => n + (counts[itemHref(channel.root, item)] ?? 0), 0));
    })}
    <p className="nav-group-label">Agency setup</p>
    {AGENCY_SECTIONS.filter((s) => SETUP_HREFS.includes(s.href)).map((s) => link(s.href, s.label, AGENCY_ICONS[s.href], agencyActive === s.href || (s.href === "/clients" && pathname === "/clients")))}
  </nav>;
}

/** A form's submit button. With `confirm`, it asks first in a box on the page: some browsers block the built-in confirm popup and answer "Cancel". */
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
  const button = useRef<HTMLButtonElement>(null);
  const [asking, setAsking] = useState(false);
  return (<>
    <button
      ref={button}
      type="submit"
      name={name}
      value={value}
      disabled={pending||!allowed||!!blockedReason}
      aria-busy={pending||undefined}
      title={!allowed?"Your role does not have permission for this action.":blockedReason}
      formAction={formAction}
      className={className}
      onClick={(e) => {
        // An incomplete form goes on to the browser's own "fill in this field" message.
        const form = e.currentTarget.form;
        if (!confirm || (form && !form.noValidate && !form.checkValidity())) return;
        e.preventDefault();
        setAsking(true);
      }}
    >
      {pending && <Loader2 className="size-3.5 animate-spin" />}
      {pending && pendingText ? pendingText : children}
    </button>
    {asking && createPortal(<Dialog title="Are you sure?" onClose={() => setAsking(false)}>
      <p className="whitespace-pre-line">{confirm}</p>
      <footer>
        <button type="button" data-first className="btn" onClick={() => setAsking(false)}>Cancel</button>
        <button type="button" className="btn-primary" onClick={() => { setAsking(false); button.current?.form?.requestSubmit(button.current); }}>{children}</button>
      </footer>
    </Dialog>, document.body)}
  </>);
}

const clientAvatar = ({ value, label }: { value: string; label: string }) => value
  ? <span aria-hidden="true" className="workspace-avatar has-hue" style={{ "--avatar-h": clientHue(label) } as React.CSSProperties}>{clientInitials(label)}</span>
  : <span aria-hidden="true" className="workspace-avatar"><Layers3 size={14} /></span>;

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
          searchable nested menuLabel="Switch workspace" menuClassName="is-client-menu" menuHeight={560}
          searchPlaceholder="Search clients…" emptyLabel="No clients match your search"
          iconOf={clientAvatar}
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
    { href: "/dashboard", label: "Today", icon: LayoutDashboard, show: true },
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

/** Ads and Social: the channel's pages as one row of tabs at the top of the page (SEO has its own, SeoFlowBar). The only place these pages are listed. */
export function ChannelTabs({ counts, services }: { counts: Record<string, number>; services?: ServiceId[] | null }) {
  const { pathname } = useNavLocation();
  const channel = CHANNELS.find((c) => pathname === c.root || pathname.startsWith(c.root + "/"));
  const ref = useRef<HTMLDivElement>(null);
  const activeHref = channel ? activeMenuHref(channel.root, channel.items, pathname) : null;
  useEffect(() => { ref.current?.querySelector<HTMLElement>("[aria-current]")?.scrollIntoView({ inline: "center", block: "nearest" }); }, [activeHref]);
  if (!channel || channel.key === "seo" || channel.key === "paid" || !activeHref) return null; // SEO and Ads have their own step bars.
  const items = menuItems(channel).filter((i) => !services || channelOffered(services, channel.key, i.slug));
  return <div ref={ref} className="seo-flow is-seo no-print">
    <div className="seo-flow-top"><nav aria-label={`${channel.label} pages`} className="seo-flow-steps"><ol className="is-groups">
      {items.map((i) => { const href = itemHref(channel.root, i), n = counts[href] ?? 0; return <li key={href}><Link href={href} aria-current={activeHref === href ? "step" : undefined} className="seo-flow-step is-group">{i.label}{n > 0 && <span className="seo-flow-badge">{n}</span>}</Link></li>; })}
    </ol></nav></div>
  </div>;
}
