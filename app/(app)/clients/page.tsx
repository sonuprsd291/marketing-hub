import {Can} from "@/components/permissions";
import { DateToolbar } from "@/components/date-toolbar";
import { DataCoverage } from "@/components/data-coverage";
import { selectedRange } from "@/lib/date-range";
import Link from "@/components/client-link";
import { Plus } from "lucide-react";
import { asc, eq } from "drizzle-orm";
import { db, clients, siteConnections } from "@/lib/db";
import { prettyDate } from "@/lib/dates";
import { selectedClientId, type SP } from "@/lib/queries";
import { PageHeader, Flash } from "@/components/ui";
import { ClientDirectory } from "@/components/client-directory";

export default async function ClientsPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const selected = await selectedClientId(sp);
  const list = await db.select().from(clients).where(selected ? eq(clients.id, selected) : undefined).orderBy(asc(clients.name));
  const sites = await db.select({ clientId: siteConnections.clientId, provider: siteConnections.provider }).from(siteConnections);
  const business: Record<string,string> = { ecommerce: "Ecommerce / D2C", lead_gen: "Lead generation", local_service: "Local services", b2b: "B2B / wholesale" };
  const directory = list.map(c => ({ id: c.id, name: c.name, website: c.website, active: c.active, business: business[c.businessType] ?? "Lead generation", channels: [c.gscSiteUrl && "Search Console", c.ga4PropertyId && "Analytics", c.metaAdAccountId && "Meta Ads", c.googleAdsCustomerId && "Google Ads", c.facebookPageId && "Facebook", c.instagramAccountId && "Instagram", ...sites.filter(site => site.clientId === c.id).map(site => site.provider === "shopify" ? "Shopify" : "WordPress")].filter(Boolean) as string[], synced: prettyDate(c.lastSyncedAt), approval: !c.autoSendReports }));
  return <>
    <PageHeader title="Client portfolio" description="A dedicated workspace for every brand. All the context, none of the clutter." actions={<Can permission="manage_clients"><Link href="/clients/new" className="btn-primary"><Plus size={14}/>New client</Link></Can>}/>
    <DateToolbar description="Imported data coverage · directory shows all clients" compare={false}/>
    <DataCoverage clientIds={list.map(c=>c.id)} range={selectedRange(sp).current}/>
    <Flash sp={sp}/>
    <div className="portfolio-summary"><span><strong>{list.length}</strong> clients</span><span><strong>{list.filter(c=>c.active).length}</strong> active workspaces</span><span><strong>{list.filter(c=>c.businessType === "ecommerce").length}</strong> ecommerce</span></div>
    <ClientDirectory clients={directory}/>
  </>;
}
