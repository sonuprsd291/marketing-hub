import { SEO_PAGE } from "@/lib/seo-pages";
import Link from "@/components/client-link";
import { ChooseClient } from "@/components/choose-client";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { canScan, isOldScan, linkChanges, linkPages, loadLinkScan } from "@/lib/internal-links";
import { byTarget, type LinkIdea } from "@/lib/internal-links-math";
import { PLACE, canComeBack, pagesWith, placeOf, wordsText } from "@/lib/link-view-rules";
import { AddLink } from "./add-link";
import { TickGroup } from "./tick-group";
import { indiaDay, prettyDate } from "@/lib/dates";
import { num, plural } from "@/lib/format";
import { PageHeader, Card, Flash, Fold, NextStepCard } from "./ui";
import { OpenFold } from "./open-fold";
import { Can } from "./permissions";
import { SubmitButton } from "./client-widgets";
import { platformOf } from "@/lib/website-type";
import { bringBackLinkIdeas, dismissLinkIdeas, scanLinks, sendLinksToApprovals } from "@/app/(app)/seo/link-actions/actions";

const path = (u: string) => { try { const x = new URL(u); return x.pathname === "/" ? "the home page" : decodeURIComponent(x.pathname); } catch { return u; } };
/** The day alone, in India. */
const day = (at: string) => prettyDate(indiaDay(new Date(at)));
const Words = ({ i }: { i: LinkIdea }) => <>{i.snippet.slice(0, i.at)}<mark className="rounded bg-amber-100 px-0.5 text-amber-900">{i.anchor}</mark>{i.snippet.slice(i.at + i.anchor.length)}</>;
type Group = ReturnType<typeof byTarget>[number];

/** Every place that can link to one page, with one tick for all of them. */
function Places({ g, id }: { g: Group; id: string }) {
  const n = g.items.length;
  return <TickGroup className="link-group" label={<><strong>Link to {path(g.target)}</strong><span className="block text-xs text-slate-500">{wordsText(g.items)} on {num(n)} {plural(n, "page")} · {g.items[0].why}</span></>}>
    <details id={id}><summary>{n === 1 ? "Show the sentence" : `Choose from ${num(n)} sentences`}</summary><ul>{g.items.map((i) => <li key={i.id}><label className="flex items-start gap-3 text-sm">
      <input type="checkbox" name="link" value={i.id} className="mt-1" />
      <span className="min-w-0 flex-1 break-words leading-relaxed text-slate-700"><Words i={i} /><span className="block text-xs text-slate-500">On <a href={i.source} target="_blank" rel="noreferrer" className="link">{path(i.source)}</a></span></span>
    </label></li>)}</ul></details>
  </TickGroup>;
}

/** SEO > Pages > Internal links: words on a page that belong to another page of the client become a link to it, after approval. */
export async function InternalLinks({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams, c = await findClient(await selectedClientId(sp)), title = SEO_PAGE["internal-links"];
  if (!c) return <><PageHeader title={title} description="Link your pages to each other where the words are already there." /><ChooseClient path="/seo/internal-links" why="Internal links are found on one website at a time." /></>;
  const [scan, changes, pages, can] = await Promise.all([loadLinkScan(c.id), linkChanges(c.id), linkPages(c), canScan(c)]), read = scan && !isOldScan(scan) ? scan : null;
  const ideas = (read?.items ?? []).map((i) => ({ i, place: placeOf(i, read!, changes) })), open = ideas.filter((x) => x.place === "open").map((x) => x.i), closed = ideas.filter((x) => canComeBack(x.place));
  const groups = byTarget(open), first = groups[0], waits = pagesWith(changes, "draft"), live = pagesWith(changes, "live", "verified"), failed = pagesWith(changes, "failed", "manual");
  const id = <input type="hidden" name="clientId" value={c.id} />, approvals = `/inbox?tab=website&client=${c.id}`, platform = platformOf(c.websiteType);
  const scanForm = (className: string, label: string) => <form action={scanLinks}>{id}<SubmitButton className={className} pendingText="Reading pages… about a minute" blockedReason={can ? undefined : "Connect Search Console or approve pages in Keyword Review first."}>{label}</SubmitButton></form>;
  const sent = [waits && <Link key="w" href={approvals} className="link">{num(waits)} {plural(waits, "page")} {waits === 1 ? "waits" : "wait"} for approval</Link>, failed && <Link key="f" href={approvals} className="link">{num(failed)} {failed === 1 ? "needs" : "need"} a hand</Link>, live && <Link key="l" href={`/seo/changes?client=${c.id}&status=live`} className="link">{num(live)} live</Link>].filter((x) => x !== 0);

  return <>
    <PageHeader title={title} description={`${c.name} · words on your pages that belong to another page, turned into a link.`} actions={read && scanForm("btn", "Scan again")} />
    <Flash sp={sp} /><OpenFold />
    {!c.gscSiteUrl && <div role="note" className="setup-notice"><span><strong>Search Console isn&apos;t connected.</strong> {can ? "Links are only found for keywords that have a page in Keyword Review." : "It tells the Hub which page each phrase belongs to. Approved pages in Keyword Review do the same."}</span><Link href={`/clients/${c.id}/edit#channels`}>Connect it</Link>{!can && <Link href={`/seo/review?client=${c.id}`}>Open {SEO_PAGE.review}</Link>}</div>}

    {!read ? <NextStepCard title="Find links between your pages" action={scanForm("btn-primary", "Find links")}>{scan ? `The link rules are stricter now, so the ideas of ${day(scan.at)} were cleared. ` : ""}The Hub reads up to 60 pages and looks for words that belong to another page. It changes nothing.</NextStepCard>
      : first ? <NextStepCard title={`Link ${num(first.items.length)} ${plural(first.items.length, "page")} to ${path(first.target)}`} action={<form action={sendLinksToApprovals}>{id}{first.items.map((i) => <input key={i.id} type="hidden" name="link" value={i.id} />)}<SubmitButton className="btn-primary" pendingText="Preparing…">Send to Approvals</SubmitButton></form>}>
          {wordsText(first.items)} already {first.items.length === 1 ? "stands in its text" : "stands in their text"}. {first.items[0].why}. <a href="#to-0" className="underline">{first.items.length === 1 ? "See the sentence" : "See the sentences"}</a></NextStepCard>
      : waits ? <NextStepCard title={`New links on ${num(waits)} ${plural(waits, "page")} wait for approval`} action={<Link href={approvals} className="btn-primary">Open Approvals</Link>}>Nothing else to add. Scan again after new pages or articles go live.</NextStepCard>
      : <NextStepCard label="Nothing to do now" title="No links to add">{num(read.checked)} {plural(read.checked, "page")} read on {day(read.at)}. Scan again after new pages or articles go live.</NextStepCard>}

    {groups.length > 0 && <form className="mt-6">{id}
      <Card padded={false} title={`${num(open.length)} ${plural(open.length, "link")} to add`} actions={<Can permission="edit_content"><div className="flex flex-wrap gap-2"><SubmitButton formAction={dismissLinkIdeas} className="btn btn-sm">Dismiss ticked</SubmitButton><SubmitButton formAction={sendLinksToApprovals} className="btn-primary btn-sm" pendingText="Preparing…">Send ticked to Approvals</SubmitButton></div></Can>}>
        {groups.map((g, n) => <Places key={g.target} g={g} id={`to-${n}`} />)}
        <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">{num(read!.checked)} {plural(read!.checked, "page")} read on {day(read!.at)}. {platform === "wordpress" ? "After approval the Hub adds the link on the page and checks it. Nothing else on the page changes." : platform ? "After approval you get a task with the words to link." : "After approval the Hub adds the link, or you get a task with the words to link."}</p>
      </Card>
    </form>}

    {sent.length > 0 && <p className="mt-4 text-sm text-slate-600">New links so far: {sent.flatMap((x, n) => (n ? [" · ", x] : [x]))}</p>}
    <div className="mt-4 grid gap-2.5">
      {closed.length > 0 && <Fold id="closed" title="Dismissed or rejected" hint={`${num(closed.length)} ${plural(closed.length, "link")} you can bring back`}><ul className="divide-y divide-slate-100">{closed.map(({ i, place }) => <li key={i.id} className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm first:pt-0 last:pb-0">
        <span className="min-w-[15rem] flex-1 break-words leading-relaxed text-slate-700"><Words i={i} /><span className="block text-xs text-slate-500">On {path(i.source)}, to {path(i.target)} · {PLACE[place]}</span></span>
        <form action={bringBackLinkIdeas}>{id}<input type="hidden" name="link" value={i.id} /><SubmitButton className="btn btn-sm">Bring back</SubmitButton></form>
      </li>)}</ul></Fold>}
      <AddLink clientId={c.id} pages={pages} />
    </div>
  </>;
}
