import {Can} from "@/components/permissions";
import { DateToolbar } from "@/components/date-toolbar";
import { DataCoverage } from "@/components/data-coverage";
import { selectedRange } from "@/lib/date-range";
import Link from "@/components/client-link";
import { Plus } from "lucide-react";
import { asc } from "drizzle-orm";
import { db, clients, siteConnections } from "@/lib/db";
import { prettyDate } from "@/lib/dates";
import type { SP } from "@/lib/queries";
import { plural } from "@/lib/format";
import { PageHeader, Flash } from "@/components/ui";
import { ClientDirectory } from "@/components/client-directory";
import { clientOf, groupByClient } from "@/lib/client-groups";

export default async function ClientsPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  // The portfolio always lists every client, whichever workspace is selected in the menu.
  const list = await db.select().from(clients).orderBy(asc(clients.name));
  const sites = await db.select({ clientId: siteConnections.clientId, provider: siteConnections.provider }).from(siteConnections);
  const business: Record<string,string> = { ecommerce: "Ecommerce / D2C", lead_gen: "Lead generation", local_service: "Local services", b2b: "B2B / wholesale" };
  const directory = list.map(c => ({ id: c.id, name: c.name, client: clientOf(c), website: c.website, active: c.active, business: business[c.businessType] ?? "Lead generation", channels: [c.gscSiteUrl && "Search Console", c.ga4PropertyId && "Analytics", c.metaAdAccountId && "Meta Ads", c.googleAdsCustomerId && "Google Ads", c.facebookPageId && "Facebook", c.instagramAccountId && "Instagram", ...sites.filter(site => site.clientId === c.id).map(site => site.provider === "shopify" ? "Shopify" : "WordPress")].filter(Boolean) as string[], synced: prettyDate(c.lastSyncedAt), approval: !c.autoSendReports }));
  const groups = groupByClient(list).length;
  return <>
    <PageHeader title="Client portfolio" description="A dedicated workspace for every business, grouped by the client that owns it." actions={<Can permission="manage_clients"><Link href="/clients/new" className="btn-primary"><Plus size={14}/>New client</Link></Can>}/>
    <DateToolbar description="Imported data coverage · directory shows all clients" compare={false}/>
    <DataCoverage clientIds={list.map(c=>c.id)} range={selectedRange(sp).current}/>
    <Flash sp={sp}/>
    <div className="portfolio-summary"><span><strong>{groups}</strong> {plural(groups,"client")}</span><span><strong>{list.length}</strong> {plural(list.length,"business","businesses")}</span><span><strong>{list.filter(c=>c.active).length}</strong> active {plural(list.filter(c=>c.active).length,"workspace")}</span><span><strong>{list.filter(c=>c.businessType === "ecommerce").length}</strong> ecommerce</span></div>
    <ClientDirectory clients={directory}/>
  </>;
}
