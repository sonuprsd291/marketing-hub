import { SEO_PAGE } from "@/lib/seo-pages";
import Link from "./client-link";
import { ChooseClient } from "@/components/choose-client";
import { findClient, selectedClientId, one, type SP } from "@/lib/queries";
import { pageList } from "@/lib/page-workbench";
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
  const { rows, total } = await pageList(c.id, { q, limit: 300 });
  const open = (url: string) => `/seo/page-improve?${new URLSearchParams({ client: c.id, page: url })}`;
  return <>
    <PageHeader title={SEO_PAGE.pages} description={`${c.name} · Every page the Hub knows, most clicks first (Search Console, last 28 days). Open one to work on it; fixes are saved as drafts for approval.`} />
    <Flash sp={sp} />
    <form className="mb-4 flex flex-wrap items-center gap-2" action="/seo/pages">
      <input type="hidden" name="client" value={c.id} />
      <input name="q" defaultValue={q} placeholder="Find a page, e.g. /blog or carton" className="input min-w-[16rem] flex-1 text-sm" aria-label="Find a page" />
      <button className="btn">Find</button>
      <span className="text-xs text-slate-500">{q ? `${total} matching` : `${total} pages`}{total > rows.length ? ` · showing ${rows.length}` : ""}</span>
    </form>
    <Card padded={false} className="pages-list">
      {rows.length ? <Table stack head={["Page", "Clicks · 28d", "Impressions", "Position", "Status", "Waiting", ""]} align={["left", "right", "right", "right", "left", "right", "right"]}>
        {rows.map((r) => { const p = rowProblem(r), change = r.clicks - r.prevClicks; return <tr key={r.url}>
          <td className="max-w-[360px]"><Link href={open(r.url)} className="link block truncate font-medium" title={r.url}>{pagePath(r.url)}</Link><span className="pl-meta">{num(r.clicks)} clicks · {num(r.impressions)} impressions{r.position ? ` · position ${r.position.toFixed(1)}` : ""}</span></td>
          <td className="text-right tabular-nums">{num(r.clicks)}{r.prevClicks > 0 && change !== 0 && <span className={`ml-1 text-xs ${change > 0 ? "trend-good" : "trend-bad"}`}>{change > 0 ? "+" : ""}{num(change)}</span>}</td>
          <td className="text-right tabular-nums">{num(r.impressions)}</td>
          <td className="text-right tabular-nums">{r.position ? r.position.toFixed(1) : "–"}</td>
          <td>{p ? <Badge tone={TONE[p.tone]}>{p.text}</Badge> : r.google === "indexed" ? <Badge tone="green">Indexed</Badge> : <span className="text-xs text-slate-500">{r.google === "error" ? "Check failed" : "Not checked yet"}</span>}</td>
          <td className="text-right">{r.waiting ? <Badge tone="amber">{r.waiting} draft{r.waiting === 1 ? "" : "s"}</Badge> : ""}</td>
          <td className="text-right"><Link href={open(r.url)} className="btn btn-sm">Open</Link></td>
        </tr>; })}
      </Table> : <div className="p-6"><Empty title={q ? "No page matches" : "No pages yet"}>{q ? "Try part of the address." : <>Pages appear once Search Console data syncs or the site is checked in <Link href={`/seo/indexing?client=${c.id}`} className="link">Indexing</Link>.</>}</Empty></div>}
    </Card>
  </>;
}
