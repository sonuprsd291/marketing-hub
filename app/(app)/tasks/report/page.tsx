import Link from "@/components/client-link";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { findClient, one, selectedClientId, type SP } from "@/lib/queries";
import { monthWork, teamMembers, memberName, taskToday, taskClients } from "@/lib/tasks";
import { monthRange, serviceLabel, fmtMinutes, onTime, isOverdue, TASK_SERVICES, taskLinks, recurrenceLabel } from "@/lib/task-rules";
import { prettyDate } from "@/lib/dates";
import { PageHeader, Stat, Card, Table, Empty } from "@/components/ui";
import { ReportTools } from "@/components/channel-tools";

const hrs = (m: number) => Math.round((m / 60) * 10) / 10;

export default async function TaskReportPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  await requireUser();
  const client = await findClient(await selectedClientId(sp));
  const today = taskToday();
  const m = monthRange(one(sp.month), today.slice(0, 7));
  const [{ done, open, summary, minutesByTask, recurring }, members, clientList] = await Promise.all([monthWork(m, client?.id ?? null), teamMembers(), taskClients()]);
  const nameOf = new Map(members.map((u) => [u.id, memberName(u)]));
  const clientName = new Map(clientList.map((c) => [c.id, c.name]));
  const who = (id: string) => (id ? nameOf.get(id) ?? "Former member" : "Unassigned");
  const cname = (id: string) => (id ? clientName.get(id) ?? "Archived client" : "Internal");
  const { total, onTimeRate } = summary;
  const rate = onTimeRate(total);
  const link = (month: string) => `/tasks/report?${new URLSearchParams({ client: client?.id ?? "", month })}`;
  const sorted = <T,>(map: Map<string, T & { done: number; minutes: number }>) => [...map].sort((a, b) => b[1].done - a[1].done || b[1].minutes - a[1].minutes);
  const workDay = (t: { workDate: string | null; completedAt: Date | null }) => t.workDate ?? (t.completedAt ? new Date(+t.completedAt + 330 * 60000).toISOString().slice(0, 10) : "");
  const doneList = [...done].sort((a, b) => workDay(a).localeCompare(workDay(b)) || +new Date(a.completedAt!) - +new Date(b.completedAt!));
  const overdue = open.filter((t) => isOverdue(t, today));

  const csv: (string | number)[][] = [
    ["Work date", "Closed on", "Client", "Service", "Type", "Task", "Assigned to", "Due", "On time", "Hours logged this month", "Deliverable"],
    ...doneList.map((t) => [workDay(t), prettyDate(t.completedAt), cname(t.clientId ?? ""), serviceLabel(t.service), t.type ?? "", t.title, who(t.assigneeId ?? ""), t.dueDate ?? "", onTime(t) ? "Yes" : "No", hrs(minutesByTask.get(t.id) ?? 0), taskLinks(t).map((l) => (l.label ? `${l.label}: ${l.url}` : l.url)).join(" | ")]),
    ...recurring.map((r) => [`Ongoing (${r.entries} days${r.missed ? `, ${r.missed} skipped/blocked` : ""})`, "", cname(r.task.clientId ?? ""), serviceLabel(r.task.service), r.task.type ?? "", `${r.task.title} · ${recurrenceLabel(r.task) ?? ""}`, who(r.task.assigneeId ?? ""), "", "", hrs(r.minutes), `${r.items}${r.target ? ` of ${r.target}` : ""} items, ${r.links} links logged`]),
  ];

  return <>
    <Link href="/tasks" className="no-print mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-indigo-600"><ArrowLeft size={14} /> Tasks</Link>
    <PageHeader
      title={`Work report · ${m.label}`}
      description={`What the team delivered${client ? ` for ${client.name}` : " across all clients"} in ${m.label}: tasks finished, repeating work logged, time spent and what is still open. Pick a client in the sidebar for one client's report.`}
      actions={<><div className="no-print flex items-center gap-1"><Link href={link(m.prev)} className="btn btn-sm" aria-label="Previous month"><ChevronLeft size={14} /></Link><form method="get" action="/tasks/report" className="flex gap-1"><input type="hidden" name="client" value={client?.id ?? ""} /><input type="month" name="month" defaultValue={m.month} className="input !py-1.5" aria-label="Month" /><button className="btn btn-sm">Go</button></form>{m.month < today.slice(0, 7) && <Link href={link(m.next)} className="btn btn-sm" aria-label="Next month"><ChevronRight size={14} /></Link>}</div><ReportTools rows={csv} name={`work-report-${client ? client.name.replace(/\W+/g, "-").toLowerCase() + "-" : ""}${m.month}`} /></>}
    />
    <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {[
        ["Tasks finished", total.done, "text-emerald-600"],
        ["Hours logged", `${hrs(total.minutes)}h`, ""],
        ["On time", rate === null ? "—" : `${rate}%`, rate !== null && rate < 80 ? "text-amber-600" : ""],
        ["Still open", total.open, ""],
        ["Overdue now", total.overdue, total.overdue ? "text-rose-600" : ""],
      ].map(([label, value, tone]) => <Stat key={String(label)} label={String(label)} value={<span className={String(tone)}>{value}</span>} />)}
    </div>

    {!total.done && !total.minutes && !recurring.length ? <Card><Empty title={`No finished tasks or work logged in ${m.label}`}>Mark tasks as done and log work on them, and they&apos;ll show up here.</Empty></Card> : <div className="space-y-5">
      {recurring.length > 0 && <Card title={`Ongoing work in ${m.label} (${recurring.length})`} padded={false}>
        <Table head={["Task", ...(client ? [] : ["Client"]), "Service", "Repeats", "By", "Days worked", "Done", "Skipped / blocked", "Hours", "Last logged"]} align={["left", ...(client ? [] : ["left" as const]), "left", "left", "left", "right", "right", "right", "right", "left"]}>
          {recurring.map((r) => <tr key={r.task.id}>
            <td><Link href={`/tasks/${r.task.id}`} className="font-medium hover:text-indigo-600">{r.task.title}</Link></td>
            {!client && <td className="whitespace-nowrap">{cname(r.task.clientId ?? "")}</td>}
            <td className="whitespace-nowrap text-xs">{serviceLabel(r.task.service)}</td>
            <td className="whitespace-nowrap text-xs text-slate-500">{recurrenceLabel(r.task)}</td>
            <td className="whitespace-nowrap text-xs">{who(r.task.assigneeId ?? "")}</td>
            <td className="text-right font-semibold">{r.entries}</td>
            <td className="text-right">{r.items}{r.target ? <span className="text-slate-400"> of {r.target}</span> : null}</td>
            <td className={`text-right ${r.missed ? "text-rose-600" : "text-slate-400"}`}>{r.missed}</td>
            <td className="text-right text-xs">{hrs(r.minutes)}</td>
            <td className="whitespace-nowrap text-xs text-slate-500">{r.lastDay ? prettyDate(r.lastDay) : "—"}</td>
          </tr>)}
        </Table>
      </Card>}
      <div className="grid gap-5 lg:grid-cols-2">
        {!client && <Card title="By client" padded={false}>
          <Table head={["Client", "Finished", "Hours", "On time", "Open", "Overdue"]} align={["left", "right", "right", "right", "right", "right"]}>
            {sorted(summary.byClient).map(([id, b]) => <tr key={id}><td><Link href={`/tasks/report?${new URLSearchParams({ client: id, month: m.month })}`} className="font-medium hover:text-indigo-600">{cname(id)}</Link></td><td className="text-right">{b.done}</td><td className="text-right">{hrs(b.minutes)}</td><td className="text-right">{onTimeRate(b) ?? "—"}{onTimeRate(b) !== null && "%"}</td><td className="text-right">{b.open}</td><td className={`text-right ${b.overdue ? "font-semibold text-rose-600" : ""}`}>{b.overdue}</td></tr>)}
          </Table>
        </Card>}
        <Card title="By service" padded={false}>
          <Table head={["Service", "Finished", "Hours", "Open"]} align={["left", "right", "right", "right"]}>
            {TASK_SERVICES.filter((s) => summary.byService.has(s.key)).map((s) => { const b = summary.byService.get(s.key)!; return <tr key={s.key}><td>{s.label}</td><td className="text-right">{b.done}</td><td className="text-right">{hrs(b.minutes)}</td><td className="text-right">{b.open}</td></tr>; })}
          </Table>
        </Card>
        <Card title="By team member" padded={false}>
          <Table head={["Member", "Finished", "Hours", "On time", "Open", "Overdue"]} align={["left", "right", "right", "right", "right", "right"]}>
            {sorted(summary.byMember).map(([id, b]) => <tr key={id}><td className="font-medium">{who(id)}</td><td className="text-right">{b.done}</td><td className="text-right">{hrs(b.minutes)}</td><td className="text-right">{onTimeRate(b) ?? "—"}{onTimeRate(b) !== null && "%"}</td><td className="text-right">{b.open}</td><td className={`text-right ${b.overdue ? "font-semibold text-rose-600" : ""}`}>{b.overdue}</td></tr>)}
          </Table>
        </Card>
      </div>

      <Card title={`Finished in ${m.label} (${doneList.length})`} padded={false}>
        {doneList.length ? <Table head={["Work date", ...(client ? [] : ["Client"]), "Service", "Task", "By", "Hours", ""]}>
          {doneList.map((t) => <tr key={t.id}>
            <td className="whitespace-nowrap text-xs text-slate-500">{prettyDate(workDay(t) || t.completedAt).split(",")[0]}</td>
            {!client && <td className="whitespace-nowrap">{cname(t.clientId ?? "")}</td>}
            <td className="whitespace-nowrap text-xs">{serviceLabel(t.service)}{t.type && <div className="text-slate-400">{t.type}</div>}</td>
            <td><Link href={`/tasks/${t.id}`} className="font-medium hover:text-indigo-600">{t.title}</Link>{!onTime(t) && <span className="ml-1.5 text-xs text-amber-600">late</span>}</td>
            <td className="whitespace-nowrap text-xs">{who(t.assigneeId ?? "")}</td>
            <td className="text-right text-xs">{fmtMinutes(minutesByTask.get(t.id) ?? 0)}</td>
            <td className="text-right"><span className="inline-flex flex-wrap justify-end gap-x-2">{taskLinks(t).map((l, i, all) => <a key={i} href={l.url} target="_blank" rel="noreferrer" className="whitespace-nowrap text-xs text-indigo-600" title={l.url}>{l.label || (all.length > 1 ? `View ${i + 1}` : "View")}</a>)}</span></td>
          </tr>)}
        </Table> : <div className="p-6"><Empty title="Nothing finished this month yet" /></div>}
      </Card>

      {overdue.length > 0 && <Card title={`Overdue now (${overdue.length})`} padded={false}>
        <Table head={["Due", ...(client ? [] : ["Client"]), "Task", "Assigned to"]}>
          {overdue.sort((a, b) => (a.dueDate! < b.dueDate! ? -1 : 1)).map((t) => <tr key={t.id}><td className="whitespace-nowrap text-xs font-semibold text-rose-600">{prettyDate(t.dueDate)}</td>{!client && <td>{cname(t.clientId ?? "")}</td>}<td><Link href={`/tasks/${t.id}`} className="font-medium hover:text-indigo-600">{t.title}</Link></td><td className="text-xs">{who(t.assigneeId ?? "")}</td></tr>)}
        </Table>
      </Card>}
    </div>}
  </>;
}
