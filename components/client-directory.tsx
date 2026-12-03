"use client";
import {Select} from "@/components/select";

import {Can} from "./permissions";
import { useState } from "react";
import { Search, LayoutGrid, List, ArrowUpRight, SlidersHorizontal, Globe2 } from "lucide-react";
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
    {!list.length ? <Empty title={clients.length ? "No matching clients" : "Your next great partnership starts here"}>{clients.length ? "Try a different search or status filter." : <Link href="/clients/new" className="link">Add your first client</Link>}</Empty> : view === "grid" ? groups.map(g => <section key={g.name} className="portfolio-group" aria-label={g.name}><h2 className="portfolio-group-title">{g.name}<span>{g.businesses.length} {plural(g.businesses.length,"business","businesses")}</span></h2><div className="client-portfolio">{g.businesses.map(c => <article key={c.id} className="portfolio-card"><div className="portfolio-top"><span className="portfolio-avatar">{c.name.split(" ").slice(0,2).map(w=>w[0]).join("").toUpperCase()}</span><div className="min-w-0"><h2 className="truncate">{c.name}</h2><p>{c.business}</p></div><span className="ml-auto"><Badge tone={c.active ? "green" : "gray"}>{c.active ? "Active" : "Paused"}</Badge></span></div><p className="mb-4 flex items-center gap-2 truncate text-[11px] text-slate-400"><Globe2 size={13}/>{c.website?.replace(/^https?:\/\//, "").replace(/\/$/, "") || "Website not added"}</p><div className="flex min-h-12 flex-wrap content-start gap-1.5">{c.channels.length ? c.channels.map(channel => <Badge key={channel}>{channel}</Badge>) : <span className="text-xs text-slate-400">Connect a channel to get started</span>}</div><div className="portfolio-meta"><span>{c.approval ? "Approval required" : "Auto reports enabled"}</span><span>Synced {c.synced}</span></div><Link href={`/clients/${c.id}`} className="btn">Open workspace<ArrowUpRight size={13}/></Link></article>)}</div></section>) : <div className="hub-card"><Table head={["Business", "Client", "Type", "Channels", "Status", "Last sync", ""]}>{groups.flatMap(g => g.businesses).map(c => <tr key={c.id}><td><Link className="font-medium" href={`/clients/${c.id}`}>{c.name}</Link></td><td className="text-slate-500">{c.client}</td><td className="text-slate-500">{c.business}</td><td><div className="flex flex-wrap gap-1">{c.channels.map(channel => <Badge key={channel}>{channel}</Badge>)}</div></td><td><Badge tone={c.active ? "green" : "gray"}>{c.active ? "Active" : "Paused"}</Badge></td><td className="text-slate-400">{c.synced}</td><td><Can permission="manage_clients"><Link href={`/clients/${c.id}/edit`} className="link">Manage</Link></Can></td></tr>)}</Table></div>}
    <p className="mt-5 text-[10px] text-slate-400">Showing {list.length} of {clients.length} {plural(clients.length,"business","businesses")} across {groups.length} {plural(groups.length,"client")}</p>
  </>;
}
