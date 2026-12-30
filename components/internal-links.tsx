import { SEO_PAGE } from "@/lib/seo-pages";
import Link from "@/components/client-link";
import { ChooseClient } from "@/components/choose-client";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { loadLinkScan, isOldScan, isSent } from "@/lib/internal-links";
import { prettyDate } from "@/lib/dates";
import { PageHeader, Card, Empty, Flash, Badge } from "./ui";
import { SubmitButton } from "./client-widgets";
import { Steps, withCurrent } from "./steps";
import { platformOf } from "@/lib/website-type";
import { scanLinks, sendLinksToApprovals, dismissLinkIdeas } from "@/app/(app)/seo/link-actions/actions";

const path = (u: string) => { try { const x = new URL(u); return x.pathname === "/" ? "Home page" : decodeURIComponent(x.pathname); } catch { return u; } };
function Highlight({ text, at, phrase }: { text: string; at: number; phrase: string }) {
  return <>{text.slice(0, at)}<mark className="rounded bg-amber-100 px-0.5 text-amber-900">{phrase}</mark>{text.slice(at + phrase.length)}</>;
}

/** SEO > Internal links: add links between the client's own pages where the words are already on the page. */
export async function InternalLinks({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const c = await findClient(await selectedClientId(sp));
  if (!c) return <><PageHeader title={SEO_PAGE["internal-links"]} description="Link your pages to each other where the words are already there." /><ChooseClient path="/seo/internal-links" why="Internal links are found on one website at a time." /></>;
  const scan = await loadLinkScan(c.id);
  const old = Boolean(scan && isOldScan(scan));
  const open = scan ? scan.items.filter((i) => !isSent(scan, i)) : [];
  const groups = [...open.reduce((m, i) => m.set(i.source, [...(m.get(i.source) ?? []), i]), new Map<string, typeof open>())];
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
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-slate-500">Last scan {prettyDate(scan.at)} · {scan.checked} page{scan.checked === 1 ? "" : "s"} checked · {open.length} ideas on {groups.length} page{groups.length === 1 ? "" : "s"}{scan.forwarded ? ` · ${scan.forwarded} forwarded address${scan.forwarded === 1 ? "" : "es"} left out` : ""}</p>
            <div className="flex gap-2"><SubmitButton formAction={dismissLinkIdeas} className="btn btn-sm">Dismiss ticked</SubmitButton><SubmitButton formAction={sendLinksToApprovals} className="btn-primary btn-sm" pendingText="Preparing changes…">Send ticked to Approvals</SubmitButton></div></div>
          <div className="space-y-4">{groups.map(([source, items]) => <Card key={source} title={<>On <a href={source} target="_blank" rel="noreferrer" className="link">{path(source)}</a></>}>
            <ul className="space-y-3">{items.map((i) => <li key={i.id}><label className="flex items-start gap-3 text-sm">
              <input type="checkbox" name="link" value={i.id} className="mt-1" />
              <span className="flex-1"><span className="font-medium text-slate-900">Link “{i.anchor}” → <a href={i.target} target="_blank" rel="noreferrer" className="link">{path(i.target)}</a></span> {i.sells && <Badge tone="green">Sales page</Badge>}
                <span className="mt-0.5 block text-xs text-slate-500">{i.why}</span>
                <span className="mt-1 block text-[13px] leading-relaxed text-slate-600">“<Highlight text={i.snippet} at={i.at} phrase={i.anchor} />”</span></span>
            </label></li>)}</ul>
          </Card>)}</div>
        </form>}
    <p className="mt-4 text-xs text-slate-500">{platformOf(c.websiteType) === "wordpress" ? "After approval the DBS SEO Connector (1.3 or later) adds the link inside the existing paragraph and checks it on the live page." : platformOf(c.websiteType) ? "After approval you get a manual task listing the exact words to link." : "After approval the link is added through the website connection, or you get a manual task listing the exact words to link."} Up to 3 new links per page.</p>
  </>;
}
