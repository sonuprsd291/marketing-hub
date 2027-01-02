import { SEO_PAGE } from "@/lib/seo-pages";
import Link from "./client-link";
import { ChooseClient } from "@/components/choose-client";
import { findClient, selectedClientId, one, type SP } from "@/lib/queries";
import { pageList } from "@/lib/page-workbench";
import { selectedRange, rangeQuery } from "@/lib/date-range";
import { prettyRange } from "@/lib/dates";
import { fairNote } from "@/lib/screen-number-rules";
import { positionText } from "@/lib/seo-number-rules";
import { DateToolbar } from "./date-toolbar";
import { pagePath, rowProblem, type CheckTone } from "@/lib/page-workbench-rules";
import { PageHeader, Card, Empty, Badge, Table, Flash } from "./ui";

const TONE: Record<CheckTone, "red" | "amber" | "gray" | "green"> = { bad: "red", warn: "amber", info: "gray", ok: "green" };
const num = (n: number) => n.toLocaleString("en-IN");

/** Search › Pages › All pages: every known page of the site, most clicks first. Each opens its page workbench. */
export async function PagesList({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const c = await findClient(await selectedClientId(sp));
  const head = <PageHeader title={SEO_PAGE.pages} description="Every page the Hub knows on this website, most clicks first. Open one to see its searches, rank, snippet, index status and links, and to draft fixes for it." />;
  if (!c) return <>{head}<ChooseClient path="/seo/pages" why="Pages are listed for one website at a time." /></>;
  const q = (one(sp.q) ?? "").slice(0, 200);
  const { current, previous } = selectedRange(sp), range = Object.fromEntries(rangeQuery(sp));
  const { rows, total, clicks, range: shown, source, dates } = await pageList(c.id, current, previous, { q, limit: 300 });
  const known = source !== "none", why = c.gscSiteUrl ? "No Search Console data stored for these dates" : "Search Console not connected";
  const open = (url: string) => `/seo/page-improve?${new URLSearchParams({ client: c.id, page: url })}`;
  return <>
    <PageHeader title={SEO_PAGE.pages} description={`${c.name} · Every page the Hub knows, most clicks first. Open one to work on it; fixes are saved as drafts for approval.`} />
    <Flash sp={sp} />
    <DateToolbar description="Clicks and impressions from Google's own page totals" />
    {!c.gscSiteUrl && <div role="note" className="setup-notice"><span><strong>Search Console isn&apos;t connected</strong>, so clicks and positions are unknown, not zero.</span><Link href={`/clients/${c.id}/edit#channels`}>Connect it</Link></div>}
    {source === "partial" && <p className="mb-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-800">Google&apos;s page totals are still loading for these dates. Until then the figures are added up from the searches Google lists, so they are too low.</p>}
    {source === "snapshot" && <p className="mb-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-800">No stored data for the dates above yet. These figures are the last sync&apos;s 28 days: {prettyRange(shown)}.</p>}
    <form className="mb-4 flex flex-wrap items-center gap-2" action="/seo/pages">
      <input type="hidden" name="client" value={c.id} />{Object.entries(range).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <input name="q" defaultValue={q} placeholder="Find a page, e.g. /blog" className="input min-w-[16rem] flex-1 text-sm" aria-label="Find a page" />
      <button className="btn">Find</button>
      <span className="text-xs text-slate-500">{q ? `${total} matching` : `${total} pages`}{total > rows.length ? ` · showing ${rows.length}` : ""}{known ? ` · ${num(clicks)} clicks on all pages, ${prettyRange(shown)}` : ""}</span>
    </form>
    {known && dates?.until && <p className="mb-3 text-xs text-slate-500">{fairNote(dates)}</p>}
    <Card padded={false} className="pages-list">
      {rows.length ? <Table stack head={["Page", "Clicks", "Impressions", "Position", "Status", "Waiting", ""]} align={["left", "right", "right", "right", "left", "right", "right"]}>
        {rows.map((r) => { const p = rowProblem(r), change = r.clicks - r.prevClicks; return <tr key={r.url}>
          <td className="max-w-[360px]"><Link href={open(r.url)} className="link block truncate font-medium" title={r.url}>{pagePath(r.url)}</Link><span className="pl-meta">{known ? <>{num(r.clicks)} clicks · {num(r.impressions)} impressions{r.position ? ` · position ${positionText(r.position, r.impressions)}` : ""}</> : why}</span></td>
          <td className="text-right tabular-nums" title={known ? undefined : why}>{known ? num(r.clicks) : "—"}{r.prevClicks > 0 && change !== 0 && <span className={`ml-1 text-xs ${change > 0 ? "trend-good" : "trend-bad"}`}>{change > 0 ? "+" : ""}{num(change)}</span>}</td>
          <td className="text-right tabular-nums">{known ? num(r.impressions) : "—"}</td>
          <td className="text-right tabular-nums">{positionText(r.position, r.impressions)}</td>
          <td>{p ? <Badge tone={TONE[p.tone]}>{p.text}</Badge> : r.google === "indexed" ? <Badge tone="green">Indexed</Badge> : <span className="text-xs text-slate-500">{r.google === "error" ? "Check failed" : "Not checked yet"}</span>}</td>
          <td className="text-right">{r.waiting ? <Badge tone="amber">{r.waiting} draft{r.waiting === 1 ? "" : "s"}</Badge> : ""}</td>
          <td className="text-right"><Link href={open(r.url)} className="btn btn-sm">Open</Link></td>
        </tr>; })}
      </Table> : <div className="p-6"><Empty title={q ? "No page matches" : "No pages yet"}>{q ? "Try part of the address." : <>Pages appear once Search Console data syncs or the site is checked in <Link href={`/seo/indexing?client=${c.id}`} className="link">Indexing</Link>.</>}</Empty></div>}
    </Card>
  </>;
}
