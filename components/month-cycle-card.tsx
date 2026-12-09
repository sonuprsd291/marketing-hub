import Link from "@/components/client-link";
import { BusinessName } from "./client-options";
import { Check, ArrowRight, CalendarCheck2 } from "lucide-react";
import { monthStatus } from "@/lib/month";
import { cycleProgress, packsForServices, type CycleStep } from "@/lib/month-cycle";
import { TASK_PACKS, expandPack } from "@/lib/task-rules";
import { servicesOf } from "@/lib/client-services";
import { repeatingForMonth } from "@/lib/daily-work-rules";
import { teamMembers, memberName } from "@/lib/tasks";
import { Can } from "@/components/permissions";
import { SubmitButton } from "@/components/client-widgets";
import { Select } from "@/components/select";
import { planMonth } from "@/app/(app)/tasks/actions";
import { createReport } from "@/app/(app)/actions";
import type { Client } from "@/lib/db";

const stateLabel = (s: CycleStep) => (s.state === "done" ? "Done" : s.state === "todo" ? "Next" : s.late ? "Behind" : "To do");

/** One client's month: plan → work → approve → report, with the one action each step needs. */
export async function MonthCycleCard({ client, here }: { client: Client; here: string }) {
  const [status, members] = await Promise.all([monthStatus([client.id]), teamMembers()]);
  const { input, isNew } = status.byClient.get(client.id)!;
  const steps = status.steps(client.id);
  const progress = cycleProgress(steps);
  const q = `?client=${client.id}`;
  const packs = packsForServices(servicesOf(client), false);
  const count = packs.reduce((n, k) => n + expandPack(k, status.month.month).length, 0);
  const repeating = repeatingForMonth(servicesOf(client), status.month.month, status.today);
  const onboarding = TASK_PACKS.find((p) => p.key === "onboarding")!;
  const people = members.filter((m) => m.active);
  const action = (s: CycleStep) => {
    if (s.key === "plan") return s.state === "done" ? <Link href={`/tasks${q}&view=list`} className="cycle-link">See the plan <ArrowRight size={13} /></Link> : null;
    if (s.key === "work") return s.state === "todo" ? null : !input.overdue && input.repeating && input.repeating.daysWorked < input.repeating.days ? <Link href={`/tasks${q}&show=repeating&view=list`} className="cycle-link">See repeating work <ArrowRight size={13} /></Link> : <Link href={`/tasks${q}${input.overdue ? "&show=overdue&view=list" : ""}`} className="cycle-link">{input.overdue ? "See overdue" : "Open tasks"} <ArrowRight size={13} /></Link>;
    if (s.key === "approve") return s.state === "done" ? null : <Link href={`/inbox${q}`} className="cycle-link">Review now <ArrowRight size={13} /></Link>;
    if (input.report === "sent") return <Link href={`/reports${q}&status=sent`} className="cycle-link">View report <ArrowRight size={13} /></Link>;
    if (input.report) return <Link href={`/reports${q}&status=${input.report}`} className="cycle-link">{input.report === "draft" ? "Check and send" : "See what failed"} <ArrowRight size={13} /></Link>;
    return <Can permission="generate_reports"><form action={createReport}><input type="hidden" name="clientId" value={client.id} /><input type="hidden" name="type" value="monthly" /><input type="hidden" name="returnTo" value={here} /><SubmitButton className="cycle-link" pendingText="Building…" permission="generate_reports">Create {status.reportMonth} report <ArrowRight size={13} /></SubmitButton></form></Can>;
  };
  return <section className="cycle-card" aria-labelledby="cycle-title">
    <header className="cycle-head">
      <span className="cycle-head-icon"><CalendarCheck2 size={18} aria-hidden="true" /></span>
      <div className="min-w-0 flex-1"><h2 id="cycle-title">{status.monthName} for {client.name}</h2><p>Plan the work, do it, get approvals, send the report.</p></div>
      <div className="cycle-progress" aria-label={`${progress}% of this month's cycle done`}><span style={{ width: `${progress}%` }} /></div>
      <strong className="cycle-pct">{progress}%</strong>
    </header>
    <ol className="cycle-steps">{steps.map((s, i) => <li key={s.key} className={`cycle-step is-${s.state}${s.late ? " is-late" : ""}`}>
      <span className="cycle-num" aria-hidden="true">{s.state === "done" ? <Check size={13} strokeWidth={3} /> : i + 1}</span>
      <div className="min-w-0 flex-1">
        <p className="cycle-label">{s.label}<span>{stateLabel(s)}</span></p>
        <p className="cycle-text">{s.text}</p>
        {action(s)}
      </div>
    </li>)}</ol>
    {steps[0].state !== "done" && <Can permission="edit_content">
      <form action={planMonth} className="cycle-plan">
        <input type="hidden" name="back" value={here} /><input type="hidden" name="clientId" value={client.id} /><input type="hidden" name="month" value={status.month.month} />
        <div className="min-w-0 flex-1">
          <p className="cycle-plan-title">Plan {status.monthName} in one click</p>
          <p className="cycle-plan-text">Adds {count} standard tasks for the services you provide ({packs.map((k) => TASK_PACKS.find((p) => p.key === k)!.label.replace(/^Monthly /, "")).join(", ")}){repeating.length ? <>, plus repeating work: {repeating.map((r) => `${r.title}, ${r.aMonth}`).join("; ")}</> : null}. Dates already gone move to today. You can edit or delete any task after.</p>
          {isNew && <label className="cycle-plan-check"><input type="checkbox" name="onboarding" defaultChecked /> Also add new-client onboarding ({onboarding.items.length} tasks: access, tracking, audits, first plan)</label>}
        </div>
        <label className="cycle-plan-who"><span className="label">Assign all to</span><Select name="assigneeId" className="input" defaultValue=""><option value="">Unassigned</option>{people.map((m) => <option key={m.id} value={m.id}>{memberName(m)}</option>)}</Select></label>
        <SubmitButton className="btn-primary" pendingText="Planning…">Plan {status.monthName}</SubmitButton>
      </form>
    </Can>}
  </section>;
}

/** Home, all clients: whose month is on track and whose isn't, one row per client. */
export async function MonthBoard({ clients }: { clients: { id: string; name: string; clientGroup?: string | null }[] }) {
  if (!clients.length) return null;
  const status = await monthStatus(clients.map((c) => c.id));
  const rows = clients.map((c) => ({ c, steps: status.steps(c.id) })).sort((a, b) => cycleProgress(a.steps) - cycleProgress(b.steps));
  return <section className="month-board" aria-labelledby="board-title">
    <div className="today-card-head"><h2 id="board-title">{status.monthName} by client</h2><span className="month-board-hint">Least done first</span></div>
    <div className="month-board-table" role="table" aria-label={`${status.monthName} progress by client`}>
      <div className="month-board-row is-head" role="row"><span role="columnheader">Client</span><span role="columnheader">Plan</span><span role="columnheader">Work</span><span role="columnheader">Approvals</span><span role="columnheader">{status.reportMonth} report</span></div>
      {rows.map(({ c, steps }) => <Link key={c.id} href={`/clients/${c.id}`} className="month-board-row" role="row">
        <span className="month-board-client" role="cell"><strong><BusinessName name={c.name} client={c.clientGroup} /></strong><small>{cycleProgress(steps)}% done</small></span>
        {steps.map((s) => <span key={s.key} role="cell" className={`month-board-cell is-${s.state}${s.late ? " is-late" : ""}`} title={`${s.label}: ${s.text}`}><i aria-hidden="true" />{s.short}</span>)}
      </Link>)}
    </div>
  </section>;
}
