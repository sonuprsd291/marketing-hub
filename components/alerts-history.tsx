import { selectedRange, rangeQuery } from "@/lib/date-range";
import Link from "@/components/client-link";
import { and, asc, desc, eq, between, inArray, sql } from "drizzle-orm";
import { db, alerts, alertEvents, clients, type Client } from "@/lib/db";
import { one, type SP } from "@/lib/queries";
import { daysAgo, prettyDate, today } from "@/lib/dates";
import { DateToolbar } from "@/components/date-toolbar";
import { Card, Badge, statusTone, Empty, Tabs } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { BusinessName } from "@/components/client-options";
import { resolveAlert, noteAlert, explainAlertNow, reopenAlertNow } from "@/app/(app)/actions";
import { ALERT_NOTE_MAX } from "@/lib/alert-notes";
import { checkLine, HOW_LABEL, type ClosedHow } from "@/lib/alert-recheck-rules";
import { readExplanation } from "@/lib/alert-explain-rules";
import { aiFeatureState } from "@/lib/ai-features";
import { REMOVAL_ALERTS } from "@/lib/planned-removals";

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
    <div className="alert-cards">
      {rows.map(({ a, clientName, clientGroup }) => {
        const e = a.note ? null : readExplanation(a.aiExplanation), h = events.filter((x) => x.alertId === a.id);
        return <article key={a.id} className={`alert-card is-${a.severity}`}>
          <p className="alert-card-top"><Link href={`/clients/${a.clientId}`} className="hover:underline"><BusinessName name={clientName} client={clientGroup} /></Link>{a.severity === "critical" && !a.resolved && <Badge tone={statusTone(a.severity)}>Critical</Badge>}<span>{a.resolved ? "" : `since ${prettyDate(a.day)}`}</span></p>
          <p className="alert-card-text">{a.message}</p>
          {a.note && <p className="alert-card-note"><b>Note:</b> {a.note}</p>}
          {e && <p className="alert-card-note"><b>Next step{e.confidence === "low" ? " (AI, unsure)" : " (AI)"}:</b> {e.next}</p>}
          {a.resolved && <p className="alert-card-note">{`${HOW_LABEL[(a.closedHow ?? "fixed") as ClosedHow]}${a.closedHow && a.closedBy && a.closedHow !== "auto" ? ` · ${a.closedBy}` : ""}${a.closedAt ? ` · ${when(a.closedAt)}` : ""}${a.quiet ? ` · Stays quiet until this has gone away once${a.closedHow === "away" ? " or gets worse" : ""}` : ""}`}</p>}
          <form action={noteAlert} className="alert-card-actions">
            <input type="hidden" name="id" value={a.id} />
            <input type="hidden" name="returnTo" value={here} />
            {!a.resolved && <><SubmitButton className="btn-primary btn-sm" name="how" value="fixed">Resolved</SubmitButton><SubmitButton className="btn btn-sm" name="how" value="ours">{REMOVAL_ALERTS.includes(a.type) ? "We removed these on purpose" : "This was us"}</SubmitButton>{a.severity !== "critical" && <SubmitButton className="btn btn-sm" name="how" value="away">Put away</SubmitButton>}</>}
            <details className="alert-card-more"><summary>{a.note ? "Edit note" : "Note and details"}</summary>
              <div className="alert-close"><input name="note" defaultValue={a.note ?? ""} maxLength={ALERT_NOTE_MAX} aria-label="Note" placeholder={a.resolved ? "Note" : "e.g. Ads paused by us"} className="input" /><SubmitButton className="btn btn-sm">Save note</SubmitButton><small className="field-note is-row">What happened, in one line, up to {ALERT_NOTE_MAX} characters. Reports use it.</small></div>
              {!a.resolved && <p>{checkLine(a, when)}</p>}
              {e && <p><b>Likely why (AI{e.confidence === "low" ? ", unsure" : ""}):</b> {e.why} This is a suggestion for the team. Reports use only your note.</p>}
              {h.length > 0 && <ul>{h.map((x) => <li key={x.id}>{when(x.at)} · {EVENT[x.kind] ?? x.kind} · {x.by}{x.note ? `: ${x.note}` : ""}</li>)}</ul>}
            </details>
          </form>
          {(a.resolved || !a.note && !e && ai === "on" && a.severity !== "info") && <form action={a.resolved ? reopenAlertNow : explainAlertNow} className="alert-card-extra">
            <input type="hidden" name="id" value={a.id} />
            <input type="hidden" name="returnTo" value={here} />
            {a.resolved ? <SubmitButton className="btn btn-sm">Reopen</SubmitButton> : <SubmitButton className="link text-xs" pendingText="Explaining…">Explain with AI</SubmitButton>}
          </form>}
        </article>;
      })}
    </div>
  );

  return (
    <>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <p className="text-sm text-gray-600">Checked again every morning. An alert closes on its own once the problem is gone.</p>
        {!showResolved && list.length > 0 && (
          <form action={resolveAlert}>
            {client && <input type="hidden" name="clientId" value={client.id} />}
            <input type="hidden" name="returnTo" value={here} />
            <SubmitButton className="btn" confirm={`Resolve every open alert for ${client ? client.name : "all clients"}? Any that are still there open again after the next daily check.`}>Resolve all</SubmitButton>{" "}
            {list.some((x) => x.a.severity !== "critical") && <SubmitButton className="btn" name="how" value="away" confirm={`Put away every open alert except critical ones for ${client ? client.name : "all clients"}? Each opens again only if it gets worse.`}>Put all away</SubmitButton>}
          </form>
        )}
      </div>
            {showResolved && <DateToolbar defaultDays={30} description="Closed alerts, by the day they were closed" compare={false}/>}
      <Tabs
        active={showResolved ? "resolved" : "open"}
        items={[
          { key: "open", label: "Open", href: `/dashboard?${new URLSearchParams(base)}` },
          { key: "resolved", label: "History", href: `/dashboard?${new URLSearchParams({ ...base, view: "resolved" })}` },
        ]}
      />
      {main.length ? table(main) : <Card>
          <div><Empty title={showResolved ? "No closed alerts in these dates" : minor.length ? "Nothing needs you. Small things are listed below." : "No open alerts — everything looks healthy"} /></div>
      </Card>}
      {minor.length > 0 && <details className="mt-3"><summary>Good to know ({minor.length})</summary><p className="my-2 text-xs text-gray-600">Small things with no hurry. They are not counted in Today.</p>{table(minor)}</details>}
      {!showResolved && list.length > 0 && <details className="alert-help"><summary>What do the buttons do?</summary><p><b>Resolved</b>: you fixed it. If the next check still finds it, it opens again. <b>This was us</b>: your team did it on purpose. The same thing stays quiet. <b>Put away</b>: true, but not worth doing now. It stays closed until it gets worse. Reports use your note instead of guessing.</p></details>}
    </>
  );
}
