import { Select } from "@/components/select";
import { ClientField } from "@/components/client-field";
import Link from "@/components/client-link";
import { ChevronRight, Plus } from "lucide-react";
import { inArray } from "drizzle-orm";
import { db, reports } from "@/lib/db";
import { reportPlaces } from "@/lib/report-queue";
import { reportSections, reportTab, REPORT_TABS, type ReportTab } from "@/lib/report-queue-rules";
import { clientOptions, findClient, one, selectedClientId, type SP } from "@/lib/queries";
import { clientGroupOf } from "@/lib/client-group-query";
import { groupByClient, leadOf } from "@/lib/client-groups";
import type { ReportData } from "@/lib/jobs/reports";
import { prettyDate, prettyRange } from "@/lib/dates";
import { count } from "@/lib/format";
import { PageHeader, Empty, Flash, Field } from "@/components/ui";
import { Can } from "@/components/permissions";
import { SubmitButton } from "@/components/client-widgets";
import { createReport } from "../actions";

const PAGE = 50;
const EMPTY: Record<ReportTab, [string, string]> = {
  queue: ["Nothing to review", "The latest weekly and monthly report of each client appears here as soon as it is made."],
  sent: ["No reports sent yet", "A report moves here once you send it to the client."],
  not_sent: ["No older unsent reports", "When a newer report is made, the older unsent one is kept here."],
};

/** Client reports: what waits to be sent, what went out, and older ones kept for reference. */
export default async function ReportsPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  // One report per client: a client with several businesses is picked, listed and filtered as one.
  const options = groupByClient(await clientOptions()).map((g) => ({ id: leadOf(g.businesses).id, name: g.businesses.length > 1 ? `${g.name} (${g.businesses.length} businesses)` : g.name }));
  const business = await findClient(await selectedClientId(sp));
  const group = business ? await clientGroupOf(business) : null;
  const client = group ? { id: group.lead.id, name: group.name } : null;
  const tab = reportTab(one(sp.status)), limit = Math.min(Math.max(Number(one(sp.show)) || PAGE, PAGE), 1000);
  const places = await reportPlaces(group ? group.businesses.map((b) => b.id) : null);
  const inTab = (t: ReportTab) => places.filter((r) => r.place === t);
  const all = reportSections(inTab(tab), tab).flatMap((s) => s.rows), shown = all.slice(0, limit), waiting = inTab("queue").length;
  const full = new Map(shown.length ? (await db.select({ id: reports.id, data: reports.data, error: reports.error, sentAt: reports.sentAt, sentBy: reports.sentBy }).from(reports).where(inArray(reports.id, shown.map((r) => r.id)))).map((r) => [r.id, r]) : []);
  const href = (t: ReportTab, show?: number) => `/reports?${new URLSearchParams({ client: client?.id ?? "", status: t, ...(show ? { show: String(show) } : {}) })}`;

  return <>
    <PageHeader title="Reports" description={`${client ? client.name : "All clients"} · ${waiting ? `${count(waiting, "report")} to review. Nothing is sent until you press send.` : "Nothing is waiting to be sent."}`}
      actions={<><Can permission="generate_reports"><details className="report-new">
        <summary className="btn"><Plus size={14} aria-hidden="true" /> New report</summary>
        <form action={createReport} className="report-new-body">
          <input type="hidden" name="returnTo" value={`/reports?client=${client?.id ?? ""}`} />
          <ClientField options={options} clientId={client?.id} />
          <Field label="Covers"><Select aria-label="Report type" name="type" className="input"><option value="weekly">Last 7 days (weekly)</option><option value="monthly">Last month (monthly)</option></Select></Field>
          <SubmitButton className="btn-primary" pendingText="Making the report…">Make report</SubmitButton>
        </form>
      </details></Can>{tab === "queue" && all[0] && <Link href={`/reports/${all[0].id}?client=${all[0].clientId}`} className="btn-primary">Start reviewing</Link>}</>} />
    <Flash sp={sp} />
    <nav className="task-chips mb-4" aria-label="Show">
      {REPORT_TABS.map(([k, l]) => <Link key={k} href={href(k)} aria-current={tab === k ? "page" : undefined} className={`task-chip${tab === k ? " is-active" : ""}`}>{l}<span>{inTab(k).length}</span></Link>)}
    </nav>
    {shown.length ? <div className="task-list">
      {reportSections(shown, tab).map((s) => <section key={s.key} className="task-section" aria-label={s.label}>
        <h2 className="task-section-head">{s.label}<span>{s.rows.length}</span></h2>
        <div className={tab === "queue" ? "report-cards" : undefined}>{s.rows.map((r) => {
          const f = full.get(r.id), d = (f?.data ?? {}) as Partial<ReportData>, many = d.businesses?.length ?? 0;
          return <Link key={r.id} href={`/reports/${r.id}?client=${r.clientId}`} className="report-row">
            <span className="report-row-main">
              <strong>{many ? d.client?.name ?? r.client : r.name}</strong>
              <small>{tab !== "queue" && `${r.type === "monthly" ? "Monthly" : "Weekly"} · `}{prettyRange({ start: r.periodStart, end: r.periodEnd })}{many ? ` · ${many} businesses` : ""}</small>
              {tab === "queue" && r.status === "failed" && <small className="is-bad">Didn&apos;t send{f?.error ? `: ${f.error}` : ". Open it to try again."}</small>}
            </span>
            {tab === "queue" ? <ChevronRight size={18} aria-hidden="true" />
              : <><span className="report-row-side">{tab === "sent" ? `Sent ${prettyDate(f?.sentAt ?? null)}${f?.sentBy ? ` by ${f.sentBy}` : ""}` : `Made ${prettyDate(r.createdAt)}`}</span><ChevronRight size={16} className="text-slate-400 max-sm:hidden" aria-hidden="true" /></>}
          </Link>;
        })}</div>
      </section>)}
      {all.length > shown.length && <p className="text-center"><Link href={href(tab, limit + PAGE)} className="btn">Show more ({all.length - shown.length} left)</Link></p>}
    </div> : <div className="hub-card p-6"><Empty title={EMPTY[tab][0]}>{EMPTY[tab][1]}</Empty></div>}
  </>;
}
