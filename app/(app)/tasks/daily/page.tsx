import Link from "@/components/client-link";
import { and, between, eq, inArray, sql } from "drizzle-orm";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import { addDays, format, getDay, parseISO } from "date-fns";
import { db, taskLogs, clients } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { findClient, one, selectedClientId, type SP } from "@/lib/queries";
import { teamMembers, memberName, taskToday } from "@/lib/tasks";
import { repeatingWork, missedWork, istHour } from "@/lib/daily-work";
import { eachDay, heatRows, expectedDays, checkUpTo, MISSED_ALERT, EVENING_HOUR, type Cell, type HeatRow } from "@/lib/daily-work-rules";
import { monthRange, serviceLabel, recurrenceLabel } from "@/lib/task-rules";
import { PageHeader, Card, Table, Empty, Stat } from "@/components/ui";

const CELL: Record<Cell, { cls: string; label: string }> = {
  done: { cls: "bg-emerald-500", label: "Logged" },
  part: { cls: "bg-amber-400", label: "Partly logged" },
  missed: { cls: "bg-rose-500", label: "Missed" },
  open: { cls: "border border-slate-300 bg-white", label: `Due today (counts as missed after ${EVENING_HOUR}:00)` },
  off: { cls: "bg-slate-100", label: "Not expected" },
  future: { cls: "bg-transparent", label: "" },
};

function Heat({ rows, days, name, empty }: { rows: HeatRow[]; days: string[]; name: (k: string) => string; empty: string }) {
  if (!rows.length) return <div className="p-6"><Empty title={empty} /></div>;
  return <div className="overflow-x-auto p-4 sm:p-5">
    <table className="text-xs">
      <thead><tr>
        <th className="pr-3 text-left font-medium text-slate-500" />
        {days.map((d) => <th key={d} className={`w-[18px] px-[1px] text-center font-normal ${[0, 6].includes(getDay(parseISO(d))) ? "text-slate-300" : "text-slate-400"}`}>{Number(d.slice(8))}</th>)}
        <th className="pl-3 text-right font-medium text-slate-500">Expected</th><th className="pl-3 text-right font-medium text-slate-500">Logged</th><th className="pl-3 text-right font-medium text-slate-500">%</th>
      </tr></thead>
      <tbody>{rows.map((r) => <tr key={r.key}>
        <td className="max-w-48 truncate py-1 pr-3 font-medium text-slate-700">{name(r.key)}</td>
        {r.cells.map((c, i) => <td key={days[i]} className="px-[1px] py-1"><span className={`block h-4 w-4 rounded-sm ${CELL[c].cls}`} title={CELL[c].label ? `${format(parseISO(days[i]), "d MMM")}: ${CELL[c].label}` : undefined} /></td>)}
        <td className="pl-3 text-right">{r.expected}</td><td className="pl-3 text-right">{r.logged}</td>
        <td className={`pl-3 text-right font-semibold ${r.pct === null ? "text-slate-400" : r.pct >= 90 ? "text-emerald-600" : r.pct >= 70 ? "text-amber-600" : "text-rose-600"}`}>{r.pct === null ? "—" : `${r.pct}%`}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}

export default async function DailyLogsPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  await requireUser();
  const client = await findClient(await selectedClientId(sp));
  const today = taskToday();
  const m = monthRange(one(sp.month), today.slice(0, 7));
  const ids = client ? [client.id] : null;
  const [{ tasks: list, logs }, missed, members, names] = await Promise.all([
    repeatingWork(m.start, m.end, ids),
    m.month === today.slice(0, 7) ? missedWork(ids) : Promise.resolve([]),
    teamMembers(),
    db.select({ id: clients.id, name: clients.name }).from(clients),
  ]);
  const person = new Map(members.map((u) => [u.id, memberName(u)]));
  const clientName = new Map(names.map((c) => [c.id, c.name]));
  const days = eachDay(m.start, m.end);
  const open = istHour() < EVENING_HOUR;
  const byPerson = heatRows(list, (t) => t.assigneeId ?? "", logs, days, today, open);
  const byClient = client ? [] : heatRows(list, (t) => t.clientId ?? "", logs, days, today, open);
  const total = byPerson.reduce((a, r) => ({ expected: a.expected + r.expected, logged: a.logged + r.logged, worked: a.worked + r.worked }), { expected: 0, logged: 0, worked: 0 });

  // This week (Mon–today): items done vs target, per repeating task.
  const mon = format(addDays(parseISO(today), -((getDay(parseISO(today)) + 6) % 7)), "yyyy-MM-dd");
  const upTo = checkUpTo(today, istHour());
  const weekTasks = list.filter((t) => t.status !== "done" || (t.endDate ?? "") >= mon);
  const weekLogs = weekTasks.length ? await db.select({ taskId: taskLogs.taskId, items: sql<number>`coalesce(sum(coalesce(${taskLogs.doneCount}, jsonb_array_length(${taskLogs.links}))) filter (where coalesce(${taskLogs.outcome}, 'done') in ('done','partial')),0)::int` })
    .from(taskLogs).where(and(inArray(taskLogs.taskId, weekTasks.map((t) => t.id)), eq(taskLogs.kind, "work"), between(taskLogs.day, mon, today))).groupBy(taskLogs.taskId) : [];
  const items = new Map(weekLogs.map((r) => [r.taskId, r.items]));
  const week = m.month === today.slice(0, 7) ? weekTasks.map((t) => {
    const exp = upTo >= mon ? expectedDays(t, mon, upTo).length : 0;
    return { t, exp, done: items.get(t.id) ?? 0, target: t.target ? t.target * exp : null };
  }).filter((r) => r.exp || r.done).sort((a, b) => (a.target ? a.done / a.target : 1) - (b.target ? b.done / b.target : 1)) : [];

  const link = (month: string) => `/tasks/daily?${new URLSearchParams({ client: client?.id ?? "", month })}`;
  const who = (k: string) => (k ? person.get(k) ?? "Former member" : "Unassigned");
  const cname = (k: string) => (k ? clientName.get(k) ?? "Archived client" : "Internal");

  return <>
    <Link href="/tasks" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-indigo-600"><ArrowLeft size={14} /> Tasks</Link>
    <PageHeader
      title={`Daily logs · ${m.label}`}
      description={`Repeating work${client ? ` for ${client.name}` : ""}: days a log was expected vs days logged. A day counts as missed when nothing is logged by ${EVENING_HOUR}:00. ${MISSED_ALERT} missed days in a row go to Needs you.`}
      actions={<div className="flex items-center gap-1"><Link href={link(m.prev)} className="btn btn-sm" aria-label="Previous month"><ChevronLeft size={14} /></Link>{m.month < today.slice(0, 7) && <Link href={link(m.next)} className="btn btn-sm" aria-label="Next month"><ChevronRight size={14} /></Link>}</div>}
    />
    <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Stat label="Days expected" value={total.expected} />
      <Stat label="Days logged" value={total.logged} />
      <Stat label="Share logged" value={total.expected ? `${Math.round((total.logged / total.expected) * 100)}%` : "—"} />
      <Stat label={`Missed ${MISSED_ALERT}+ days in a row`} value={<span className={missed.length ? "text-rose-600" : ""}>{missed.length}</span>} />
    </div>
    <div className="space-y-5">
      {missed.length > 0 && <Card title={`Missed ${MISSED_ALERT} or more days in a row`} padded={false}>
        <Table head={["Task", ...(client ? [] : ["Client"]), "Owner", "Repeats", "Days missed"]} align={["left", ...(client ? [] : ["left" as const]), "left", "left", "right"]}>
          {missed.map(({ task: t, streak }) => <tr key={t.id}>
            <td><Link href={`/tasks/${t.id}#log`} className="font-medium hover:text-indigo-600">{t.title}</Link></td>
            {!client && <td className="whitespace-nowrap">{cname(t.clientId ?? "")}</td>}
            <td className="whitespace-nowrap text-xs">{who(t.assigneeId ?? "")}</td>
            <td className="whitespace-nowrap text-xs text-slate-500">{recurrenceLabel(t)}</td>
            <td className="text-right font-semibold text-rose-600">{streak}</td>
          </tr>)}
        </Table>
      </Card>}
      {week.length > 0 && <Card title="This week: target vs done" padded={false}>
        <Table head={["Task", ...(client ? [] : ["Client"]), "Service", "Owner", "Days due", "Done", "Target"]} align={["left", ...(client ? [] : ["left" as const]), "left", "left", "right", "right", "right"]}>
          {week.map(({ t, exp, done, target }) => <tr key={t.id}>
            <td><Link href={`/tasks/${t.id}`} className="font-medium hover:text-indigo-600">{t.title}</Link></td>
            {!client && <td className="whitespace-nowrap">{cname(t.clientId ?? "")}</td>}
            <td className="whitespace-nowrap text-xs">{serviceLabel(t.service)}</td>
            <td className="whitespace-nowrap text-xs">{who(t.assigneeId ?? "")}</td>
            <td className="text-right">{exp}</td>
            <td className={`text-right font-semibold ${target && done < target ? "text-amber-600" : "text-emerald-600"}`}>{done}</td>
            <td className="text-right text-slate-500">{target ?? "—"}</td>
          </tr>)}
        </Table>
      </Card>}
      <Card title="By person" padded={false}><Heat rows={byPerson} days={days} name={who} empty={`No repeating work in ${m.label}`} /></Card>
      {!client && <Card title="By client" padded={false}><Heat rows={byClient} days={days} name={cname} empty={`No repeating work in ${m.label}`} /></Card>}
      <p className="flex flex-wrap gap-4 text-xs text-slate-500">{(["done", "part", "missed", "open", "off"] as Cell[]).map((c) => <span key={c} className="inline-flex items-center gap-1.5"><span className={`inline-block h-3 w-3 rounded-sm ${CELL[c].cls}`} />{CELL[c].label}</span>)}</p>
    </div>
  </>;
}
