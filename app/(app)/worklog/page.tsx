import Link from "@/components/client-link";
import { format, parseISO } from "date-fns";
import { ChevronLeft, ChevronRight, ExternalLink, ListChecks, Pencil } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { findClient, one, selectedClientId, type SP } from "@/lib/queries";
import { teamMembers, memberName, taskToday, taskClients } from "@/lib/tasks";
import { workLogEntries, openTasksFor } from "@/lib/work-log";
import { TASK_SERVICES, serviceLabel, fmtMinutes } from "@/lib/task-rules";
import { TIME_CHOICES, DAY_TARGET_MINUTES, weekOf, totalsBy, missingDays, dayProgress, timeLabel, canChange, earliestDay } from "@/lib/work-log-rules";
import { shift } from "@/lib/dates";
import { PageHeader, Card, Table, Empty, Flash, Tabs, Stat } from "@/components/ui";
import { Select } from "@/components/select";
import { SubmitButton } from "@/components/client-widgets";
import { clientOptionNodes } from "@/components/client-options";
import { ReportTools } from "@/components/channel-tools";
import { addWorkLog, updateWorkLog, deleteWorkLog } from "./actions";

const isDay = (v: string | undefined) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(parseISO(v).getTime());
const dayName = (d: string, f = "EEE d MMM") => format(parseISO(d), f);
const hours = (m: number) => Math.round((m / 60) * 10) / 10;

export default async function WorkLogPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const user = await requireUser();
  const today = taskToday();
  const tab = one(sp.tab) === "team" ? "team" : "me";
  const day = isDay(one(sp.day)) && one(sp.day)! <= today ? one(sp.day)! : today;
  const canLog = hasPermission(user.role, "edit_content");
  const manager = hasPermission(user.role, "manage_team");
  const members = await teamMembers();
  const nameOf = new Map(members.map((m) => [m.id, memberName(m)]));
  const whoParam = one(sp.who);
  const who = whoParam && nameOf.has(whoParam) ? whoParam : user.userId;
  const mine = who === user.userId;
  const week = weekOf(day);
  const link = (over: Record<string, string>) => `/worklog?${new URLSearchParams(Object.entries({ tab, day, ...(mine ? {} : { who }), ...over }).filter(([, v]) => v))}`;
  const here = link({});

  if (tab === "team") return <TeamView sp={sp} today={today} day={day} week={week} members={members} nameOf={nameOf} link={link} />;

  const [entries, clientList, myTasks] = await Promise.all([
    workLogEntries(week[0], week[6], { userId: who }),
    canLog && mine ? taskClients() : Promise.resolve([]),
    canLog && mine ? openTasksFor(user.userId) : Promise.resolve([]),
  ]);
  const todays = entries.filter((r) => r.e.day === day);
  const dayTotal = todays.reduce((n, r) => n + r.e.minutes, 0);
  const { total } = totalsBy(entries.map((r) => r.e), (e) => e.day);
  const weekTotal = entries.reduce((n, r) => n + r.e.minutes, 0);
  const gaps = missingDays(week, new Set(total.keys()), today);
  const editId = one(sp.edit);
  const editing = mine ? todays.find((r) => r.e.id === editId && canChange(r.e, { id: user.userId, manager }, today))?.e : undefined;
  const defaultClient = editing ? editing.clientId ?? "" : (await findClient(await selectedClientId(sp)))?.id ?? "";
  const person = nameOf.get(who) ?? "Former member";

  return <>
    <PageHeader
      title="Work log"
      description="Write down what you worked on, for which client and how long. No task needed. It takes 10 seconds, so log as you go."
      actions={<Link href="/tasks" className="btn"><ListChecks size={14} /> Tasks</Link>}
    />
    <Flash sp={sp} />
    <Tabs active="me" items={[{ key: "me", label: mine ? "My day" : `${person}'s day`, href: `/worklog?day=${day}` }, { key: "team", label: "Team", href: `/worklog?tab=team&day=${day}` }]} />

    <div className="grid gap-5 lg:grid-cols-3">
      <div className="space-y-5 lg:col-span-2">
        {canLog && mine && <Card title={editing ? "Change this entry" : "What did you work on?"} id="log">
          <WorkLogForm key={editing?.id ?? day} back={editing ? link({}) : here} day={editing?.day ?? day} today={today} earliest={earliestDay(today, manager)} clients={clientList} tasks={myTasks} clientId={defaultClient} entry={editing} />
        </Card>}

        <Card padded={false} title={<span className="flex items-center gap-2">
          <Link href={link({ day: shift(day, -1), edit: "" })} className="btn btn-sm" aria-label="Previous day"><ChevronLeft size={14} /></Link>
          <span>{day === today ? "Today" : dayName(day, "EEEE d MMM")}</span>
          {day < today && <Link href={link({ day: shift(day, 1), edit: "" })} className="btn btn-sm" aria-label="Next day"><ChevronRight size={14} /></Link>}
          {day !== today && <Link href={link({ day: today, edit: "" })} className="text-xs font-normal text-indigo-600 hover:underline">Back to today</Link>}
        </span>} actions={<span className="text-sm font-semibold text-slate-700">{fmtMinutes(dayTotal)}<span className="font-normal text-slate-400"> of {fmtMinutes(DAY_TARGET_MINUTES)}</span></span>}>
          <div className="h-1.5 bg-slate-100"><div className={`h-1.5 ${dayTotal >= DAY_TARGET_MINUTES ? "bg-emerald-500" : "bg-indigo-500"}`} style={{ width: `${dayProgress(dayTotal)}%` }} /></div>
          {todays.length ? <ul className="divide-y divide-slate-100">{todays.map(({ e, clientName, taskTitle }) => <li key={e.id} className="flex items-start gap-3 px-5 py-3">
            <span className="mt-0.5 w-16 shrink-0 rounded-md bg-emerald-50 px-2 py-1 text-center text-xs font-semibold text-emerald-700">{fmtMinutes(e.minutes)}</span>
            <div className="min-w-0 flex-1">
              <p className="whitespace-pre-wrap text-sm text-slate-800">{e.note}</p>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                <span className="font-medium text-slate-700">{clientName ?? "Internal"}</span><span>· {serviceLabel(e.service)}</span>
                {e.taskId && taskTitle && <Link href={`/tasks/${e.taskId}`} className="hover:text-indigo-600">· Task: {taskTitle}</Link>}
                {e.link && <a href={e.link} target="_blank" rel="noreferrer" className="inline-flex max-w-64 items-center gap-1 text-indigo-600 hover:underline"><ExternalLink size={11} className="shrink-0" /><span className="truncate">{e.link.replace(/^https?:\/\/(www\.)?/, "")}</span></a>}
              </p>
            </div>
            {canLog && canChange(e, { id: user.userId, manager }, today) && <div className="flex shrink-0 items-center gap-3">
              {mine && <Link href={`${link({ edit: e.id })}#log`} className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-indigo-600"><Pencil size={11} /> Edit</Link>}
              <form action={deleteWorkLog}><input type="hidden" name="id" value={e.id} /><input type="hidden" name="back" value={here} /><SubmitButton className="text-xs text-slate-400 hover:text-rose-600" confirm="Remove this entry?">Remove</SubmitButton></form>
            </div>}
          </li>)}</ul> : <div className="p-5"><Empty title={day === today ? "Nothing logged yet today" : "Nothing logged this day"}>{mine && canLog ? "Add what you worked on above." : undefined}</Empty></div>}
        </Card>
      </div>

      <div className="space-y-5">
        <Card title={`Week of ${dayName(week[0], "d MMM")}`} actions={<span className="text-sm font-semibold text-slate-700">{fmtMinutes(weekTotal)}</span>}>
          <ul className="space-y-1.5">{week.map((d) => {
            const m = total.get(d) ?? 0, future = d > today, missed = gaps.includes(d);
            return <li key={d}>
              {future ? <div className="flex items-center gap-3 rounded-lg px-2 py-1.5 text-sm text-slate-300"><span className="w-20">{dayName(d, "EEE d")}</span></div>
                : <Link href={link({ day: d, edit: "" })} className={`flex items-center gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50 ${d === day ? "bg-indigo-50 font-semibold" : ""}`}>
                  <span className="w-20 text-slate-700">{dayName(d, "EEE d")}</span>
                  <span className="h-1.5 flex-1 rounded-full bg-slate-100"><span className={`block h-1.5 rounded-full ${m >= DAY_TARGET_MINUTES ? "bg-emerald-500" : "bg-indigo-400"}`} style={{ width: `${dayProgress(m)}%` }} /></span>
                  <span className={`w-14 text-right text-xs ${missed ? "font-semibold text-rose-600" : "text-slate-500"}`}>{m ? fmtMinutes(m) : missed ? "Missing" : "—"}</span>
                </Link>}
            </li>;
          })}</ul>
          {mine && gaps.length > 0 && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Nothing logged on {gaps.map((d) => dayName(d, "EEE")).join(", ")}. Click a day to fill it in.</p>}
        </Card>
        <Card title="How it works">
          <ul className="list-disc space-y-1.5 pl-4 text-sm text-slate-600">
            <li><strong>Tasks</strong> are what needs doing. <strong>Work log</strong> is what you actually did and how long it took.</li>
            <li>One line per piece of work. Pick the client, tap the time, press Log.</li>
            <li>Forgot a day? Use the arrows or click a day in the week. You can fill in the last 7 days.</li>
            <li>Working on a task? Pick it under &ldquo;Link or task&rdquo; and the client fills in for you.</li>
          </ul>
        </Card>
      </div>
    </div>
  </>;
}

type Entry = { id: string; note: string; minutes: number; day: string; service: string; clientId: string | null; taskId: string | null; link: string | null };
function WorkLogForm({ back, day, today, earliest, clients, tasks, clientId, entry }: {
  back: string; day: string; today: string; earliest: string; clients: { id: string; name: string; clientGroup: string | null }[];
  tasks: { id: string; title: string; clientName: string | null }[]; clientId: string; entry?: Entry;
}) {
  const preset = entry && (TIME_CHOICES as readonly number[]).includes(entry.minutes) ? entry.minutes : null;
  const typed = entry && !preset ? fmtMinutes(entry.minutes) : "";
  return <form action={entry ? updateWorkLog : addWorkLog} className="space-y-4">
    <input type="hidden" name="back" value={back} />
    {entry && <input type="hidden" name="id" value={entry.id} />}
    <textarea name="note" required maxLength={2000} rows={2} className="input" defaultValue={entry?.note} placeholder="e.g. Designed 3 Diwali posts, Built 5 backlinks, Client call about January plan" autoFocus={!!entry} />
    <p className="-mt-2 text-xs text-slate-400">Don&apos;t write lead names, phone numbers or emails here.</p>
    <div className="grid gap-3 sm:grid-cols-3">
      <label className="block"><span className="label">Client</span><Select name="clientId" className="input" defaultValue={clientId} searchable><option value="">Internal (agency)</option>{clientOptionNodes(clients)}</Select></label>
      <label className="block"><span className="label">Service</span><Select name="service" className="input" defaultValue={entry?.service ?? "other"}>{TASK_SERVICES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</Select></label>
      <label className="block"><span className="label">Date</span><input type="date" name="day" className="input" defaultValue={day} max={today} min={earliest} required /></label>
    </div>
    <fieldset>
      <legend className="label">How long?</legend>
      <div className="worklog-times">
        {TIME_CHOICES.map((m) => <label key={m}><input type="radio" name="minutes" value={m} defaultChecked={preset === m} /><span>{timeLabel(m)}</span></label>)}
        <input name="customMinutes" className="input worklog-custom" placeholder="or type: 2h 15m" defaultValue={typed} aria-label="Time spent, typed" />
      </div>
    </fieldset>
    <details className="text-sm" open={!!(entry?.link || entry?.taskId)}>
      <summary className="cursor-pointer text-slate-500 hover:text-slate-800">Link or task (optional)</summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="block"><span className="label">Link to the work</span><input name="link" type="url" className="input" defaultValue={entry?.link ?? ""} placeholder="https://…" /></label>
        <label className="block"><span className="label">For one of my tasks</span><Select name="taskId" className="input" defaultValue={entry?.taskId ?? ""} searchable><option value="">No task</option>{tasks.map((t) => <option key={t.id} value={t.id}>{t.clientName ? `${t.clientName} · ` : ""}{t.title}</option>)}</Select></label>
      </div>
    </details>
    <div className="flex items-center gap-3">
      <SubmitButton className="btn-primary" pendingText="Saving…">{entry ? "Save changes" : "Log work"}</SubmitButton>
      {entry && <Link href={back} className="btn">Cancel</Link>}
    </div>
  </form>;
}

async function TeamView({ sp, today, day, week, members, nameOf, link }: {
  sp: Record<string, string | string[] | undefined>; today: string; day: string; week: string[];
  members: { id: string; name: string | null; email: string; active: boolean }[]; nameOf: Map<string, string>; link: (o: Record<string, string>) => string;
}) {
  const client = await findClient(await selectedClientId(sp));
  const rows = await workLogEntries(week[0], week[6], client ? { clientId: client.id } : {});
  const byPerson = totalsBy(rows.map((r) => r.e), (e) => e.userId ?? "");
  const byClient = totalsBy(rows.map((r) => ({ ...r.e, c: r.clientName ?? "Internal" })), (e) => e.c);
  const people = [...new Set([...members.filter((m) => m.active).map((m) => m.id), ...byPerson.total.keys()])];
  const weekTotal = rows.reduce((n, r) => n + r.e.minutes, 0);
  const daysOn = (id: string) => new Set(byPerson.byDay.get(id)?.keys() ?? []);
  const behind = client ? [] : people.filter((id) => missingDays(week, daysOn(id), today).length > 0);
  const who = (id: string) => (id ? nameOf.get(id) ?? "Former member" : "Former member");
  const csv: (string | number)[][] = [
    ["Date", "Person", "Client", "Service", "Task", "What was done", "Minutes", "Hours", "Link"],
    ...[...rows].reverse().map(({ e, clientName, taskTitle }) => [e.day, who(e.userId ?? ""), clientName ?? "Internal", serviceLabel(e.service), taskTitle ?? "", e.note, e.minutes, hours(e.minutes), e.link ?? ""]),
  ];
  const go = (d: string) => `/worklog?tab=team&day=${d}`;

  return <>
    <PageHeader
      title="Work log"
      description={`Who worked on what${client ? ` for ${client.name}` : ""} this week. Red means a working day with nothing logged. Click any day to see the details.`}
      actions={<><div className="flex items-center gap-1"><Link href={go(shift(week[0], -7))} className="btn btn-sm" aria-label="Previous week"><ChevronLeft size={14} /></Link>{week[6] < today && <Link href={go(shift(week[0], 7))} className="btn btn-sm" aria-label="Next week"><ChevronRight size={14} /></Link>}</div><ReportTools rows={csv} name={`work-log-${week[0]}`} /></>}
    />
    <Flash sp={sp} />
    <Tabs active="team" items={[{ key: "me", label: "My day", href: `/worklog?day=${day}` }, { key: "team", label: "Team", href: link({ tab: "team" }) }]} />

    <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Stat label={`Week of ${dayName(week[0], "d MMM")}`} value={fmtMinutes(weekTotal)} />
      <Stat label="People who logged" value={`${[...byPerson.total.keys()].length} of ${people.length}`} />
      <Stat label="Clients worked on" value={[...byClient.total.keys()].filter((k) => k !== "Internal").length} />
      <Stat label="Behind on logging" value={<span className={behind.length ? "text-rose-600" : ""}>{client ? "—" : behind.length}</span>} />
    </div>

    <div className="space-y-5">
      <Card title="Hours by person" padded={false}>
        {people.length ? <Table head={["Person", ...week.map((d) => dayName(d, "EEE d")), "Total"]} align={["left", ...week.map(() => "right" as const), "right"]}>
          {people.map((id) => {
            const days = byPerson.byDay.get(id), gaps = client ? [] : missingDays(week, daysOn(id), today);
            return <tr key={id}>
              <td className="whitespace-nowrap font-medium">{id ? <Link href={`/worklog?who=${id}&day=${day}`} className="hover:text-indigo-600">{who(id)}</Link> : who(id)}</td>
              {week.map((d) => {
                const m = days?.get(d) ?? 0;
                return <td key={d} className={`text-right text-xs ${gaps.includes(d) ? "bg-rose-50" : ""}`}>
                  {d > today ? "" : id ? <Link href={`/worklog?who=${id}&day=${d}`} className={m ? "font-semibold text-slate-800 hover:text-indigo-600" : gaps.includes(d) ? "text-rose-600" : "text-slate-300"}>{m ? fmtMinutes(m) : gaps.includes(d) ? "None" : "—"}</Link> : m ? fmtMinutes(m) : "—"}
                </td>;
              })}
              <td className="text-right font-semibold">{fmtMinutes(byPerson.total.get(id) ?? 0)}</td>
            </tr>;
          })}
        </Table> : <div className="p-6"><Empty title="No team members yet" /></div>}
      </Card>

      <Card title="Hours by client" padded={false}>
        {byClient.total.size ? <Table head={["Client", "Hours", "Share"]} align={["left", "right", "right"]}>
          {[...byClient.total].sort((a, b) => b[1] - a[1]).map(([name, m]) => <tr key={name}>
            <td className="font-medium">{name}</td><td className="text-right">{fmtMinutes(m)}</td>
            <td className="text-right text-slate-500">{weekTotal ? Math.round((m / weekTotal) * 100) : 0}%</td>
          </tr>)}
        </Table> : <div className="p-6"><Empty title="Nothing logged this week yet">Team members add entries from the My day tab.</Empty></div>}
      </Card>
    </div>
  </>;
}
