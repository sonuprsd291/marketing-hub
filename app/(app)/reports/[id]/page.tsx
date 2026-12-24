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
import { clientGroupOf } from "@/lib/client-group-query";
import { PageHeader, Card, Badge, Flash } from "@/components/ui";
import { reportPlaces, waitingReports } from "@/lib/report-queue";
import { placeLabel, placeTone } from "@/lib/report-queue-rules";
import { SubmitButton } from "@/components/client-widgets";
import { saveReportSummary, saveTeamSummary, sendReportNow, deleteReport } from "../../actions";

export default async function ReportPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const sp = await searchParams;
  // The team view (every drop, causes, risk) is for the agency only: viewers never see it.
  const team = hasPermission((await requireUser()).role, "generate_reports");
  const view = team && sp.view === "team" ? "team" : "client";
  const selected = await findClient(await selectedClientId(sp));
  // A report of a multi-business client opens from any of its businesses' workspaces.
  const scope = selected ? (await clientGroupOf(selected)).businesses.map((b) => b.id) : null;
  const r = await db.query.reports.findFirst({ where: and(eq(reports.id, id), scope ? inArray(reports.clientId, scope) : undefined) });
  if (!r) notFound();
  const c = (await db.query.clients.findFirst({ where: eq(clients.id, r.clientId) }))!;
  const group = await clientGroupOf(c);
  const places = await reportPlaces(group.businesses.map((b) => b.id)), place = places.find((x) => x.id === r.id)?.place ?? "queue";
  const latest = place === "not_sent" ? places.find((x) => x.type === r.type) : null;
  const waiting = (await waitingReports(null)).filter((x) => x.id !== r.id), next = r.status === "sent" ? waiting[0] : null;
  const d = r.data as Partial<ReportData>;
  const name = d.client?.name || c.name;
  const html = await reportHtml(r, c);
  const to = reportRecipients(group.businesses);
  const base = `/reports/${r.id}?client=${r.clientId}`;
  const here = view === "team" ? `${base}&view=team` : base;
  const tab = (v: "client" | "team", label: string) => <a href={v === "team" ? `${base}&view=team` : base} className={`rounded-md px-3 py-1.5 text-sm font-medium ${view === v ? "bg-gray-900 text-white" : "text-gray-600 hover:bg-gray-100"}`}>{label}</a>;

  return (
    <>
      <PageHeader
        title={`${name} — ${r.type === "weekly" ? "Weekly" : "Monthly"} report`}
        description={<>{prettyRange({ start: r.periodStart, end: r.periodEnd })}{d.businesses?.length ? ` · covers ${d.businesses.map((b) => b.name).join(", ")}` : ""} · created {prettyDate(r.createdAt)} · <Badge tone={placeTone(place, r.status)}>{placeLabel(place, r.status)}</Badge></>}
        actions={
          <>
            <a href={`/api/reports/${r.id}/html`} target="_blank" className="btn">Open / save as PDF</a>
            <form action={deleteReport}>
              <input type="hidden" name="id" value={r.id} />
              <SubmitButton permission="delete_content" className="btn-danger" confirm="Delete this report?">Delete</SubmitButton>
            </form>
          </>
        }
      />
      <Flash sp={sp} />
      {team && <div className="mb-4 flex gap-1">{tab("client", "Client view")}{tab("team", "Team view")}</div>}
      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        {view === "team" ? (
          <Card title="Team view (never sent to the client)">
            <p className="mb-3 rounded bg-amber-50 px-2 py-1.5 text-xs text-amber-800">For your team only. This is not in the email, the PDF or the client preview.</p>
            {r.teamSummary ? <div className="text-sm text-gray-800" dangerouslySetInnerHTML={{ __html: summaryHtml(r.teamSummary) }} /> : <p className="text-sm text-gray-500">No team brief for this report. Reports created from now on include one.</p>}
          </Card>
        ) : (
          <Card title="Preview (exactly what the client receives)" padded={false}>
            <iframe srcDoc={html} className="h-[1100px] w-full rounded-b-xl" title="Report preview" />
          </Card>
        )}
        <div className="space-y-6">
          <Card title="Send to client">
            {r.status === "sent" ? (
              <p className="text-sm text-gray-600">Sent {prettyDate(r.sentAt)}{r.sentBy ? ` by ${r.sentBy}` : ""} to {r.sentTo}.{next && <> <a className="link" href={`/reports/${next.id}?client=${next.clientId}`}>Review the next one: {next.client}</a></>}</p>
            ) : null}
            {latest && <p className="mb-3 rounded bg-amber-50 px-2 py-1.5 text-xs text-amber-900">This is an older report. <a className="link" href={`/reports/${latest.id}?client=${latest.clientId}`}>Open the latest one</a> ({prettyRange({ start: latest.periodStart, end: latest.periodEnd })}).</p>}
            {r.error && <p className="mb-3 rounded bg-red-50 px-2 py-1.5 text-xs text-red-700">{r.error}</p>}
            {!to.length ? (
              <p className="text-sm text-amber-700">This client has no report recipients. Add emails on the settings of {group.businesses.length > 1 ? "any of its businesses" : "the client"}.</p>
            ) : !(await isConfigured.smtp()) ? (
              <p className="text-sm text-amber-700">Email isn’t configured — add your email delivery details in Settings.</p>
            ) : (
              <form action={sendReportNow} className="mt-2 space-y-3">
                <input type="hidden" name="id" value={r.id} />
                <input type="hidden" name="returnTo" value={here} />
                {r.status === "sent" && <input type="hidden" name="resend" value="1" />}
                <p className="text-sm text-gray-600">Recipients: <span className="font-medium">{to.join(", ")}</span></p>
                <SubmitButton permission="send_reports" className="btn-primary w-full" pendingText="Sending…" confirm={`${place === "not_sent" ? "This is an older report. " : ""}Email this report to ${to.join(", ")}?`}>
                  {r.status === "sent" ? "Re-send report" : "Approve & send"}
                </SubmitButton>
              </form>
            )}
          </Card>
          {view === "team" ? (
          <Card title="Edit team brief">
            <form action={saveTeamSummary} className="space-y-3">
              <input type="hidden" name="id" value={r.id} />
              <input type="hidden" name="returnTo" value={here} />
              <textarea name="teamSummary" rows={20} defaultValue={r.teamSummary ?? ""} className="input font-mono text-xs" />
              <SubmitButton className="btn w-full" pendingText="Saving…">Save team brief</SubmitButton>
            </form>
          </Card>
          ) : (
          <Card title="Edit summary">
            <form action={saveReportSummary} className="space-y-3">
              <input type="hidden" name="id" value={r.id} />
              <input type="hidden" name="returnTo" value={here} />
              <textarea name="summary" rows={20} defaultValue={r.summary ?? ""} className="input font-mono text-xs" />
              <p className="text-xs text-gray-500">Markdown: <code>### Heading</code>, <code>- bullet</code>, <code>**bold**</code>.</p>
              <SubmitButton className="btn w-full" pendingText="Saving…">Save summary</SubmitButton>
            </form>
          </Card>
          )}
        </div>
      </div>
    </>
  );
}
