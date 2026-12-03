import {Select} from "@/components/select";
import { DateToolbar } from "@/components/date-toolbar";
import { selectedRange, rangeQuery } from "@/lib/date-range";
import { ClientField } from "@/components/client-field";
import Link from "@/components/client-link";
import { desc, eq, and, lte, gte, inArray } from "drizzle-orm";
import { db, reports, clients } from "@/lib/db";
import { clientOptions, findClient, one, selectedClientId, type SP } from "@/lib/queries";
import { clientGroupOf } from "@/lib/client-group-query";
import { groupByClient, leadOf } from "@/lib/client-groups";
import type { ReportData } from "@/lib/jobs/reports";
import { prettyDate, prettyRange } from "@/lib/dates";
import { PageHeader, Card, Badge, statusTone, Table, Empty, Flash, Field } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { BusinessName } from "@/components/client-options";
import { createReport } from "../actions";

export default async function ReportsPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  // One report per client: a client with several businesses is picked, listed and filtered as one.
  const options = groupByClient(await clientOptions()).map((g) => ({ id: leadOf(g.businesses).id, name: g.businesses.length > 1 ? `${g.name} (${g.businesses.length} businesses)` : g.name }));
  const business = await findClient(await selectedClientId(sp));
  const group = business ? await clientGroupOf(business) : null;
  const client = group ? { id: group.lead.id, name: group.name } : null;
  const status = one(sp.status);
  const {current}=selectedRange(sp,30);
  const list = await db
    .select({ r: reports, clientName: clients.name, clientGroup: clients.clientGroup })
    .from(reports)
    .innerJoin(clients, eq(reports.clientId, clients.id))
    .where(and(lte(reports.periodStart,current.end),gte(reports.periodEnd,current.start),group ? inArray(reports.clientId, group.businesses.map((b) => b.id)) : undefined, status ? eq(reports.status, status as "draft") : undefined))
    .orderBy(desc(reports.createdAt))
    .limit(100);

  return (
    <>
      <PageHeader
        title="Reports"
        description="Weekly & monthly client reports with AI-written summaries. A client with several businesses gets one report covering all of them. Drafts wait for your approval unless the client is on auto-send."
      />
      <DateToolbar defaultDays={30} description="Reports whose reporting period overlaps these dates" compare={false}/>
      <Flash sp={sp} />
      <div className="workflow-summary"><div><span>Reports in this view</span><strong>{list.length}</strong></div><div><span>Awaiting approval</span><strong>{list.filter(({r})=>r.status === "draft").length}</strong></div><div><span>Delivered</span><strong>{list.filter(({r})=>r.status === "sent").length}</strong></div><div><span>Need attention</span><strong>{list.filter(({r})=>r.status === "failed").length}</strong></div></div>
      <Card title="Generate a report" className="mb-6">
        <form action={createReport} className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="returnTo" value={client ? `/reports?client=${client.id}` : "/reports?client="} />
          <div className="w-64">
            <ClientField options={options} clientId={client?.id} />
          </div>
          <div className="w-48">
            <Field label="Type">
              <Select aria-label="Report type" name="type" className="input">
                <option value="weekly">Weekly (last 7 days)</option>
                <option value="monthly">Monthly (last month)</option>
              </Select>
            </Field>
          </div>
          <SubmitButton className="btn-primary" pendingText="Building report…">Generate</SubmitButton>
        </form>
      </Card>

      <div className="mb-4 flex flex-wrap gap-2 text-sm">
        {[["", "All"], ["draft", "Awaiting approval"], ["sent", "Sent"], ["failed", "Failed"]].map(([k, l]) => (
          <Link key={k} href={`/reports?${new URLSearchParams({ ...Object.fromEntries(rangeQuery(sp)), ...({ client: client?.id ?? "" }), ...(k ? { status: k } : {}) })}`} className={status === k || (!status && !k) ? "btn-primary btn-sm" : "btn btn-sm"}>
            {l}
          </Link>
        ))}
      </div>

      <Card padded={false}>
        {list.length ? (
          <Table head={["Client", "Type", "Period", "Status", "Created", ""]}>
            {list.map(({ r, clientName, clientGroup }) => {
              const d = r.data as Partial<ReportData>;
              const many = d.businesses?.length ?? 0;
              return (
              <tr key={r.id} className="hover:bg-gray-50">
                <td className="font-medium">{many ? <>{d.client?.name ?? clientName}<span className="block text-[10px] font-normal text-slate-400">{many} businesses</span></> : <BusinessName name={clientName} client={clientGroup} />}</td>
                <td className="capitalize">{r.type}</td>
                <td>{prettyRange({ start: r.periodStart, end: r.periodEnd })}</td>
                <td>
                  <Badge tone={statusTone(r.status)}>{r.status === "draft" ? "awaiting approval" : r.status}</Badge>
                  {r.error && <div className="mt-1 max-w-xs truncate text-xs text-red-600" title={r.error}>{r.error}</div>}
                </td>
                <td className="text-xs text-gray-500">{prettyDate(r.createdAt)}</td>
                <td className="text-right"><Link href={`/reports/${r.id}?client=${r.clientId}`} className="link">Open →</Link></td>
              </tr>
              );
            })}
          </Table>
        ) : (
          <div className="p-6"><Empty title="No reports yet">Generate one above — or they’re created automatically every Monday and on the 1st.</Empty></div>
        )}
      </Card>
    </>
  );
}
