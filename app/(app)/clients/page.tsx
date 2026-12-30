import {Can} from "@/components/permissions";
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
    <PageHeader title="Clients" description={`${groups} ${plural(groups,"client")}${list.length > groups ? `, ${list.length} businesses` : ""}. Pick one to open its workspace.`} actions={<Can permission="manage_clients"><Link href="/clients/new" className="btn-primary"><Plus size={14}/>New client</Link></Can>}/>
    <Flash sp={sp}/>
    <ClientDirectory clients={directory}/>
  </>;
}
