import { SEO_PAGE } from "@/lib/seo-pages";
import Link from "@/components/client-link";
import { eq } from "drizzle-orm";
import { ArrowRight } from "lucide-react";
import { db, clients } from "@/lib/db";
import { findClient, selectedClientId, one, type SP } from "@/lib/queries";
import { servicesOf, channelOffered } from "@/lib/client-services";
import { inboxCounts } from "@/lib/inbox";
import { seoQueue } from "@/lib/seo-queue";
import { KIND_LABEL, QUEUE_TABS, gainText, pagePath, type QueueItem, type QueueKind } from "@/lib/seo-queue-rules";
import { PageHeader, Card, Empty, Flash } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { sendIssueToApprovals, sendGroupToApprovals } from "@/app/(app)/onpage/actions";
import { markIssue } from "@/app/(app)/seo/technical-actions/actions";
import { approveSeoIdea, updateChannelWork } from "@/app/(app)/channels/actions";

const PAGE_SIZE = 25;
const PRIORITY_TONE: Record<QueueItem["priority"], string> = { high: "is-high", medium: "is-medium", low: "is-low" };

/** SEO › To do: one list of every piece of SEO work, duplicates merged, biggest impact first. */
export async function SeoQueuePage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const client = await findClient(await selectedClientId(sp));
  const list = client ? [client] : (await db.select().from(clients).where(eq(clients.active, true))).filter((c) => channelOffered(servicesOf(c), "seo"));
  const [{ items, onTheWay, frozen }, inbox] = await Promise.all([seoQueue(list), inboxCounts(list.map((c) => c.id))]);
  const kind = (one(sp.kind) ?? "") as QueueKind | "";
  const shown = kind && QUEUE_TABS.includes(kind) ? items.filter((i) => i.kind === kind) : items;
  const all = one(sp.all) === "1";
  const visible = all ? shown : shown.slice(0, PAGE_SIZE);
  const here = `/seo/queue`;
  const back = `${here}?${new URLSearchParams({ ...(client ? { client: client.id } : {}), ...(kind ? { kind } : {}) })}`;
  const href = (k: string) => `${here}?${new URLSearchParams({ ...(client ? { client: client.id } : {}), ...(k ? { kind: k } : {}) })}`;
  const counts = Object.fromEntries(QUEUE_TABS.map((k) => [k, items.filter((i) => i.kind === k).length]));
  const high = items.filter((i) => i.priority === "high").length;
  const waiting = inbox.counts.website;
  const noGsc = list.length > 0 && list.every((c) => !c.gscSiteUrl);

  return <>
    <PageHeader title={SEO_PAGE.queue} description={`${client ? `${client.name} · ` : "All clients · "}Everything worth doing for SEO, biggest impact first. Doing an item drafts the change for you; nothing changes on a website until you approve it.`} />
    <Flash sp={sp} />
    <div className="queue-summary">
      <div><strong>{items.length}</strong><span>to do</span></div>
      <div className={high ? "is-high" : ""}><strong>{high}</strong><span>high priority</span></div>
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
    <nav className="queue-filters" aria-label="Filter the to-do list">
      <Link href={href("")} aria-current={!kind ? "page" : undefined}>All <span>{items.length}</span></Link>
      {QUEUE_TABS.filter((k) => counts[k]).map((k) => <Link key={k} href={href(k)} aria-current={kind === k ? "page" : undefined}>{KIND_LABEL[k]} <span>{counts[k]}</span></Link>)}
    </nav>
    {!visible.length ? <Card><Empty title={items.length ? "Nothing of this type" : "Nothing to do right now"}>{items.length ? <Link href={href("")} className="link">Show everything</Link> : <>New work appears after each scan and each Monday&apos;s autopilot. <Link href="/seo/changes" className="link">See your results</Link> or <Link href="/seo/opportunities" className="link">find new ideas with AI</Link>.</>}</Empty></Card> :
      <ol className="queue-list">
        {visible.map((i, n) => <li key={`${i.clientId}:${i.key}`} className={`queue-item ${PRIORITY_TONE[i.priority]}`}>
          <span className="queue-rank" aria-hidden="true">{n + 1}</span>
          <div className="queue-main">
            <p className="queue-meta"><span className="queue-kind">{KIND_LABEL[i.kind]}</span>{i.target && <span className={`queue-kind ${i.target.level === "main" ? "text-amber-700" : "text-blue-700"}`} title={i.target.level === "main" ? "Main keyword: comes first" : "Tracked target keyword"}>{i.target.level === "main" ? "★ Main" : "Target"}: {i.target.keyword}</span>}{!client && <span className="queue-client">{i.clientName}</span>}<span className="queue-gain">{gainText(i)}</span></p>
            <h3>{i.title}</h3>
            <p className="queue-why">{i.why}</p>
            <p className="queue-links">
              {i.page && <Link href={`/seo/page-improve?${new URLSearchParams({ client: i.clientId, page: i.page })}`}>Everything about {pagePath(i.page)}</Link>}
              <Link href={i.tool.href}>Open in {i.tool.label}</Link>
            </p>
          </div>
          <div className="queue-actions">
            <QueueAction item={i} back={back} />
            {i.ideaId && <form action={updateChannelWork}><input type="hidden" name="id" value={i.ideaId} /><input type="hidden" name="clientId" value={i.clientId} /><input type="hidden" name="channel" value="seo" /><input type="hidden" name="status" value="dismissed" /><input type="hidden" name="returnTo" value={back} /><SubmitButton className="btn btn-sm">Not now</SubmitButton></form>}
            {i.issueId && <form action={markIssue}><input type="hidden" name="id" value={i.issueId} /><input type="hidden" name="status" value="ignored" /><input type="hidden" name="back" value={here} /><SubmitButton className="btn btn-sm" confirm="Ignore this problem? It won't be listed again unless you reopen it in Site problems.">Ignore</SubmitButton></form>}
          </div>
        </li>)}
      </ol>}
    {!all && shown.length > PAGE_SIZE && <p className="mt-4 text-center"><Link href={`${href(kind)}&all=1`} className="btn">Show all {shown.length}</Link></p>}
    <p className="queue-foot">The list combines the site scan, Search Console and SEO ideas; the same page is never listed twice for the same job. Order uses the last 28 days of Search Console data. <Link href="/seo/opportunities" className="link">Find more ideas with AI</Link> · <Link href="/seo/technical" className="link">Scan the site again</Link></p>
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
