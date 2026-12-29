import { selectedRange, rangeQuery } from "@/lib/date-range";
import Link from "@/components/client-link";
import { and, asc, desc, eq, between, inArray, sql } from "drizzle-orm";
import { db, alerts, alertEvents, clients, type Client } from "@/lib/db";
import { one, type SP } from "@/lib/queries";
import { daysAgo, prettyDate, today } from "@/lib/dates";
import { DateToolbar } from "@/components/date-toolbar";
import { Card, Badge, statusTone, Table, Empty, Tabs } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { BusinessName } from "@/components/client-options";
import { resolveAlert, noteAlert, explainAlertNow, reopenAlertNow } from "@/app/(app)/actions";
import { ALERT_NOTE_MAX } from "@/lib/alert-notes";
import { checkLine, HOW_LABEL, type ClosedHow } from "@/lib/alert-recheck-rules";
import { readExplanation } from "@/lib/alert-explain-rules";
import { aiFeatureState } from "@/lib/ai-features";
import { REMOVAL_ALERTS } from "@/lib/planned-removals";
import { AiLocked } from "@/components/ai-locked";

const EVENT: Record<string, string> = { opened: "Opened", reopened: "Opened again", fixed: "Resolved", ours: "Marked “This was us”", away: "Put away", auto: "Closed" };
const when = (d: Date) => d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });

/** The alerts history: a tab of Today. Open alerts also appear in the Today list; this is where you resolve them, explain them and look back. */
export async function AlertsHistory({ sp, client }: { sp: Awaited<SP>; client: Client | null }) {
  const { current } = selectedRange(sp, 30);
  // Date ranges end yesterday because of late data; what was closed today belongs in the history too.
  const until = current.end >= daysAgo(1) ? today() : current.end;
  const showResolved = one(sp.view) === "resolved";
  const base: Record<string, string> = { ...Object.fromEntries(rangeQuery(sp)), ...(client ? { client: client.id } : {}), tab: "alerts" };
  const here = `/dashboard?${new URLSearchParams({ ...base, ...(showResolved ? { view: "resolved" } : {}) })}`;
  const list = await db
    .select({ a: alerts, clientName: clients.name, clientGroup: clients.clientGroup })
    .from(alerts)
    .innerJoin(clients, eq(alerts.clientId, clients.id))
    // Open alerts show whatever their age; the dates only filter the history.
    .where(and(showResolved ? between(sql`coalesce((${alerts.closedAt} at time zone 'Asia/Kolkata')::date, ${alerts.day})`, current.start, until) : undefined, eq(alerts.resolved, showResolved), client ? eq(alerts.clientId, client.id) : undefined))
    .orderBy(...(showResolved ? [desc(sql`coalesce(${alerts.closedAt}, ${alerts.createdAt})`)] : [sql`case ${alerts.severity} when 'critical' then 0 when 'warning' then 1 else 2 end`, desc(alerts.createdAt)]))
    .limit(200);
  const events = list.length ? await db.select().from(alertEvents).where(inArray(alertEvents.alertId, list.map((x) => x.a.id))).orderBy(asc(alertEvents.at)) : [];
  const ai = await aiFeatureState("alert_explainer");

  const main = showResolved ? list : list.filter((x) => x.a.severity !== "info"), minor = showResolved ? [] : list.filter((x) => x.a.severity === "info");
  const table = (rows: typeof list) => (
    <Table stack head={["Severity", "Business", "Alert", "Day", ""]}>
      {rows.map(({ a, clientName, clientGroup }) => (
        <tr key={a.id}>
          <td><Badge tone={statusTone(a.severity)}>{a.severity}</Badge></td>
          <td className="whitespace-nowrap"><Link href={`/clients/${a.clientId}`} className="font-medium hover:text-indigo-600"><BusinessName name={clientName} client={clientGroup} /></Link></td>
          <td className="text-gray-700">
            {a.message}
            {a.note && <p className="mt-1 text-xs text-emerald-700"><span className="font-medium">Note:</span> {a.note}</p>}
            <p className="mt-1 text-xs text-gray-500">{a.resolved ? `${HOW_LABEL[(a.closedHow ?? "fixed") as ClosedHow]}${a.closedHow && a.closedBy && a.closedHow !== "auto" ? ` · ${a.closedBy}` : ""}${a.closedAt ? ` · ${when(a.closedAt)}` : ""}${a.quiet ? ` · Stays quiet until this has gone away once${a.closedHow === "away" ? " or gets worse" : ""}` : ""}` : checkLine(a, when)}</p>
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
            <form action={noteAlert} className="alert-close">
              <input type="hidden" name="id" value={a.id} />
              <input type="hidden" name="returnTo" value={here} />
              <input name="note" defaultValue={a.note ?? ""} maxLength={ALERT_NOTE_MAX} aria-label="Note" placeholder={a.resolved ? "Note" : "Note, e.g. We paused the ads on purpose"} className="input" />
              {!a.resolved && <><SubmitButton className="btn-primary btn-sm" name="how" value="fixed">Resolved</SubmitButton><SubmitButton className="btn btn-sm" name="how" value="ours">{REMOVAL_ALERTS.includes(a.type) ? "We removed these on purpose" : "This was us"}</SubmitButton>{a.severity !== "critical" && <SubmitButton className="btn btn-sm" name="how" value="away">Put away</SubmitButton>}</>}
              <SubmitButton className="btn btn-sm">Save note</SubmitButton>
            </form>
            {(() => { const h = events.filter((e) => e.alertId === a.id); return h.length > 1 || a.resolved && h.length ? <details className="mt-1"><summary className="cursor-pointer text-xs text-indigo-600">What happened ({h.length})</summary><ul className="mt-1 space-y-0.5 text-xs text-gray-600">{h.map((e) => <li key={e.id}>{when(e.at)} · {EVENT[e.kind] ?? e.kind} · {e.by}{e.note ? `: ${e.note}` : ""}</li>)}</ul></details> : null; })()}
          </td>
          <td className="whitespace-nowrap text-xs text-gray-500">{a.day}<span className="alert-created block">{prettyDate(a.createdAt)}</span></td>
          <td className="text-right">
            {a.resolved && (
              <form action={reopenAlertNow}>
                <input type="hidden" name="id" value={a.id} />
                <input type="hidden" name="returnTo" value={here} />
                <SubmitButton className="btn btn-sm">Reopen</SubmitButton>
              </form>
            )}
          </td>
        </tr>
      ))}
    </Table>
  );

  return (
    <>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-sm text-gray-600">Raised by the daily check: spend stopping, zero-lead days, CPL / CPC spikes, low CTR, budget overspend and organic traffic drops. Open alerts are tested again every day and close only when the check confirms the problem is gone.</p>
        {!showResolved && list.length > 0 && (
          <form action={resolveAlert}>
            {client && <input type="hidden" name="clientId" value={client.id} />}
            <input type="hidden" name="returnTo" value={here} />
            <SubmitButton className="btn" confirm={`Resolve every open alert for ${client ? client.name : "all clients"}? Any that are still there open again after the next daily check.`}>Resolve all</SubmitButton>{" "}
            {list.some((x) => x.a.severity !== "critical") && <SubmitButton className="btn" name="how" value="away" confirm={`Put away every open alert except critical ones for ${client ? client.name : "all clients"}? Each opens again only if it gets worse.`}>Put all away</SubmitButton>}
          </form>
        )}
      </div>
      {ai !== "on" && <AiLocked feature="alert_explainer" state={ai} />}
      {showResolved && <DateToolbar defaultDays={30} description="Closed alerts, by the day they were closed" compare={false}/>}
      <Tabs
        active={showResolved ? "resolved" : "open"}
        items={[
          { key: "open", label: "Open", href: `/dashboard?${new URLSearchParams(base)}` },
          { key: "resolved", label: "History", href: `/dashboard?${new URLSearchParams({ ...base, view: "resolved" })}` },
        ]}
      />
      {!showResolved && list.length > 0 && <p className="mb-3 text-xs text-gray-600"><b>Resolved</b>: you fixed it. If the next check still finds it, it opens again. <b>This was us</b>: your team did it on purpose. The same thing stays quiet. <b>Put away</b>: true, but not worth doing now. It stays closed until it gets worse. Reports use your note instead of guessing.</p>}
      <Card padded={false}>
        {main.length ? (
          table(main)
        ) : (
          <div className="p-6"><Empty title={showResolved ? "No closed alerts in these dates" : minor.length ? "Nothing needs you. Small things are listed below." : "No open alerts — everything looks healthy"} /></div>
        )}
      </Card>
      {minor.length > 0 && <details className="mt-3"><summary className="cursor-pointer text-sm font-medium text-gray-700">Good to know ({minor.length})</summary><p className="my-2 text-xs text-gray-600">Small things with no hurry. They are not counted in Today.</p><Card padded={false}>{table(minor)}</Card></details>}
    </>
  );
}
