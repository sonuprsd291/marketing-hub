import { SEO_PAGE } from "@/lib/seo-pages";
import { ChangedGroup } from "@/components/changed-group";
import { changedGroups, type ChangedBy } from "@/lib/page-change-rules";
import { MAIN_KEYWORD, SUGGESTED_KEYWORD } from "@/lib/page-keyword-rules";
import { TARGET_LABEL } from "@/lib/target-keywords-math";
import Link from "@/components/client-link";
import { eq } from "drizzle-orm";
import { ArrowRight } from "lucide-react";
import { db, clients } from "@/lib/db";
import { findClient, selectedClientId, one, type SP } from "@/lib/queries";
import { servicesOf, channelOffered } from "@/lib/client-services";
import { inboxCounts } from "@/lib/inbox";
import { seoQueue } from "@/lib/seo-queue";
import { changedPages, type ChangedPage } from "@/lib/page-changes";
import { prettyDate } from "@/lib/dates";
import { KIND_LABEL, QUEUE_TABS, gainText, hasKind, pagePath, todayList, TODAY_MAX, type QueueItem, type QueueKind } from "@/lib/seo-queue-rules";
import { PageHeader, Card, Empty, Flash } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { sendIssueToApprovals, sendGroupToApprovals } from "@/app/(app)/onpage/actions";
import { markIssue } from "@/app/(app)/seo/technical-actions/actions";
import { approveSeoIdea, updateChannelWork } from "@/app/(app)/channels/actions";

const CHANGED_SHOWN = 10;
const PRIORITY_TONE: Record<QueueItem["priority"], string> = { high: "is-high", medium: "is-medium", low: "is-low" };

/** SEO › To do: one list of every piece of SEO work, one item per page, high priority first. */
export async function SeoQueuePage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const client = await findClient(await selectedClientId(sp));
  const list = client ? [client] : (await db.select().from(clients).where(eq(clients.active, true))).filter((c) => channelOffered(servicesOf(c), "seo"));
  const [{ items, onTheWay, frozen }, inbox, changed] = await Promise.all([seoQueue(list), inboxCounts(list.map((c) => c.id)), changedPages(list.map((c) => c.id))]);
  const kind = (one(sp.kind) ?? "") as QueueKind | "";
  const shown = kind && QUEUE_TABS.includes(kind) ? items.filter((i) => hasKind(i, kind)) : items;
  const all = one(sp.all) === "1";
  // The list opens on today's few jobs; everything else is one click away under "Later" or its own type.
  const todays = todayList(items), today = !kind && !all, later = items.length - todays.length;
  const visible = today ? todays : all ? shown : shown.slice(0, TODAY_MAX);
  const here = `/seo/queue`;
  const back = `${here}?${new URLSearchParams({ ...(client ? { client: client.id } : {}), ...(kind ? { kind } : {}) })}`;
  const href = (k: string) => `${here}?${new URLSearchParams({ ...(client ? { client: client.id } : {}), ...(k ? { kind: k } : {}) })}`;
  const counts = Object.fromEntries(QUEUE_TABS.map((k) => [k, items.filter((i) => hasKind(i, k)).length]));
  const high = items.filter((i) => i.priority === "high").length;
  const waiting = inbox.counts.website;
  const noGsc = list.length > 0 && list.every((c) => !c.gscSiteUrl);

  return <>
    <PageHeader title={SEO_PAGE.queue} description={`${client ? `${client.name} · ` : "All clients · "}The most useful SEO jobs for today, best first. Doing an item drafts the change for you; nothing changes on a website until you approve it.`} />
    <Flash sp={sp} />
    <div className="queue-summary">
      <div><strong>{todays.length}</strong><span>for today</span></div>
      <Link href={`${href("")}${client ? "&" : ""}all=1`}><strong>{later}</strong><span>later{high > todays.length ? `, ${high - todays.filter((i) => i.priority === "high").length} high priority` : ""}</span></Link>
      <Link href="/inbox?tab=website" className={waiting ? "is-waiting" : ""}><strong>{waiting}</strong><span>waiting for your approval</span></Link>
      <Link href="/seo/changes"><strong>{onTheWay}</strong><span>already on the way</span></Link>
    </div>
    {waiting > 0 && <div className="queue-banner">You have {waiting} drafted change{waiting === 1 ? "" : "s"} waiting. Approving them first gets results sooner. <Link href="/inbox?tab=website" className="font-semibold underline">Review now</Link></div>}
    {noGsc && <div className="queue-banner is-setup">Search Console isn&apos;t connected, so only site problems and articles can be listed. {client && <Link href={`/clients/${client.id}/edit#channels`} className="font-semibold underline">Connect it in Client setup</Link>}</div>}
    {frozen.length > 0 && (client
      ? <details className="mb-4 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm"><summary className="cursor-pointer">{frozen.length} page{frozen.length === 1 ? "" : "s"} left out: changed in the last four weeks, so leave {frozen.length === 1 ? "it" : "them"} alone until the result can be read</summary>
        <ul className="mt-2 space-y-1">{frozen.map((f) => <li key={f.url} className="flex flex-wrap justify-between gap-2"><span className="break-all">{pagePath(f.url)}</span><span className="text-xs text-slate-500">until {new Date(`${f.freezeUntil}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}</span></li>)}</ul>
        <p className="mt-2 text-xs text-slate-500">Broken pages, missing titles and other faults on these pages are still listed. <Link href={`/seo/review?client=${client.id}`} className="link">End a freeze early in the Keyword Review</Link></p></details>
      : <p className="mb-4 text-sm text-slate-500">{frozen.length} page{frozen.length === 1 ? " is" : "s are"} left out: changed in the last four weeks. Choose a client to see which.</p>)}
    {changed.length > 0 && (client ? <ChangedPages rows={changed} clientId={client.id} back={back} by={one(sp.by) === "type" ? "type" : "date"} open={one(sp.changed) ?? ""} />
      : <p className="mb-4 text-sm text-slate-500">{changed.length} page{changed.length === 1 ? "" : "s"} changed on the clients&apos; websites. Choose a client to mark finished work as done.</p>)}
    <nav className="queue-filters" aria-label="Filter the to-do list">
      <Link href={href("")} aria-current={today ? "page" : undefined}>Today <span>{todays.length}</span></Link>
      <Link href={`${href("")}${client ? "&" : ""}all=1`} aria-current={!kind && all ? "page" : undefined}>Everything <span>{items.length}</span></Link>
      {QUEUE_TABS.filter((k) => counts[k]).map((k) => <Link key={k} href={href(k)} aria-current={kind === k ? "page" : undefined}>{KIND_LABEL[k]} <span>{counts[k]}</span></Link>)}
    </nav>
    {!visible.length ? <Card><Empty title={items.length ? "Nothing of this type" : "Nothing to do right now"}>{items.length ? <Link href={href("")} className="link">Show everything</Link> : <>New work appears after each scan and each Monday&apos;s autopilot. <Link href="/seo/changes" className="link">See your results</Link> or <Link href="/seo/opportunities" className="link">find new ideas with AI</Link>.</>}</Empty></Card> :
      <ol className="queue-list">
        {visible.map((i, n) => <li key={`${i.clientId}:${i.key}`} className={`queue-item ${PRIORITY_TONE[i.priority]}`}>
          <span className="queue-rank" aria-hidden="true">{n + 1}</span>
          <div className="queue-main">
            <p className="queue-meta">{[...new Set((i.jobs ?? [i]).map((j) => j.kind))].map((k) => <span key={k} className="queue-kind">{KIND_LABEL[k]}</span>)}{i.target && ![i.mainKeyword, i.suggestedKeyword].some((k) => k?.toLowerCase() === i.target!.keyword.toLowerCase()) && <span className={`queue-kind ${i.target.level === "main" ? "text-amber-700" : "text-blue-700"}`} title={i.target.level === "main" ? "Marked as priority in Rankings. The page also shows for this search." : "Tracked in Rankings. The page also shows for this search."}>{TARGET_LABEL[i.target.level]}: {i.target.keyword}</span>}{!client && <span className="queue-client">{i.clientName}</span>}<span className="queue-gain">{gainText(i)}</span></p>
            <h3>{i.title}</h3>
            {i.mainKeyword !== undefined && <p className="queue-keyword">{i.mainKeyword ? <>{MAIN_KEYWORD}: <strong>{i.mainKeyword}</strong></> : i.suggestedKeyword ? <>{SUGGESTED_KEYWORD}: <strong>{i.suggestedKeyword}</strong>. <Link href={`/seo/review?client=${i.clientId}`}>Approve the page in the Keyword Review</Link></> : <>No main keyword chosen yet. <Link href={`/seo/review?client=${i.clientId}`}>Choose one in the Keyword Review</Link></>}</p>}
            {i.jobs ? <>
              <ul className="queue-jobs">{i.jobs.map((j) => <li key={j.key}><div><strong>{j.title}</strong><span>{j.why}</span></div><div className="queue-actions"><JobButtons item={j} back={back} here={here} /></div></li>)}</ul>
            </> : <p className="queue-why">{i.why}</p>}
            {i.rules?.map((r) => <p key={r} className="queue-why"><strong>{r.slice(0, r.indexOf(":") + 1)}</strong>{r.slice(r.indexOf(":") + 1)}</p>)}
            <p className="queue-links">
              {i.page && <Link href={`/seo/page-improve?${new URLSearchParams({ client: i.clientId, page: i.page })}`}>Everything about {pagePath(i.page)}</Link>}
              {!i.jobs && <Link href={i.tool.href}>Open in {i.tool.label}</Link>}
            </p>
          </div>
          {!i.jobs && <div className="queue-actions"><JobButtons item={i} back={back} here={here} /></div>}
        </li>)}
      </ol>}
    {today ? later > 0 && <p className="mt-4 text-center text-sm text-slate-600">{later} more can wait. As you finish these, the next ones move up. <Link href={`${href("")}${client ? "&" : ""}all=1`} className="link">See the later list</Link></p>
      : !all && shown.length > TODAY_MAX && <p className="mt-4 text-center"><Link href={`${href(kind)}&all=1`} className="btn">Show all {shown.length}</Link></p>}
    <p className="queue-foot">The list combines the site scan, Search Console and SEO ideas. A problem found on many pages is one item for all of them; everything else is listed once per page. Clicks and positions are from the last 28 days of Search Console data. <Link href="/seo/opportunities" className="link">Find more ideas with AI</Link> · <Link href="/seo/technical" className="link">Scan the site again</Link></p>
  </>;
}

/** Live pages that no longer match their saved copy. Our own finished work is marked here, so it is measured and not asked for again. */
function ChangedPages({ rows, clientId, back, by, open }: { rows: ChangedPage[]; clientId: string; back: string; by: ChangedBy; open: string }) {
  const groups = changedGroups(rows, by), link = (q: Record<string, string>) => `${back}&${new URLSearchParams(q)}#changed`;
  return <div id="changed"><Card title={rows.length === 1 ? "This page changed, mark as done?" : `${rows.length} pages changed, mark as done?`} className="mb-4">
    <p className="mb-3 text-sm text-slate-600">The daily check saw a difference that was not made through the Hub. If it is your finished work, mark it as done: the Hub logs it, leaves the page alone for four weeks and then compares the result.</p>
    {rows.length > 1 && <nav className="queue-filters" aria-label="Group the changed pages"><Link href={link({ by: "date" })} aria-current={by === "date" ? "page" : undefined}>By date</Link><Link href={link({ by: "type" })} aria-current={by === "type" ? "page" : undefined}>By page type</Link></nav>}
    {groups.map((g) => {
      const name = g.type ?? `Seen ${prettyDate(g.key)}`, full = open === g.key || g.rows.length <= CHANGED_SHOWN;
      return <ChangedGroup key={`${by}:${g.key}`} total={g.rows.length} name={name} open={open === g.key || rows.length <= CHANGED_SHOWN}><input type="hidden" name="clientId" value={clientId} /><input type="hidden" name="back" value={back} />
        <ul className="queue-changed">{g.rows.map((p, n) => <li key={p.id}>
          <label><input type="checkbox" name="ids" value={p.id} defaultChecked /> <strong>{pagePath(p.url)}</strong> <span>{p.what} changed{by === "type" ? `, seen ${prettyDate(p.on)}` : ""}</span></label>
          {(full || n < CHANGED_SHOWN) && <details><summary>Before and after</summary><dl>{p.lines.map((l) => <div key={l.part}><dt>{l.part[0].toUpperCase()}{l.part.slice(1)}</dt><dd><del>{l.before}</del><ins>{l.after}</ins></dd></div>)}</dl></details>}
        </li>)}</ul>
        {!full && <p className="mt-2 text-sm"><Link href={link({ by, changed: g.key })} className="link">Show before and after for all {g.rows.length}</Link></p>}
      </ChangedGroup>;
    })}
  </Card></div>;
}

/** What can be done with one job: do it, put it off, or ignore it. */
function JobButtons({ item: i, back, here }: { item: QueueItem; back: string; here: string }) {
  return <>
    <QueueAction item={i} back={back} />
    {i.ideaId && <form action={updateChannelWork}><input type="hidden" name="id" value={i.ideaId} /><input type="hidden" name="clientId" value={i.clientId} /><input type="hidden" name="channel" value="seo" /><input type="hidden" name="status" value="dismissed" /><input type="hidden" name="returnTo" value={back} /><SubmitButton className="btn btn-sm">Not now</SubmitButton></form>}
    {i.issueId && <form action={markIssue}><input type="hidden" name="id" value={i.issueId} /><input type="hidden" name="status" value="ignored" /><input type="hidden" name="back" value={here} /><SubmitButton className="btn btn-sm" confirm="Ignore this problem? It won't be listed again unless you reopen it in Site problems.">Ignore</SubmitButton></form>}
  </>;
}

/** The one button that does the item: draft the fix, start the idea, or open the right place. */
function QueueAction({ item: i, back }: { item: QueueItem; back: string }) {
  const a = i.action;
  if (a.type === "fix-issue") return <form action={sendIssueToApprovals}><input type="hidden" name="id" value={a.issueId} /><input type="hidden" name="back" value={back} /><SubmitButton className="btn-primary btn-sm" pendingText="Writing the fix…">{i.actionLabel}</SubmitButton></form>;
  if (a.type === "fix-group") return <form action={sendGroupToApprovals}><input type="hidden" name="clientId" value={i.clientId} /><input type="hidden" name="source" value={a.source} /><input type="hidden" name="kind" value={a.kind} /><input type="hidden" name="back" value={back} /><SubmitButton className="btn-primary btn-sm" pendingText="Writing fixes…">{i.actionLabel}</SubmitButton></form>;
  if (a.type === "work-idea") return <form action={approveSeoIdea}><input type="hidden" name="id" value={a.ideaId} /><input type="hidden" name="clientId" value={i.clientId} /><input type="hidden" name="channel" value="seo" /><input type="hidden" name="returnTo" value={back} /><SubmitButton className="btn-primary btn-sm" pendingText="Opening…">{i.actionLabel} <ArrowRight size={13} aria-hidden="true" /></SubmitButton></form>;
  return <Link href={a.href} className="btn-primary btn-sm inline-flex items-center gap-1">{i.actionLabel} <ArrowRight size={13} aria-hidden="true" /></Link>;
}
