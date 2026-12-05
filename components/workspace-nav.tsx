"use client";
import { useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { X } from "lucide-react";
import Link from "./client-link";
import { useAllowed } from "./permissions";
import { setActiveClient } from "@/app/(app)/actions";
import { clientSwitchHref } from "@/lib/client-scope";
import { channelOffered, type ServiceId } from "@/lib/client-services";
import { clientLinks, clientLinkOf, showsWorkspaceBar, REPORT_TABS, reportTabOf, clientInitials as initials } from "@/lib/workspace-nav";


/** When a client is selected: a slim header with whose data this is, their overview and setup, and a way back to all clients. */
export function ClientWorkspaceBar({ client }: { client: { id: string; name: string } }) {
  const pathname = usePathname();
  const sp = useSearchParams();
  const router = useRouter();
  const canManage = useAllowed("manage_clients");
  const [pending, start] = useTransition();
  if (!showsWorkspaceBar(pathname)) return null;
  const active = clientLinkOf(pathname, client.id);
  const leave = () => start(async () => { await setActiveClient(null); router.push(clientSwitchHref(pathname, sp.toString(), null)); });
  return <div className="workspace-bar no-print" aria-busy={pending || undefined}>
    <span className="workspace-chip"><span className="workspace-chip-avatar" aria-hidden="true">{initials(client.name)}</span><span className="workspace-chip-name">{client.name}</span></span>
    <nav aria-label={client.name} className="workspace-tabs">
      {clientLinks(client.id, canManage).map((t) => <Link key={t.key} href={t.href} aria-current={active === t.key ? "page" : undefined} className="workspace-tab">{t.label}</Link>)}
    </nav>
    <button type="button" className="workspace-leave" onClick={leave} disabled={pending} title="Leave this client and see all clients"><X size={14} aria-hidden="true" /><span>All clients</span></button>
  </div>;
}

/** One Reports area: client reports, channel reports and the team's work report side by side. */
export function ReportsNav({ services }: { services: ServiceId[] | null }) {
  const pathname = usePathname();
  const active = reportTabOf(pathname);
  if (!active || /^\/reports\/[^/]+/.test(pathname)) return null;
  const tabs = REPORT_TABS.filter((t) => !("service" in t) || !services || channelOffered(services, t.service));
  return <nav aria-label="Reports" className="reports-nav no-print">
    {tabs.map((t) => <Link key={t.key} href={t.href} aria-current={active === t.key ? "page" : undefined}>{t.label}</Link>)}
  </nav>;
}
