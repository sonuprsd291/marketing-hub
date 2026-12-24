import {Select} from "@/components/select";
import { DateToolbar } from "@/components/date-toolbar";
import { selectedRange, rangeQuery } from "@/lib/date-range";
import { ClientField } from "@/components/client-field";
import Link from "@/components/client-link";
import { inArray } from "drizzle-orm";
import { db, reports } from "@/lib/db";
import { reportPlaces } from "@/lib/report-queue";
import { placeLabel, placeTone, reportTab, REPORT_TABS, type ReportTab } from "@/lib/report-queue-rules";
import { clientOptions, findClient, one, selectedClientId, type SP } from "@/lib/queries";
import { clientGroupOf } from "@/lib/client-group-query";
import { groupByClient, leadOf } from "@/lib/client-groups";
import type { ReportData } from "@/lib/jobs/reports";
import { prettyDate, prettyRange } from "@/lib/dates";
import { PageHeader, Card, Badge, Table, Empty, Flash, Field } from "@/components/ui";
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
  const tab = reportTab(one(sp.status)), dated = tab === "sent" || tab === "all";
  const { current } = selectedRange(sp, 30);
  const places = await reportPlaces(group ? group.businesses.map((b) => b.id) : null);
  const n = { queue: places.filter((r) => r.place === "queue").length, not_sent: places.filter((r) => r.place === "not_sent").length };
  // Unsent reports are never hidden by the dates: only Sent and All follow them.
  const picked = places.filter((r) => (tab === "all" || r.place === tab) && (!dated || (r.periodStart <= current.end && r.periodEnd >= current.start))).slice(0, 100);
  const full = new Map(picked.length ? (await db.select({ id: reports.id, data: reports.data, error: reports.error, sentAt: reports.sentAt, sentBy: reports.sentBy }).from(reports).where(inArray(reports.id, picked.map((r) => r.id)))).map((r) => [r.id, r]) : []);
  const href = (t: ReportTab) => `/reports?${new URLSearchParams({ ...Object.fromEntries(rangeQuery(sp)), client: client?.id ?? "", status: t })}`;
  const EMPTY: Record<ReportTab, [string, string]> = {
    queue: ["Nothing to review", "The latest weekly and monthly report of each client appears here every Monday and on the 1st. Nothing is sent until a person approves it."],
    sent: ["No reports sent in these dates", "Pick other dates to see earlier ones."],
    not_sent: ["No older unsent reports", "When a newer report is made, the older unsent one is kept here."],
    all: ["No reports in these dates", "Generate one above, or pick other dates."],
  };

  return (
    <>
      <PageHeader
        title="Reports"
        description="Weekly & monthly client reports with AI-written summaries. A client with several businesses gets one report covering all of them. Nothing is emailed to a client until a person approves it."
      />
      {dated && <DateToolbar defaultDays={30} description="Reports whose reporting period overlaps these dates" compare={false}/>}
      <Flash sp={sp} />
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
        {REPORT_TABS.map(([k, l]) => (
          <Link key={k} href={href(k)} aria-current={tab === k ? "page" : undefined} className={tab === k ? "btn-primary btn-sm" : "btn btn-sm"}>
            {l}{k === "queue" || k === "not_sent" ? ` (${n[k]})` : ""}
          </Link>
        ))}
      </div>

      {tab === "not_sent" && <p className="mb-3 text-xs text-slate-500">A newer report replaced these before they were sent. They are kept, and can still be opened.</p>}
      <Card padded={false}>
        {picked.length ? (
          <Table head={["Client", "Type", "Period", "Status", "Created", ""]}>
            {picked.map((r) => {
              const f = full.get(r.id), d = (f?.data ?? {}) as Partial<ReportData>;
              const many = d.businesses?.length ?? 0;
              return (
              <tr key={r.id} className="hover:bg-gray-50">
                <td className="font-medium">{many ? <>{d.client?.name ?? r.name}<span className="block text-[10px] font-normal text-slate-400">{many} businesses</span></> : <BusinessName name={r.name} client={r.clientGroup} />}</td>
                <td className="capitalize">{r.type}</td>
                <td>{prettyRange({ start: r.periodStart, end: r.periodEnd })}</td>
                <td>
                  <Badge tone={placeTone(r.place, r.status)}>{placeLabel(r.place, r.status)}</Badge>
                  {r.place === "sent" && f?.sentAt && <div className="mt-1 text-xs text-gray-500">{prettyDate(f.sentAt)}{f.sentBy ? ` by ${f.sentBy}` : ""}</div>}
                  {f?.error && <div className="mt-1 max-w-xs truncate text-xs text-red-600" title={f.error}>{f.error}</div>}
                </td>
                <td className="text-xs text-gray-500">{prettyDate(r.createdAt)}</td>
                <td className="text-right"><Link href={`/reports/${r.id}?client=${r.clientId}`} className={r.place === "queue" ? "btn-primary btn-sm" : "link"}>{r.place === "queue" ? "Review and send" : "Open →"}</Link></td>
              </tr>
              );
            })}
          </Table>
        ) : (
          <div className="p-6"><Empty title={EMPTY[tab][0]}>{EMPTY[tab][1]}</Empty></div>
        )}
      </Card>
    </>
  );
}
