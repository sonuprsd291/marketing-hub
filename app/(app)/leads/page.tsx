import { inArray } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { db, clientIntegrations } from "@/lib/db";
import { activeClients, findClient, selectedClientId, type SP } from "@/lib/queries";
import { selectedRange } from "@/lib/date-range";
import { prettyRange } from "@/lib/dates";
import { crmResults } from "@/lib/crm-sync";
import { LEAD_PROVIDERS, leadSourcesLabel, sortLeadRows, type LeadRow } from "@/lib/leads-overview";
import { money, num } from "@/lib/format";
import { PageHeader, Card, Table, Empty } from "@/components/ui";
import { DateToolbar } from "@/components/date-toolbar";
import { LeadResults } from "@/components/lead-results";
import { Can } from "@/components/permissions";
import Link from "@/components/client-link";

/** Leads from the Business Suite (CRM) and IndiaMART: one client in detail, or every client side by side. */
export default async function LeadsPage({ searchParams }: { searchParams: SP }) {
  await requireUser();
  const sp = await searchParams;
  const client = await findClient(await selectedClientId(sp));
  const { current, previous } = selectedRange(sp);
  const header = <>
    <PageHeader title="Leads" description={`Enquiries and sales from the Business Suite and IndiaMART, plus Google listing results · ${prettyRange(current)}`} />
    <DateToolbar description="Leads by the date they came in" />
  </>;

  if (client) {
    const results = await LeadResults({ client, range: current, prev: previous });
    return <div>{header}{results ?? <Card><Empty title={`No lead sources for ${client.name} yet`}>Connect the Business Suite or IndiaMART to see leads, sales and cost per lead here.<Can permission="manage_clients"><div className="mt-4"><Link href={`/clients/${client.id}/edit#lead-sources`} className="btn-primary">Connect in Client setup</Link></div></Can></Empty></Card>}</div>;
  }

  const clients = await activeClients();
  const links = clients.length ? await db.select({ clientId: clientIntegrations.clientId, provider: clientIntegrations.provider }).from(clientIntegrations).where(inArray(clientIntegrations.provider, [...LEAD_PROVIDERS])) : [];
  const by = new Map<string, string[]>();
  for (const l of links) by.set(l.clientId, [...(by.get(l.clientId) ?? []), l.provider]);
  const connected = clients.filter((c) => by.has(c.id)), missing = clients.filter((c) => !by.has(c.id));
  // One client's failure (e.g. a bad row) shouldn't hide everyone else's leads.
  const rows: LeadRow[] = sortLeadRows((await Promise.all(connected.map(async (c) => {
    const r = await crmResults(c.id, current).catch(() => null);
    return { id: c.id, name: c.name, leads: r?.total.leads ?? 0, won: r?.total.won ?? 0, wonValue: r?.total.wonValue ?? 0, currency: c.currency, sources: leadSourcesLabel(by.get(c.id) ?? []) };
  }))));

  return <div>{header}
    <Card title={`Leads by client (${rows.length})`} padded={false}>
      {rows.length ? <Table head={["Client", "From", "Leads", "Won", "Won value", ""]} align={["left", "left", "right", "right", "right", "right"]}>
        {rows.map((r) => <tr key={r.id}>
          <td className="font-medium">{r.name}</td><td className="text-slate-500">{r.sources}</td>
          <td className="text-right">{num(r.leads)}</td><td className="text-right">{num(r.won)}</td><td className="text-right">{money(r.wonValue, r.currency)}</td>
          <td className="text-right"><Link href={`/leads?client=${r.id}`} className="link text-sm">Details</Link></td>
        </tr>)}
      </Table> : <div className="p-5"><Empty title="No lead sources connected">Connect the Business Suite or IndiaMART in a client&apos;s setup (Connections tab) to see their leads here.</Empty></div>}
    </Card>
    {missing.length > 0 && rows.length > 0 && <p className="mt-4 text-sm text-slate-500">Not connected: {missing.map((c, i) => <span key={c.id}>{i ? ", " : ""}<Link href={`/clients/${c.id}/edit#lead-sources`} className="link">{c.name}</Link></span>)}</p>}
  </div>;
}
