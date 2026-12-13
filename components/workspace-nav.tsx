"use client";
import { useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { X } from "lucide-react";
import Link from "./client-link";
import { Glide } from "./glide";
import { toneClass, clientHue } from "@/lib/tones";
import { useNavLocation, startNavigation } from "./nav-progress";
import { useAllowed } from "./permissions";
import { rememberClient } from "@/lib/remember-client";
import { clientSwitchHref } from "@/lib/client-scope";
import { channelOffered, type ServiceId } from "@/lib/client-services";
import { workspaceTabs, workspaceTabOf, showsWorkspaceBar, REPORT_TABS, reportTabOf, clientInitials as initials } from "@/lib/workspace-nav";


/** When a client is selected: one row of tabs that makes every page part of that client's workspace. */
export function ClientWorkspaceBar({ client, services, counts }: { client: { id: string; name: string }; services: ServiceId[]; counts: Record<string, number> }) {
  const pathname = usePathname();
  const sp = useSearchParams();
  const router = useRouter();
  const canManage = useAllowed("manage_clients");
  const [pending, start] = useTransition();
  const nav = useNavLocation();
  if (!showsWorkspaceBar(pathname)) return null;
  const offer = { seo: channelOffered(services, "seo"), paid: channelOffered(services, "paid"), social: channelOffered(services, "social") };
  const tabs = workspaceTabs(client.id, offer, canManage);
  const active = workspaceTabOf(nav.pathname, client.id);
  const leave = () => { const href = clientSwitchHref(pathname, sp.toString(), null); startNavigation(href); start(async () => { await rememberClient(null); router.push(href); }); };
  return <div className="workspace-bar no-print" aria-busy={pending || undefined}>
    <Link href={`/clients/${client.id}`} className="workspace-chip" title={`${client.name} overview`}><span className="workspace-chip-avatar" aria-hidden="true" style={{ "--avatar-h": clientHue(client.name) } as React.CSSProperties}>{initials(client.name)}</span><span className="workspace-chip-name">{client.name}</span></Link>
    <nav aria-label={`${client.name} workspace`} className="workspace-tabs">
      <Glide className="glide-line" />
      {tabs.map((t) => {
        const n = t.badge === "approvals" ? counts["/inbox"] ?? 0 : t.badge === "tasks" ? counts["/tasks"] ?? 0 : 0;
        return <Link key={t.key} href={t.href} aria-current={active === t.key ? "page" : undefined} className={`workspace-tab ${toneClass(t.key)}`}>
          {t.label}{n > 0 && <span className={`workspace-tab-badge${t.badge === "tasks" ? " is-late" : ""}`} aria-label={t.badge === "tasks" ? `${n} overdue` : `${n} waiting`}>{n}</span>}
        </Link>;
      })}
    </nav>
    <button type="button" className="workspace-leave" onClick={leave} disabled={pending} title="Leave this client and see all clients"><X size={14} aria-hidden="true" /><span>All clients</span></button>
  </div>;
}

/** One Reports area: client reports, channel reports and the team's work report side by side. */
export function ReportsNav({ services }: { services: ServiceId[] | null }) {
  const { pathname } = useNavLocation();
  const active = reportTabOf(pathname);
  if (!active || /^\/reports\/[^/]+/.test(pathname)) return null;
  const tabs = REPORT_TABS.filter((t) => !("service" in t) || !services || channelOffered(services, t.service));
  return <nav aria-label="Reports" className="reports-nav no-print">
    {tabs.map((t) => <Link key={t.key} href={t.href} aria-current={active === t.key ? "page" : undefined}>{t.label}</Link>)}
  </nav>;
}
