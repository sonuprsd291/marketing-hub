import { and, eq, inArray } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db, reports, clients } from "@/lib/db";
import { reportHtml, reportRecipients, type ReportData } from "@/lib/jobs/reports";
import { isConfigured } from "@/lib/settings";
import { prettyDate, prettyRange } from "@/lib/dates";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { clientGroupOf } from "@/lib/client-group-query";
import { PageHeader, Card, Badge, statusTone, Flash } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { saveReportSummary, sendReportNow, deleteReport } from "../../actions";

export default async function ReportPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const selected = await findClient(await selectedClientId(await searchParams));
  // A report of a multi-business client opens from any of its businesses' workspaces.
  const scope = selected ? (await clientGroupOf(selected)).businesses.map((b) => b.id) : null;
  const r = await db.query.reports.findFirst({ where: and(eq(reports.id, id), scope ? inArray(reports.clientId, scope) : undefined) });
  if (!r) notFound();
  const c = (await db.query.clients.findFirst({ where: eq(clients.id, r.clientId) }))!;
  const group = await clientGroupOf(c);
  const d = r.data as Partial<ReportData>;
  const name = d.client?.name || c.name;
  const html = await reportHtml(r, c);
  const to = reportRecipients(group.businesses);
  const here = `/reports/${r.id}?client=${r.clientId}`;

  return (
    <>
      <PageHeader
        title={`${name} — ${r.type === "weekly" ? "Weekly" : "Monthly"} report`}
        description={<>{prettyRange({ start: r.periodStart, end: r.periodEnd })}{d.businesses?.length ? ` · covers ${d.businesses.map((b) => b.name).join(", ")}` : ""} · created {prettyDate(r.createdAt)} · <Badge tone={statusTone(r.status)}>{r.status === "draft" ? "awaiting approval" : r.status}</Badge></>}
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
      <Flash sp={await searchParams} />
      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <Card title="Preview (exactly what the client receives)" padded={false}>
          <iframe srcDoc={html} className="h-[1100px] w-full rounded-b-xl" title="Report preview" />
        </Card>
        <div className="space-y-6">
          <Card title="Send to client">
            {r.status === "sent" ? (
              <p className="text-sm text-gray-600">Sent {prettyDate(r.sentAt)} to {r.sentTo}.</p>
            ) : null}
            {r.error && <p className="mb-3 rounded bg-red-50 px-2 py-1.5 text-xs text-red-700">{r.error}</p>}
            {!to.length ? (
              <p className="text-sm text-amber-700">This client has no report recipients. Add emails on the settings of {group.businesses.length > 1 ? "any of its businesses" : "the client"}.</p>
            ) : !(await isConfigured.smtp()) ? (
              <p className="text-sm text-amber-700">Email isn’t configured — add your email delivery details in Settings.</p>
            ) : (
              <form action={sendReportNow} className="mt-2 space-y-3">
                <input type="hidden" name="id" value={r.id} />
                <input type="hidden" name="returnTo" value={here} />
                <p className="text-sm text-gray-600">Recipients: <span className="font-medium">{to.join(", ")}</span></p>
                <SubmitButton permission="send_reports" className="btn-primary w-full" pendingText="Sending…" confirm={`Email this report to ${to.join(", ")}?`}>
                  {r.status === "sent" ? "Re-send report" : "Approve & send"}
                </SubmitButton>
              </form>
            )}
          </Card>
          <Card title="Edit summary">
            <form action={saveReportSummary} className="space-y-3">
              <input type="hidden" name="id" value={r.id} />
              <input type="hidden" name="returnTo" value={here} />
              <textarea name="summary" rows={20} defaultValue={r.summary ?? ""} className="input font-mono text-xs" />
              <p className="text-xs text-gray-500">Markdown: <code>### Heading</code>, <code>- bullet</code>, <code>**bold**</code>.</p>
              <SubmitButton className="btn w-full" pendingText="Saving…">Save summary</SubmitButton>
            </form>
          </Card>
        </div>
      </div>
    </>
  );
}
