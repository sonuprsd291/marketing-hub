import { Check, ArrowRight } from "lucide-react";
import Link from "@/components/client-link";
import type { Client } from "@/lib/db";
import { activeClients, findClient, one, selectedClientId, type SP } from "@/lib/queries";
import { offersAds } from "@/lib/client-services";
import { adWorkflowFor } from "@/lib/ad-workflow";
import { adHref, adNext, REPEAT_LABEL, type AdItemState, type AdStepState } from "@/lib/ad-workflow-steps";
import { tickAdItem } from "@/app/(app)/ads/workflow-actions/actions";
import { SubmitButton } from "./client-widgets";
import { Can } from "./permissions";
import { Badge, Card, Empty, Flash, PageHeader, Table } from "./ui";

const TONE = { done: "green", problem: "red", doing: "blue", todo: "gray", idle: "gray" } as const;
const stateText = (s: AdStepState) => s.status === "done" ? "Done" : s.status === "problem" ? `${s.problems} to fix` : s.status === "idle" ? "Starts when ads run" : `${s.done} of ${s.total}`;
const stepHref = (clientId: string, key: string) => `/ads/workflow?client=${clientId}&step=${key}`;

/** Ads → Workflow: the seven-step ads SOP for one client, or where every client stands. */
export async function AdWorkflowPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams, c = await findClient(await selectedClientId(sp));
  if (!c) return <AllClients sp={sp} />;
  const states = (await adWorkflowFor([c])).get(c.id)!, next = adNext(states), wanted = one(sp.step), open = states.find((s) => s.step.key === (wanted || next[0]?.step.key)) ?? states[0];
  return <>
    <PageHeader title="Ads workflow" description={`${c.name} · Seven steps in the order the work happens. Do them in any order, and mark what doesn't apply as not needed.`} />
    <Flash sp={sp} />
    <NextUp c={c} next={next} />
    <nav aria-label="Steps" className="adw-track"><ol>{states.map((s) => <li key={s.step.key} className={`is-${s.status}`}><Link href={stepHref(c.id, s.step.key)} scroll={false} aria-current={s === open ? "step" : undefined}>
      <span className="adw-num" aria-hidden="true">{s.status === "done" ? <Check size={13} strokeWidth={3} /> : s.step.n}</span><span><b>{s.step.title}</b><small>{stateText(s)}</small></span>
    </Link></li>)}</ol></nav>
    <section className="adw-step" aria-labelledby="adw-step">
      <header><h2 id="adw-step">{open.step.n}. {open.step.title}</h2><Badge tone={TONE[open.status]}>{stateText(open)}</Badge><span className="adw-repeat">{REPEAT_LABEL[open.step.repeat]}</span><p>{open.step.output}</p></header>
      <ul>{open.items.map((i) => <Item key={i.id} c={c} i={i} />)}</ul>
    </section>
    <p className="mt-4 text-xs text-slate-500">The Hub ticks what it can see. Weekly steps start again on Monday, monthly steps on the 1st. Ticking is only a note for the team: it changes nothing in the ad account.</p>
  </>;
}

function Item({ c, i }: { c: Client; i: AdItemState }) {
  const closed = i.status === "done" || i.status === "skipped";
  return <li className={`adw-item is-${i.status}`}>
    <span className="adw-tick" aria-hidden="true">{i.status === "done" ? <Check size={11} strokeWidth={3} /> : i.status === "skipped" ? "–" : i.status === "problem" ? "!" : ""}</span>
    <div className="min-w-0 flex-1">
      <p className="adw-label">{i.label}<span className="sr-only">{i.status === "problem" ? ": needs fixing" : i.status === "open" ? ": to do" : i.status === "skipped" ? ": not needed" : ": done"}</span></p>
      {i.detail && <p className="adw-detail">{i.detail}</p>}
      {!closed && <p className="adw-how">{i.how}</p>}
    </div>
    {(!closed || i.ticked) && <div className="adw-act">
      {!closed && <Link href={adHref(i.href, c.id)} className="btn btn-sm">{i.go}</Link>}
      <Can permission="edit_content"><form action={tickAdItem}><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="item" value={i.id} />
        {closed ? <SubmitButton name="mark" value="clear" className="adw-link">Undo</SubmitButton> : <><SubmitButton name="mark" value="done" className="adw-link">{i.status === "problem" ? "Handled" : "Tick"}</SubmitButton><SubmitButton name="mark" value="skip" className="adw-link">Not needed</SubmitButton></>}
      </form></Can>
    </div>}
  </li>;
}

function NextUp({ c, next }: { c: Client; next: ReturnType<typeof adNext> }) {
  const [first, ...rest] = next;
  if (!first) return <section className="adw-next is-clear"><div><p className="adw-eyebrow">Do this next</p><h2>Nothing to do right now</h2><p>The weekly steps start again on Monday.</p></div></section>;
  return <section className={`adw-next${first.item.status === "problem" ? " is-problem" : ""}`} aria-labelledby="adw-next">
    <div className="min-w-0 flex-1">
      <p className="adw-eyebrow">{first.item.status === "problem" ? "Fix this first" : "Do this next"} · Step {first.step.n}, {first.step.title}</p>
      <h2 id="adw-next">{first.item.act}</h2>
      <p>{first.item.detail && <>{first.item.detail}. </>}{first.item.how}</p>
      {rest.length > 0 && <p className="adw-then">Then: {rest.map((r, i) => <span key={r.item.id}>{i > 0 && ", "}<Link href={stepHref(c.id, r.step.key)} className="link">{r.item.act}</Link></span>)}</p>}
    </div>
    <Link href={adHref(first.item.href, c.id)} className="btn btn-primary">{first.item.go}<ArrowRight size={14} aria-hidden="true" /></Link>
  </section>;
}

/** The next ads step on the Ads overview. */
export async function AdNextCard({ client }: { client: Client }) {
  const states = (await adWorkflowFor([client])).get(client.id)!;
  return <><NextUp c={client} next={adNext(states)} /><p className="-mt-2 mb-5 text-right text-sm"><Link href={`/ads/workflow?client=${client.id}`} className="link">All 7 steps</Link></p></>;
}

async function AllClients({ sp }: { sp: Awaited<SP> }) {
  const list = (await activeClients()).filter((c) => offersAds(c)), all = await adWorkflowFor(list);
  const rows = list.map((c) => { const states = all.get(c.id)!; return { c, states, next: adNext(states, 1)[0], problems: states.reduce((n, s) => n + s.problems, 0) }; }).sort((a, b) => b.problems - a.problems || a.c.name.localeCompare(b.c.name));
  return <>
    <PageHeader title="Ads workflow" description="What to do next on each client's ads. Clients with something to fix come first." />
    <Flash sp={sp} />
    <Card padded={false}>{rows.length ? <Table head={["Client", "Do this next", "Steps"]}>{rows.map(({ c, states, next }) => <tr key={c.id}>
      <td><Link href={`/ads/workflow?client=${c.id}`} className="font-medium hover:text-indigo-600">{c.name}</Link></td>
      <td>{next ? <><p className="font-medium">{next.item.act}</p><p className="text-xs text-slate-500">{next.step.n}. {next.step.title}{next.item.detail && ` · ${next.item.detail}`}</p></> : <span className="text-slate-500">Nothing right now</span>}</td>
      <td><span className="adw-dots">{states.map((s) => <span key={s.step.key} className={`is-${s.status}`} title={`${s.step.title}: ${stateText(s)}`}><span aria-hidden="true">{s.step.n}</span><span className="sr-only">{s.step.title}: {stateText(s)}. </span></span>)}</span></td>
    </tr>)}</Table> : <div className="p-6"><Empty title="No ads clients yet">Turn on Meta Ads or Google Ads in a client&apos;s services.</Empty></div>}</Card>
  </>;
}
