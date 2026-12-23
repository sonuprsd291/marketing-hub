import { selectedRange, rangeQuery } from "@/lib/date-range";
import Link from "@/components/client-link";
import { and, desc, eq, between } from "drizzle-orm";
import { db, alerts, clients, type Client } from "@/lib/db";
import { one, type SP } from "@/lib/queries";
import { prettyDate } from "@/lib/dates";
import { DateToolbar } from "@/components/date-toolbar";
import { Card, Badge, statusTone, Table, Empty, Tabs } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { BusinessName } from "@/components/client-options";
import { resolveAlert, noteAlert, explainAlertNow } from "@/app/(app)/actions";
import { ALERT_NOTE_MAX } from "@/lib/alert-notes";
import { readExplanation } from "@/lib/alert-explain-rules";
import { aiFeatureState } from "@/lib/ai-features";
import { AiLocked } from "@/components/ai-locked";

/** The alerts history: a tab of Today. Open alerts also appear in the Today list; this is where you resolve them, explain them and look back. */
export async function AlertsHistory({ sp, client }: { sp: Awaited<SP>; client: Client | null }) {
  const { current } = selectedRange(sp, 30);
  const showResolved = one(sp.view) === "resolved";
  const base: Record<string, string> = { ...Object.fromEntries(rangeQuery(sp)), ...(client ? { client: client.id } : {}), tab: "alerts" };
  const here = `/dashboard?${new URLSearchParams({ ...base, ...(showResolved ? { view: "resolved" } : {}) })}`;
  const list = await db
    .select({ a: alerts, clientName: clients.name, clientGroup: clients.clientGroup })
    .from(alerts)
    .innerJoin(clients, eq(alerts.clientId, clients.id))
    .where(and(between(alerts.day,current.start,current.end),eq(alerts.resolved, showResolved), client ? eq(alerts.clientId, client.id) : undefined))
    .orderBy(desc(alerts.createdAt))
    .limit(200);
  const ai = await aiFeatureState("alert_explainer");

  return (
    <>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-sm text-gray-600">Raised by the daily check: spend stopping, zero-lead days, CPL / CPC spikes, low CTR, budget overspend and organic traffic drops. Add a reason and reports use it instead of guessing.</p>
        {!showResolved && list.length > 0 && (
          <form action={resolveAlert}>
            {client && <input type="hidden" name="clientId" value={client.id} />}
            <input type="hidden" name="returnTo" value={here} />
            <SubmitButton className="btn" confirm="Resolve all open alerts in this view?">Resolve all</SubmitButton>
          </form>
        )}
      </div>
      {ai !== "on" && <AiLocked feature="alert_explainer" state={ai} />}
      <DateToolbar defaultDays={30} description="Alerts by event date" compare={false}/>
      <Tabs
        active={showResolved ? "resolved" : "open"}
        items={[
          { key: "open", label: "Open", href: `/dashboard?${new URLSearchParams(base)}` },
          { key: "resolved", label: "Resolved", href: `/dashboard?${new URLSearchParams({ ...base, view: "resolved" })}` },
        ]}
      />
      <Card padded={false}>
        {list.length ? (
          <Table stack head={["Severity", "Business", "Alert", "Day", ""]}>
            {list.map(({ a, clientName, clientGroup }) => (
              <tr key={a.id}>
                <td><Badge tone={statusTone(a.severity)}>{a.severity}</Badge></td>
                <td className="whitespace-nowrap"><Link href={`/clients/${a.clientId}`} className="font-medium hover:text-indigo-600"><BusinessName name={clientName} client={clientGroup} /></Link></td>
                <td className="text-gray-700">
                  {a.message}
                  {a.note && <p className="mt-1 text-xs text-emerald-700"><span className="font-medium">Reason:</span> {a.note}</p>}
                  {!a.note && (() => {
                    const e = readExplanation(a.aiExplanation);
                    if (e) return (
                      <div className="mt-1 rounded bg-indigo-50 px-2 py-1.5 text-xs text-indigo-900">
                        <p><span className="font-medium">Likely why (AI{e.confidence === "low" ? ", unsure" : ""}):</span> {e.why}</p>
                        <p><span className="font-medium">Next step:</span> {e.next}</p>
                        <p className="mt-0.5 text-[11px] text-indigo-700/80">A suggestion for the team. Add the real reason below; reports use only that.</p>
                      </div>
                    );
                    if (ai === "on" && !a.resolved && a.severity !== "info") return (
                      <form action={explainAlertNow} className="mt-1">
                        <input type="hidden" name="id" value={a.id} />
                        <input type="hidden" name="returnTo" value={here} />
                        <SubmitButton className="text-xs font-medium text-indigo-600 hover:underline" pendingText="Explaining…">Explain with AI</SubmitButton>
                      </form>
                    );
                    return null;
                  })()}
                  <details className="mt-1">
                    <summary className="cursor-pointer text-xs text-indigo-600">{a.note ? "Edit reason" : "Add reason"}</summary>
                    <form action={noteAlert} className="mt-2 flex flex-wrap items-center gap-2">
                      <input type="hidden" name="id" value={a.id} />
                      <input type="hidden" name="returnTo" value={here} />
                      <input name="note" defaultValue={a.note ?? ""} maxLength={ALERT_NOTE_MAX} placeholder="e.g. We paused the ads on purpose" className="input min-w-[16rem] flex-1 text-sm" />
                      <SubmitButton className="btn btn-sm">Save</SubmitButton>
                      {!a.resolved && <SubmitButton className="btn btn-sm" name="resolve" value="1">Save &amp; resolve</SubmitButton>}
                    </form>
                    <p className="mt-1 text-xs text-gray-500">Reports use this reason instead of guessing why it happened.</p>
                  </details>
                </td>
                <td className="whitespace-nowrap text-xs text-gray-500">{a.day}<span className="alert-created block">{prettyDate(a.createdAt)}</span></td>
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
