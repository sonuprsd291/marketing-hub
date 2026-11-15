import Link from "next/link";
import { and, desc, eq } from "drizzle-orm";
import { db, alerts, clients } from "@/lib/db";
import { clientOptions, findClient, one, type SP } from "@/lib/queries";
import { prettyDate } from "@/lib/dates";
import { PageHeader, Card, Badge, statusTone, Table, Empty, Flash, Tabs } from "@/components/ui";
import { ClientPicker, SubmitButton } from "@/components/client-widgets";
import { resolveAlert } from "../actions";

export default async function AlertsPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const options = await clientOptions();
  const client = await findClient(one(sp.client));
  const showResolved = one(sp.view) === "resolved";
  const base: Record<string, string> = client ? { client: client.id } : {};
  const here = `/alerts?${new URLSearchParams({ ...base, ...(showResolved ? { view: "resolved" } : {}) })}`;

  const list = await db
    .select({ a: alerts, clientName: clients.name })
    .from(alerts)
    .innerJoin(clients, eq(alerts.clientId, clients.id))
    .where(and(eq(alerts.resolved, showResolved), client ? eq(alerts.clientId, client.id) : undefined))
    .orderBy(desc(alerts.createdAt))
    .limit(200);

  return (
    <>
      <PageHeader
        title="Alerts"
        description="Raised by the daily check: spend stopping, zero-lead days, CPL / CPC spikes, low CTR, budget overspend and organic traffic drops."
        actions={
          <>
            <ClientPicker clients={options} />
            {!showResolved && list.length > 0 && (
              <form action={resolveAlert}>
                {client && <input type="hidden" name="clientId" value={client.id} />}
                <input type="hidden" name="returnTo" value={here} />
                <SubmitButton className="btn" confirm="Resolve all open alerts in this view?">Resolve all</SubmitButton>
              </form>
            )}
          </>
        }
      />
      <Flash sp={sp} />
      <Tabs
        active={showResolved ? "resolved" : "open"}
        items={[
          { key: "open", label: "Open", href: `/alerts?${new URLSearchParams(base)}` },
          { key: "resolved", label: "Resolved", href: `/alerts?${new URLSearchParams({ ...base, view: "resolved" })}` },
        ]}
      />
      <Card padded={false}>
        {list.length ? (
          <Table head={["Severity", "Client", "Alert", "Day", ""]}>
            {list.map(({ a, clientName }) => (
              <tr key={a.id}>
                <td><Badge tone={statusTone(a.severity)}>{a.severity}</Badge></td>
                <td className="whitespace-nowrap"><Link href={`/clients/${a.clientId}`} className="font-medium hover:text-indigo-600">{clientName}</Link></td>
                <td className="text-gray-700">{a.message}</td>
                <td className="whitespace-nowrap text-xs text-gray-500">{a.day}<br />{prettyDate(a.createdAt)}</td>
                <td className="text-right">
                  {!a.resolved && (
                    <form action={resolveAlert}>
                      <input type="hidden" name="id" value={a.id} />
                      <input type="hidden" name="returnTo" value={here} />
                      <SubmitButton className="btn btn-sm">Resolve</SubmitButton>
                    </form>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <div className="p-6"><Empty title={showResolved ? "No resolved alerts" : "No open alerts — everything looks healthy"} /></div>
        )}
      </Card>
    </>
  );
}
