import Link from "@/components/client-link";
import { BusinessName } from "./client-options";
import { monthStatus } from "@/lib/month";
import { cycleProgress, packsForServices } from "@/lib/month-cycle";
import { TASK_PACKS, expandPack } from "@/lib/task-rules";
import { servicesOf } from "@/lib/client-services";
import { repeatingForMonth } from "@/lib/daily-work-rules";
import { teamMembers, memberName } from "@/lib/tasks";
import { Can } from "@/components/permissions";
import { SubmitButton } from "@/components/client-widgets";
import { Select } from "@/components/select";
import { planMonth } from "@/app/(app)/tasks/actions";
import type { Client } from "@/lib/db";

/** Tasks, one client: add the month's standard work in one click. Gone once the month has a plan. */
export async function PlanMonth({ client, back }: { client: Client; back: string }) {
  const [status, members] = await Promise.all([monthStatus([client.id]), teamMembers()]);
  if (status.steps(client.id)[0].state === "done") return null;
  const { isNew } = status.byClient.get(client.id)!;
  const packs = packsForServices(servicesOf(client), false), count = packs.reduce((n, k) => n + expandPack(k, status.month.month).length, 0);
  const repeating = repeatingForMonth(servicesOf(client), status.month.month, status.today);
  const onboarding = TASK_PACKS.find((p) => p.key === "onboarding")!, people = members.filter((m) => m.active);
  return <Can permission="edit_content"><details className="seo-check">
    <summary>Add {status.monthName}&apos;s standard tasks <span>· {count} tasks for the services you provide</span></summary>
    <form action={planMonth} className="cycle-plan mt-3">
      <input type="hidden" name="back" value={back} /><input type="hidden" name="clientId" value={client.id} /><input type="hidden" name="month" value={status.month.month} />
      <div className="min-w-0 flex-1">
        <p className="cycle-plan-title">Plan {status.monthName} in one click</p>
        <p className="cycle-plan-text">Adds {count} standard tasks for the services you provide ({packs.map((k) => TASK_PACKS.find((p) => p.key === k)!.label.replace(/^Monthly /, "")).join(", ")}){repeating.length ? <>, plus repeating work: {repeating.map((r) => `${r.title}, ${r.aMonth}`).join("; ")}</> : null}. Dates already gone move to today. You can edit or delete any task after.</p>
        {isNew && <label className="cycle-plan-check"><input type="checkbox" name="onboarding" defaultChecked /> Also add new-client onboarding ({onboarding.items.length} tasks: access, tracking, audits, first plan)</label>}
      </div>
      <label className="cycle-plan-who"><span className="label">Assign all to</span><Select name="assigneeId" className="input" defaultValue=""><option value="">Unassigned</option>{people.map((m) => <option key={m.id} value={m.id}>{memberName(m)}</option>)}</Select></label>
      <SubmitButton className="btn-primary" pendingText="Planning…">Plan {status.monthName}</SubmitButton>
    </form>
  </details></Can>;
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
