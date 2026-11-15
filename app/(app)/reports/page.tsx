import Link from "next/link";
import { desc, eq, and } from "drizzle-orm";
import { db, reports, clients } from "@/lib/db";
import { clientOptions, findClient, one, type SP } from "@/lib/queries";
import { prettyDate, prettyRange } from "@/lib/dates";
import { PageHeader, Card, Badge, statusTone, Table, Empty, Flash, Field } from "@/components/ui";
import { ClientPicker, SubmitButton } from "@/components/client-widgets";
import { createReport } from "../actions";

export default async function ReportsPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const options = await clientOptions();
  const client = await findClient(one(sp.client));
  const status = one(sp.status);
  const list = await db
    .select({ r: reports, clientName: clients.name })
    .from(reports)
    .innerJoin(clients, eq(reports.clientId, clients.id))
    .where(and(client ? eq(reports.clientId, client.id) : undefined, status ? eq(reports.status, status as "draft") : undefined))
    .orderBy(desc(reports.createdAt))
    .limit(100);

  return (
    <>
      <PageHeader
        title="Reports"
        description="Weekly & monthly client reports with AI-written summaries. Drafts wait for your approval unless the client is on auto-send."
        actions={<ClientPicker clients={options} />}
      />
      <Flash sp={sp} />
      <Card title="Generate a report" className="mb-6">
        <form action={createReport} className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="returnTo" value="/reports" />
          <div className="w-64">
            <Field label="Client">
              <select name="clientId" required defaultValue={client?.id ?? ""} className="input">
                <option value="">Select client…</option>
                {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </Field>
          </div>
          <div className="w-48">
            <Field label="Type">
              <select name="type" className="input">
                <option value="weekly">Weekly (last 7 days)</option>
                <option value="monthly">Monthly (last month)</option>
              </select>
            </Field>
          </div>
          <SubmitButton className="btn-primary" pendingText="Building report…">Generate</SubmitButton>
        </form>
      </Card>

      <div className="mb-3 flex gap-2 text-sm">
        {[["", "All"], ["draft", "Awaiting approval"], ["sent", "Sent"], ["failed", "Failed"]].map(([k, l]) => (
          <Link key={k} href={`/reports?${new URLSearchParams({ ...(client ? { client: client.id } : {}), ...(k ? { status: k } : {}) })}`} className={status === k || (!status && !k) ? "btn-primary btn-sm" : "btn btn-sm"}>
            {l}
          </Link>
        ))}
      </div>

      <Card padded={false}>
        {list.length ? (
          <Table head={["Client", "Type", "Period", "Status", "Created", ""]}>
            {list.map(({ r, clientName }) => (
              <tr key={r.id} className="hover:bg-gray-50">
                <td className="font-medium">{clientName}</td>
                <td className="capitalize">{r.type}</td>
                <td>{prettyRange({ start: r.periodStart, end: r.periodEnd })}</td>
                <td>
                  <Badge tone={statusTone(r.status)}>{r.status === "draft" ? "awaiting approval" : r.status}</Badge>
                  {r.error && <div className="mt-1 max-w-xs truncate text-xs text-red-600" title={r.error}>{r.error}</div>}
                </td>
                <td className="text-xs text-gray-500">{prettyDate(r.createdAt)}</td>
                <td className="text-right"><Link href={`/reports/${r.id}`} className="link">Open →</Link></td>
              </tr>
            ))}
          </Table>
        ) : (
          <div className="p-6"><Empty title="No reports yet">Generate one above — or they’re created automatically every Monday and on the 1st.</Empty></div>
        )}
      </Card>
    </>
  );
}
