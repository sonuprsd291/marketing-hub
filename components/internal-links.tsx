import { SEO_PAGE } from "@/lib/seo-pages";
import Link from "@/components/client-link";
import { ChooseClient } from "@/components/choose-client";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { loadLinkScan, isOldScan, isSent, linkPages } from "@/lib/internal-links";
import { byTarget } from "@/lib/internal-links-math";
import { AddLink } from "./add-link";
import { TickGroup } from "./tick-group";
import { prettyDate } from "@/lib/dates";
import { PageHeader, Card, Empty, Flash, Badge, Fold } from "./ui";
import { SubmitButton } from "./client-widgets";
import { Steps, withCurrent } from "./steps";
import { platformOf } from "@/lib/website-type";
import { scanLinks, sendLinksToApprovals, dismissLinkIdeas } from "@/app/(app)/seo/link-actions/actions";

const path = (u: string) => { try { const x = new URL(u); return x.pathname === "/" ? "Home page" : decodeURIComponent(x.pathname); } catch { return u; } };
function Highlight({ text, at, phrase }: { text: string; at: number; phrase: string }) {
  return <>{text.slice(0, at)}<mark className="rounded bg-amber-100 px-0.5 text-amber-900">{phrase}</mark>{text.slice(at + phrase.length)}</>;
}

/** Every place that can link to one page, with one tick for all of them. */
function Group({ g, open }: { g: ReturnType<typeof byTarget>[number]; open?: boolean }) {
  const n = g.items.length, words = [...new Set(g.items.map((i) => i.anchor.toLowerCase()))];
  return <TickGroup className="link-group" label={<><strong>Link to {path(g.target)}</strong> {g.sells && <Badge tone="green">Sales page</Badge>}<span className="block text-xs text-slate-500">{n === 1 ? "1 place" : `${n} places`} · “{words[0]}”{words.length > 1 ? ` and ${words.length - 1} more` : ""} · {g.items[0].why}</span></>}>
    <details open={open}><summary>{n === 1 ? "Show the sentence" : `Choose from ${n} places`}</summary><ul>{g.items.map((i) => <li key={i.id}><label className="flex items-start gap-3 text-sm">
      <input type="checkbox" name="link" value={i.id} className="mt-1" />
      <span className="flex-1 leading-relaxed text-slate-700"><Highlight text={i.snippet} at={i.at} phrase={i.anchor} /><span className="block text-xs text-slate-500">On <a href={i.source} target="_blank" rel="noreferrer" className="link">{path(i.source)}</a></span></span>
    </label></li>)}</ul></details>
  </TickGroup>;
}

/** SEO > Internal links: add links between the client's own pages where the words are already on the page. */
export async function InternalLinks({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const c = await findClient(await selectedClientId(sp));
  if (!c) return <><PageHeader title={SEO_PAGE["internal-links"]} description="Link your pages to each other where the words are already there." /><ChooseClient path="/seo/internal-links" why="Internal links are found on one website at a time." /></>;
  const scan = await loadLinkScan(c.id);
  const old = Boolean(scan && isOldScan(scan));
  const open = scan ? scan.items.filter((i) => !isSent(scan, i)) : [];
  const groups = [[...open.filter((i) => i.article)], [...open.filter((i) => !i.article)]].map(byTarget), [articles, others] = groups, sources = new Set(open.map((i) => i.source)).size;
  const pages = await linkPages(c);
  const id = <input type="hidden" name="clientId" value={c.id} />;
  const steps = withCurrent([
    { title: "Scan", text: "Reads your pages and Search Console", count: scan && !old ? undefined : 0 },
    { title: "Pick links", text: "Words already on the page", count: open.length },
    { title: "Approve", text: "Before → after in Approvals", href: `/inbox?tab=website&client=${c.id}` },
    { title: "Live & checked", text: "Link confirmed on the page", href: `/seo/changes?client=${c.id}` },
  ], [Boolean(scan) && !old, Boolean(scan) && !old && open.length === 0, false, false]);
  return <>
    <PageHeader title={SEO_PAGE["internal-links"]} description={`${c.name} · Finds words on your live pages that belong to another page, and links them. Nothing else on the page changes.`}
      actions={<form action={scanLinks}>{id}<SubmitButton className="btn-primary" pendingText="Reading pages… about a minute">{scan ? "Scan again" : "Find link opportunities"}</SubmitButton></form>} />
    <Flash sp={sp} />
    {!c.gscSiteUrl && <div role="note" className="setup-notice"><span><strong>Search Console isn&apos;t connected</strong> for {c.name}. It tells us which pages need links and which words to use.</span><Link href={`/clients/${c.id}/edit#channels`}>Connect it</Link></div>}
    <Steps steps={steps} />
    {!scan ? <Card><Empty title="No scan yet">Press <strong>Find link opportunities</strong>. It reads up to 60 of your pages and changes nothing.</Empty></Card>
      : old ? <Card><Empty title="Scan again">The link rules are stricter now, so ideas from the scan on {prettyDate(scan.at)} were cleared. Press <strong>Scan again</strong> for a new list.</Empty></Card>
      : !open.length ? <Card><Empty title="No open link ideas">Last scan {prettyDate(scan.at)} checked {scan.checked} pages. Everything found was sent or dismissed. Scan again after publishing new content.</Empty></Card>
      : <form>{id}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-slate-500">{open.length} idea{open.length === 1 ? "" : "s"} on {sources} page{sources === 1 ? "" : "s"} · scan of {prettyDate(scan.at)}, {scan.checked} pages checked{scan.forwarded ? `, ${scan.forwarded} forwarded left out` : ""}</p>
            <div className="flex gap-2"><SubmitButton formAction={dismissLinkIdeas} className="btn btn-sm">Dismiss ticked</SubmitButton><SubmitButton formAction={sendLinksToApprovals} className="btn-primary btn-sm" pendingText="Preparing changes…">Send ticked to Approvals</SubmitButton></div></div>
          {articles.length > 0 && <Card title="From your articles" padded={false} className="mb-4">{articles.map((g, n) => <Group key={g.target} g={g} open={n === 0} />)}</Card>}
          {others.length > 0 && <Fold title="From other pages" hint={`${others.reduce((n, g) => n + g.items.length, 0)} ideas · product and location pages`} open={!articles.length} padded={false}>{others.map((g) => <Group key={g.target} g={g} />)}</Fold>}
        </form>}
    <div className="mt-4"><AddLink clientId={c.id} pages={pages} /></div>
    <p className="mt-4 text-xs text-slate-500">{platformOf(c.websiteType) === "wordpress" ? "After approval the DBS SEO Connector (1.3 or later) adds the link inside the existing paragraph and checks it on the live page." : platformOf(c.websiteType) ? "After approval you get a manual task listing the exact words to link." : "After approval the link is added through the website connection, or you get a manual task listing the exact words to link."} Up to 3 ideas per page.</p>
  </>;
}
