"use client";
import {Select} from "@/components/select";

import {Can} from "./permissions";
import { useState } from "react";
import { Search, LayoutGrid, List, SlidersHorizontal } from "lucide-react";
import { ClientIcon } from "./client-avatar";
import Link from "./client-link";
import { Badge, Empty, Table } from "./ui";
import { plural } from "@/lib/format";
import { groupByClient } from "@/lib/client-groups";

type DirectoryClient = { id: string; name: string; client: string; website: string | null; active: boolean; business: string; channels: string[]; synced: string; approval: boolean };
export function ClientDirectory({ clients }: { clients: DirectoryClient[] }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [view, setView] = useState<"grid" | "table">("grid");
  const list = clients.filter(c => `${c.name} ${c.client} ${c.website ?? ""} ${c.business}`.toLowerCase().includes(query.toLowerCase()) && (status === "all" || c.active === (status === "active")));
  // One client can own several businesses: group the cards by client. Each business carries its client name as `clientGroup`.
  const groups = groupByClient(list.map(c => ({ ...c, clientGroup: c.client })));
  return <>
    <div className="directory-toolbar"><div className="directory-search"><Search size={15}/><input aria-label="Search clients" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search clients or websites…"/></div><label className="directory-filter"><SlidersHorizontal size={13}/><Select aria-label="Filter clients by status" value={status} onChange={e => setStatus(e.target.value)}><option value="all">All statuses</option><option value="active">Active</option><option value="paused">Paused</option></Select></label><div className="view-toggle" aria-label="Directory view"><button onClick={() => setView("grid")} aria-pressed={view === "grid"} aria-label="Grid view"><LayoutGrid size={15}/></button><button onClick={() => setView("table")} aria-pressed={view === "table"} aria-label="Table view"><List size={16}/></button></div></div>
    {!list.length ? <Empty title={clients.length ? "No matching clients" : "Your next great partnership starts here"}>{clients.length ? "Try a different search or status filter." : <Link href="/clients/new" className="link">Add your first client</Link>}</Empty> : view === "grid" ? <div className="client-cards">{groups.flatMap(g => g.businesses.map(c => <Link key={c.id} href={`/clients/${c.id}`} className="client-card"><span className="portfolio-avatar">{c.name.split(" ").slice(0,2).map(w=>w[0]).join("").toUpperCase()}<ClientIcon id={c.id} website={c.website}/></span><span className="client-card-text"><strong>{c.name}</strong><small>{g.businesses.length > 1 ? g.name : c.business}</small></span>{!c.active ? <Badge>Paused</Badge> : !c.channels.length && <Badge tone="amber">Not connected</Badge>}</Link>))}</div> : <div className="hub-card"><Table head={["Business", "Client", "Type", "Channels", "Status", "Last sync", ""]}>{groups.flatMap(g => g.businesses).map(c => <tr key={c.id}><td><Link className="font-medium" href={`/clients/${c.id}`}>{c.name}</Link></td><td className="text-slate-500">{c.client}</td><td className="text-slate-500">{c.business}</td><td><div className="flex flex-wrap gap-1">{c.channels.map(channel => <Badge key={channel}>{channel}</Badge>)}</div></td><td><Badge tone={c.active ? "green" : "gray"}>{c.active ? "Active" : "Paused"}</Badge></td><td className="text-slate-400">{c.synced}</td><td><Can permission="manage_clients"><Link href={`/clients/${c.id}/edit`} className="link">Manage</Link></Can></td></tr>)}</Table></div>}
    <p className="mt-5 text-[10px] text-slate-400">Showing {list.length} of {clients.length} {plural(clients.length,"business","businesses")} across {groups.length} {plural(groups.length,"client")}</p>
  </>;
}
