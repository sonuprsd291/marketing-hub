import { and, eq, inArray } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db, reports, clients } from "@/lib/db";
import { reportHtml, reportRecipients, type ReportData } from "@/lib/jobs/reports";
import { isConfigured } from "@/lib/settings";
import { prettyDate, prettyRange } from "@/lib/dates";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { requireUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { summaryHtml } from "@/lib/report-html";
import { withoutAiNotes } from "@/lib/report-plain-rules";
import { clientGroupOf } from "@/lib/client-group-query";
import { PageHeader, Card, Badge, Flash } from "@/components/ui";
import { completeNow, reportPlaces, waitingReports } from "@/lib/report-queue";
import { placeLabel, placeTone } from "@/lib/report-queue-rules";
import { ReportFrame } from "@/components/report-frame";
import { SubmitButton } from "@/components/client-widgets";
import { createReport, saveReportSummary, saveTeamSummary, sendReportNow, deleteReport } from "../../actions";

const FORMAT_NOTE = <small className="field-note">Start a line with <code>###</code> for a heading or <code>-</code> for a bullet. Put <code>**</code> on both sides of a word to make it bold.</small>;

export default async function ReportPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const sp = await searchParams;
  // The team view (every drop, causes, risk) is for the agency only: viewers never see it.
  const user = await requireUser(), team = hasPermission(user.role, "generate_reports");
  const canEdit = hasPermission(user.role, "edit_content");
  const view = team && sp.view === "team" ? "team" : canEdit && sp.view === "edit" ? "edit" : "client";
  const selected = await findClient(await selectedClientId(sp));
  // A report of a multi-business client opens from any of its businesses' workspaces.
  const scope = selected ? (await clientGroupOf(selected)).businesses.map((b) => b.id) : null;
  const r = await db.query.reports.findFirst({ where: and(eq(reports.id, id), scope ? inArray(reports.clientId, scope) : undefined) });
  if (!r) notFound();
  const c = (await db.query.clients.findFirst({ where: eq(clients.id, r.clientId) }))!;
  const group = await clientGroupOf(c);
  const places = await reportPlaces(group.businesses.map((b) => b.id)), place = places.find((x) => x.id === r.id)?.place ?? "queue";
  const latest = place === "not_sent" ? places.find((x) => x.type === r.type) : null;
  // Made on the 1st, a monthly report misses the last days of the month: Google sends them two to three days later.
  const again = place === "queue" && team && await completeNow(r, group.businesses);
  const waiting = (await waitingReports(null)).filter((x) => x.id !== r.id), next = r.status === "sent" ? waiting[0] : null;
  const d = r.data as Partial<ReportData>;
  const name = d.client?.name || c.name;
  const html = await reportHtml(r, c);
  const to = reportRecipients(group.businesses);
  const base = `/reports/${r.id}?client=${r.clientId}`;
  const here = view === "client" ? base : `${base}&view=${view}`;
  const type = r.type === "weekly" ? "Weekly" : "Monthly", sent = r.status === "sent";
  const ready = to.length > 0 && await isConfigured.smtp();
  const tabs = [["client", "Report"], ...(canEdit ? [["edit", "Edit summary"]] : []), ...(team ? [["team", "Team notes"]] : [])];

  return <>
    <PageHeader title={name} description={<>{type} report · {prettyRange({ start: r.periodStart, end: r.periodEnd })}{d.businesses?.length ? ` · covers ${d.businesses.map((b) => b.name).join(", ")}` : ""} <Badge tone={placeTone(place, r.status)}>{placeLabel(place, r.status)}</Badge></>}
      actions={<>
        <a href={`/api/reports/${r.id}/html`} target="_blank" className="btn">Open / save as PDF</a>
        <form action={deleteReport}><input type="hidden" name="id" value={r.id} /><SubmitButton permission="delete_content" className="btn-danger" confirm="Delete this report?">Delete</SubmitButton></form>
      </>} />
    <Flash sp={sp} />

    <section className={`report-send${sent ? " is-sent" : !ready || latest || r.error ? " is-warn" : ""}`} aria-label="Send to client">
      <div className="min-w-0">
        <strong>{sent ? `Sent ${prettyDate(r.sentAt)}${r.sentBy ? ` by ${r.sentBy}` : ""}` : latest ? "This is an older report" : r.error ? "This report didn't send" : ready ? "Read it, then send it to the client" : "Not ready to send yet"}</strong>
        {r.error && <p className="is-bad">{r.error}</p>}
        {!to.length ? <p>No email address is saved for this client&apos;s reports. <a className="link" href={`/clients/${r.clientId}/edit`}>Add one in client settings</a>.</p>
          : !ready ? <p>Email isn&apos;t set up yet. <a className="link" href="/settings?tab=connections">Add your email details in Settings</a>.</p>
          : <p>{sent ? `To ${r.sentTo}` : `Goes to ${to.join(", ")}`}</p>}
        {latest && <p><a className="link" href={`/reports/${latest.id}?client=${latest.clientId}`}>Open the latest one</a> ({prettyRange({ start: latest.periodStart, end: latest.periodEnd })}).</p>}
      </div>
      <div className="report-send-actions">
        {next && <a className="btn-primary" href={`/reports/${next.id}?client=${next.clientId}`}>Next: {next.client}</a>}
        {ready && <form action={sendReportNow}>
          <input type="hidden" name="id" value={r.id} /><input type="hidden" name="returnTo" value={base} />
          {sent && <input type="hidden" name="resend" value="1" />}
          <SubmitButton permission="send_reports" className={sent || latest ? "btn" : "btn-primary"} pendingText="Sending…" confirm={`${latest ? "This is an older report. " : ""}Email this report to ${to.join(", ")}?`}>{sent ? "Send again" : "Send to client"}</SubmitButton>
        </form>}
      </div>
    </section>

    {again && <div role="note" className="setup-notice"><span><strong>Google has sent the rest of the month.</strong> This report was made before that, so its search figures stop a few days early. Make it again before you send it. The summary is written new too.</span>
      <form action={createReport}><input type="hidden" name="clientId" value={r.clientId} /><input type="hidden" name="type" value="monthly" /><input type="hidden" name="returnTo" value={base} /><SubmitButton permission="generate_reports" className="btn-primary btn-sm" pendingText="Making the report…">Make it again</SubmitButton></form></div>}

    {tabs.length > 1 && <nav className="task-chips mb-4" aria-label="Report views">
      {tabs.map(([v, label]) => <a key={v} href={v === "client" ? base : `${base}&view=${v}`} aria-current={view === v ? "page" : undefined} className={`task-chip${view === v ? " is-active" : ""}`}>{label}</a>)}
    </nav>}

    {view === "client" ? <div className="report-sheet"><ReportFrame html={html} /></div>
      : view === "edit" ? <Card title="Summary the client reads first">
        <form action={saveReportSummary} className="space-y-3">
          <input type="hidden" name="id" value={r.id} /><input type="hidden" name="returnTo" value={base} />
          <textarea name="summary" aria-label="Summary" rows={18} defaultValue={withoutAiNotes(r.summary ?? "")} className="input text-sm leading-relaxed" />
          {FORMAT_NOTE}
          <SubmitButton className="btn-primary" pendingText="Saving…">Save and see the report</SubmitButton>
        </form>
      </Card>
      : <div className="space-y-4">
        <Card title="Team notes">
          <p className="mb-3 text-xs text-amber-800">Only your team sees this. It is not in the email or the PDF.</p>
          {r.teamSummary ? <div className="text-sm text-gray-800" dangerouslySetInnerHTML={{ __html: summaryHtml(r.teamSummary) }} /> : <p className="text-sm text-gray-500">No team notes for this report.</p>}
        </Card>
        <details className="hub-card p-5"><summary>Edit team notes</summary>
          <form action={saveTeamSummary} className="mt-3 space-y-3">
            <input type="hidden" name="id" value={r.id} /><input type="hidden" name="returnTo" value={here} />
            <textarea name="teamSummary" aria-label="Team notes" rows={16} defaultValue={r.teamSummary ?? ""} className="input text-sm leading-relaxed" />
            {FORMAT_NOTE}
            <SubmitButton className="btn-primary" pendingText="Saving…">Save team notes</SubmitButton>
          </form>
        </details>
      </div>}
  </>;
}
