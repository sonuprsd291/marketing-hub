import { cache } from "react";
import Link from "@/components/client-link";
import type { Client } from "@/lib/db";
import { activeClients, findClient, selectedClientId, type SP } from "@/lib/queries";
import { offersAds } from "@/lib/client-services";
import { money, num } from "@/lib/format";
import { adWorkflowFor } from "@/lib/ad-workflow";
import { adHref, adNext, adPhaseStates, type AdItemState, type AdStepKey, type AdStepState, type PlatformFacts } from "@/lib/ad-workflow-steps";
import { tickAdItem } from "@/app/(app)/ads/workflow-actions/actions";
import { ChooseClient } from "./choose-client";
import { SubmitButton } from "./client-widgets";
import { Can } from "./permissions";
import { Badge, Card, Empty, Flash, Fold, NextStepCard, PageHeader, Table } from "./ui";

/** Read once per page, however many parts of it need the steps. */
const workflowOf = cache(async (c: Client) => (await adWorkflowFor([c])).get(c.id)!);
const countText = (s: AdStepState) => s.status === "done" ? "✓ Step done" : s.status === "idle" ? "Checklist: starts when ads run" : `Checklist ${s.done}/${s.total}`;

/** The step's checklist, folded into one row under the page title so the work starts high on the screen. */
export async function AdStepCheck({ client, step }: { client: Client; step: AdStepKey }) {
  const st = (await workflowOf(client)).states.find((s) => s.step.key === step);
  if (!st) return null;
  const open = st.items.find((i) => i.status === "problem") ?? st.items.find((i) => i.status === "open");
  return <details className="seo-check">
    <summary>{countText(st)}{open && <span> · {open.status === "problem" ? "fix first" : "next"}: {open.act}</span>}</summary>
    <ul className="adw-list">{st.items.map((i) => <Item key={i.id} c={client} i={i} here={st.step.href} />)}</ul>
  </details>;
}

function Item({ c, i, here }: { c: Client; i: AdItemState; here: string }) {
  const closed = i.status === "done" || i.status === "skipped", todo = i.status === "open" || i.status === "problem";
  return <li className={`is-${i.status}`}>
    <span className="adw-tick" aria-hidden="true">{i.status === "done" ? "✓" : i.status === "skipped" ? "–" : i.status === "problem" ? "!" : ""}</span>
    <span className="adw-body min-w-0 flex-1"><b>{i.label}</b><span className="sr-only">{i.status === "problem" ? ": needs fixing" : todo ? ": to do" : i.status === "idle" ? ": starts when ads run" : i.status === "skipped" ? ": not needed" : ": done"}</span>
      {i.detail && <small className="adw-detail">{i.detail}</small>}{todo && <small>{i.how}</small>}</span>
    {(todo || i.ticked) && <span className="adw-act">
      {todo && i.href !== here && <Link href={adHref(i.href, c.id)}>{i.go}</Link>}
      {(!closed || i.ticked) && <Can permission="edit_content"><form action={tickAdItem}><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="item" value={i.id} />
        {closed ? <SubmitButton name="mark" value="clear" className="">Undo</SubmitButton> : <><SubmitButton name="mark" value="done" className="">{i.auto ? "Tick anyway" : "Tick"}</SubmitButton><SubmitButton name="mark" value="skip" className="">Not needed</SubmitButton></>}
      </form></Can>}
    </span>}
  </li>;
}

/** The one thing to do next, on the Ads overview. */
export async function AdNextCard({ client }: { client: Client }) {
  const [next] = adNext((await workflowOf(client)).states, 1);
  if (!next) return <section className="mb-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-900">Nothing to do on {client.name}&apos;s ads right now. The weekly checks start again on Monday.</section>;
  const { step, item } = next;
  return <NextStepCard label={`${item.status === "problem" ? "Fix this first" : "Do this next"} · ${step.title}`} title={item.act} action={<Link href={adHref(item.href, client.id)} className="btn-primary">{item.go} →</Link>}>
    {item.detail && `${item.detail}. `}<span className="text-slate-500">{item.how}</span>
  </NextStepCard>;
}

/** Where the four phases stand and the jobs after the first one, on the Ads overview. */
export async function AdStanding({ client }: { client: Client }) {
  const { states } = await workflowOf(client), jobs = adNext(states, 5).slice(1);
  return <div className="seo-pair mb-6">
    <section className="seo-top" aria-labelledby="ads-work"><div className="seo-top-head"><h2 id="ads-work">Where the work stands</h2></div>
      <ul className="seo-phases">{adPhaseStates(states).filter((p) => p.steps.length).map((p) => <li key={p.phase.key}>
        <div><strong>{p.phase.title}</strong><Badge tone={p.problems ? "red" : !p.total ? "gray" : p.done === p.total ? "green" : p.done ? "amber" : "gray"}>{p.problems ? `${p.problems} to fix` : !p.total ? "Starts when ads run" : p.done === p.total ? "Done" : p.done ? `${p.done} of ${p.total}` : "Not started"}</Badge></div>
        <span className="seo-phase-bar" aria-hidden="true"><i style={{ width: `${p.total ? Math.round((p.done / p.total) * 100) : 0}%` }} /></span>
        <p>{p.open ? `Still open: ${p.open.act}` : p.total ? "Everything is done." : p.phase.what}</p>
      </li>)}</ul>
    </section>
    <section className="seo-top" aria-labelledby="ads-jobs"><div className="seo-top-head"><h2 id="ads-jobs">After that</h2></div>
      {!jobs.length ? <p className="text-sm text-slate-500">Nothing else to do right now.</p> : <ol>{jobs.map(({ step, item }, n) => <li key={item.id}><Link href={adHref(item.href, client.id)} className={`seo-top-row${item.status === "problem" ? " is-high" : ""}`}>
        <span className="queue-rank" aria-hidden="true">{n + 2}</span>
        <span className="min-w-0 flex-1"><span className="seo-top-title">{item.act}</span><span className="seo-top-meta">{step.title}{item.detail && ` · ${item.detail}`}</span></span>
      </Link></li>)}</ol>}
    </section>
  </div>;
}

/** The next ads job for each client, clients with something to fix first. Read once per page. */
const jobsByClient = cache(async () => {
  const list = (await activeClients()).filter((c) => offersAds(c)), all = await adWorkflowFor(list);
  return list.map((c) => { const { states } = all.get(c.id)!; return { c, phases: adPhaseStates(states), next: adNext(states, 1)[0], problems: states.reduce((n, s) => n + s.problems, 0) }; }).sort((a, b) => b.problems - a.problems || a.c.name.localeCompare(b.c.name));
});

/** All clients: the one thing to do next. */
export async function AdNextAll() {
  const first = (await jobsByClient()).find((r) => r.next);
  if (!first?.next) return null;
  return <NextStepCard label={`${first.problems ? "Fix this first" : "Do this next"} · ${first.c.name}`} title={first.next.item.act} action={<Link href={adHref(first.next.item.href, first.c.id)} className="btn-primary">{first.next.item.go} →</Link>}>{first.next.item.detail}</NextStepCard>;
}

/** All clients: every client's next step, folded. */
export async function AdsByClient() {
  const rows = await jobsByClient(), more = rows.length;
  if (!more) return null;
  return <Fold padded={false} title="Next step for every client" hint={`${more} ${more === 1 ? "client" : "clients"}${rows.some((r) => r.problems) ? `, ${rows.filter((r) => r.problems).length} with something to fix` : ""}`}><Table head={["Client", "Do this next", ...rows[0].phases.map((p) => p.phase.title)]}>{rows.map(({ c, phases, next }) => <tr key={c.id}>
    <td><Link href={`/ads?client=${c.id}`} className="font-medium hover:text-indigo-600">{c.name}</Link></td>
    <td>{next ? <><p className="font-medium">{next.item.act}</p><p className="text-xs text-slate-500">{next.item.detail}</p></> : <span className="text-slate-500">Nothing right now</span>}</td>
    {phases.map((p) => <td key={p.phase.key} className="tabular-nums">{p.problems ? <span className="font-medium text-red-700">{p.problems} to fix</span> : p.total ? `${p.done}/${p.total}` : "–"}</td>)}
  </tr>)}</Table></Fold>;
}

/** Ads → step 1: is each account connected, is data arriving and are results being counted? */
export async function AdSetupPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams, c = await findClient(await selectedClientId(sp)), title = "Accounts & tracking", why = "Is each ad account connected, is data arriving, and are leads or sales being counted?";
  if (!c) return <><PageHeader title={title} description={why} /><ChooseClient path="/ads/setup" why="Accounts are set up per client." /></>;
  const { facts: f } = await workflowOf(c), cash = (v: number) => money(v, f.currency), result = f.ecommerce ? "Sales" : "Leads", edit = (s: string) => `/clients/${c.id}/edit#${s}`;
  const rows = ([["Meta Ads", f.meta], ["Google Ads", f.google]] as [string, PlatformFacts][]).filter(([, p]) => p.offered || p.connected);
  const state = (p: PlatformFacts): ["green" | "red" | "gray", string] => !p.connected ? ["red", "Not connected"] : p.stale ? ["red", "Data stopped"] : !p.last ? ["gray", "No data yet"] : !p.data30 ? ["gray", "No data in 30 days"] : !p.spend30 ? ["gray", "No spend yet"] : p.results30 ? ["green", "Working"] : ["red", `No ${result.toLowerCase()} counted`];
  return <>
    <PageHeader title={title} description={`${c.name} · ${why}`} /><Flash sp={sp} />
    <AdStepCheck client={c} step="accounts" />
    <Card padded={false} title="Ad accounts" actions={<Link href={edit("channels")} className="link text-xs">Change accounts</Link>}>
      {rows.length ? <Table head={["Account", "Status", "Latest data", "Spend, 30 days", `${result}, 30 days`]} align={["left", "left", "left", "right", "right"]}>{rows.map(([name, p]) => { const [tone, text] = state(p); return <tr key={name}>
        <td className="font-medium">{name}</td><td>{p.connected ? <Badge tone={tone}>{text}</Badge> : <Link href={edit("channels")} className="btn btn-sm">Connect {name}</Link>}</td>
        <td>{p.last ?? "–"}</td><td className="text-right tabular-nums">{p.data30 ? cash(p.spend30) : "–"}</td><td className="text-right tabular-nums">{p.data30 ? num(p.results30) : "–"}</td>
      </tr>; })}</Table> : <div className="p-6"><Empty title="Ads are off for this client">Add Meta Ads or Google Ads to their services in <Link href={edit("business")} className="link">Client setup</Link>.</Empty></div>}
    </Card>
    <Card title="Monthly budget" className="mt-6" actions={<Link href={edit("automation")} className="link text-xs">{f.budget ? "Change budget" : "Set budget"}</Link>}>
      <p className="text-sm text-slate-600">{f.budget ? <><strong className="text-slate-900">{cash(f.budget)}</strong> a month{f.projected !== null && f.daysGone >= 3 && <> · heading for {cash(Math.round(f.projected))} this month</>}</> : "Not set. The Hub needs it to warn you about over or under spending."}</p>
    </Card>
  </>;
}
