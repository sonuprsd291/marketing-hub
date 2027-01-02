import { SEO_PAGE } from "@/lib/seo-pages";
import { Trend } from "./move-arrow";
import Link from "@/components/client-link";
import { ChooseClient } from "@/components/choose-client";
import { PageHeader, Card, Table, Empty, Badge } from "@/components/ui";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { competitorInsights } from "@/lib/seo-insights";
import { getKeywordDataConfig } from "@/lib/keyword-data-config";
import { dataforseoReady, volumeLabel } from "@/lib/keyword-data-math";
import { num, pct } from "@/lib/format";

const short = (u: string | null) => { if (!u) return ""; try { const x = new URL(u); return x.pathname === "/" ? x.hostname : decodeURIComponent(x.pathname); } catch { return u; } };
const shareDelta = (cur: number, prev: number | null) => {
  if (prev === null) return null;
  const d = Math.round((cur - prev) * 10) / 10;
  if (Math.abs(d) < 0.1) return <span className="text-xs text-slate-400">±0</span>;
  return <Trend dir={d > 0 ? "up" : "down"} good={d > 0}>{Math.abs(d)} pts</Trend>;
};

/** SEO > Check > Competitors: who else is on Google for the tracked keywords, share of voice and keyword gap. */
export async function SeoCompetitors({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const c = await findClient(await selectedClientId(sp));
  const title = SEO_PAGE.competitors;
  if (!c) return <><PageHeader title={title} description="Who else ranks on Google for your keywords, and your share of the clicks." /><ChooseClient path="/seo/competitors" why="Competitors are read from one client's tracked keywords." /></>;
  const [d, cfg] = await Promise.all([competitorInsights(c), getKeywordDataConfig()]);
  const header = <PageHeader title={title} description={`${c.name} · Real Google results for your tracked keywords (DataForSEO, ${cfg.locationCode === 2356 ? "India" : `location ${cfg.locationCode}`}). Share of voice = your part of the clicks all top-20 results get, by search volume.`}
    actions={d.keywords ? <a href={`/api/seo/export?${new URLSearchParams({ client: c.id, type: "competitors" })}`} className="btn btn-sm" download>Export CSV</a> : undefined} />;

  if (!d.keywords) return <>{header}
    <Card><Empty title="No live Google results yet">
      {!dataforseoReady(cfg) ? <>This page needs live Google results from DataForSEO, which is paid and switched off. Free instead: note what Google shows for each keyword in <Link href={`/seo/sheet?client=${c.id}`} className="link">Keyword research</Link>. DataForSEO is switched on in <Link href="/settings?tab=connections#settings-keyword-data" className="link">Settings → Connections</Link>.</>
        : !c.serpTracking ? <>Turn on <strong>Live Google positions</strong> in <Link href={`/seo/rankings?client=${c.id}`} className="link">Rankings</Link>. Competitors come from the same checks, at no extra cost.</>
        : <>Live checks are on. Competitors appear after the next check is collected (within a day). Make sure keywords are tracked in <Link href={`/seo/rankings?client=${c.id}`} className="link">Rankings</Link>.</>}
    </Empty></Card>
  </>;

  const top = d.competitors.slice(0, 12), maxShare = Math.max(1, ...top.map((x) => x.share));
  const mine = d.client;
  /** The client's own page on Google for a keyword. */
  const own = (keyword: string) => d.snapshot.find((k) => k.keyword === keyword)?.results.find((r) => r.domain === d.host || r.domain.endsWith(`.${d.host}`))?.url ?? null;
  return <>{header}
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <div className="stat-card"><div className="stat-label">Your share of voice</div><div className="stat-value">{pct(mine?.share ?? 0, 1)}</div><div className="mt-1">{shareDelta(mine?.share ?? 0, d.prevClientShare)} <span className="text-xs text-slate-400">vs a week ago</span></div></div>
      <div className="stat-card"><div className="stat-label">Your rank among sites</div><div className="stat-value">{mine ? `#${d.competitors.findIndex((x) => x.isClient) + 1 || "25+"}` : "—"}</div><div className="mt-1 text-xs text-slate-400">by share of voice</div></div>
      <div className="stat-card"><div className="stat-label">Keywords in top 10</div><div className="stat-value">{num(mine?.top10 ?? 0)} / {num(d.keywords)}</div><div className="mt-1 text-xs text-slate-400">{num(mine?.top3 ?? 0)} in the top 3</div></div>
      <div className="stat-card"><div className="stat-label">Keyword gaps</div><div className="stat-value">{num(d.gap.length)}</div><div className="mt-1 text-xs text-slate-400">a competitor is ahead on page one</div></div>
    </div>

    <Card title="Share of voice" className="mt-6" padded={false}>
      <Table head={["Website", "Share of voice", "", "Keywords", "Top 3", "Top 10", "Avg pos.", "Est. clicks / mo"]} align={["left", "right", "left", "right", "right", "right", "right", "right"]}>
        {top.map((x) => <tr key={x.domain} className={x.isClient ? "bg-blue-50/60" : undefined}>
          <td className="font-medium">{x.domain}{x.isClient && <span className="ml-2"><Badge tone="blue">You</Badge></span>}</td>
          <td className="whitespace-nowrap text-right tabular-nums">{pct(x.share, 1)} {shareDelta(x.share, x.prevShare)}</td>
          <td className="w-40"><span className="block h-2 rounded bg-slate-100"><span className={`block h-2 rounded ${x.isClient ? "bg-blue-600" : "bg-slate-400"}`} style={{ width: `${(x.share / maxShare) * 100}%` }} /></span></td>
          <td className="text-right tabular-nums">{x.keywords}</td><td className="text-right tabular-nums">{x.top3}</td><td className="text-right tabular-nums">{x.top10}</td>
          <td className="text-right tabular-nums">{x.avgPosition.toFixed(1)}</td><td className="text-right tabular-nums">{num(x.clicks)}</td>
        </tr>)}
        {mine && !top.some((x) => x.isClient) && <tr className="bg-blue-50/60"><td className="font-medium">{mine.domain} <Badge tone="blue">You</Badge></td><td className="text-right tabular-nums">{pct(mine.share, 1)}</td><td /><td className="text-right">{mine.keywords}</td><td className="text-right">{mine.top3}</td><td className="text-right">{mine.top10}</td><td className="text-right">{mine.avgPosition.toFixed(1)}</td><td className="text-right">{num(mine.clicks)}</td></tr>}
      </Table>
      <p className="px-5 py-3 text-xs text-slate-500">Across {num(d.keywords)} tracked keyword{d.keywords === 1 ? "" : "s"} with a live check in the last 14 days. Marketplaces and directories (IndiaMART, Justdial, Amazon) count too: they take the same clicks.</p>
    </Card>

    <Card title="Keyword gap: competitors ahead of you" className="mt-6" padded={false}>
      {!d.gap.length ? <div className="p-5"><Empty title="No gaps">You lead every tracked keyword where a competitor is on page one.</Empty></div> :
        <Table head={["Keyword", "Searches / mo", "Your position", "Leader", "Their position", "Sites ahead of you", ""]} align={["left", "right", "right", "left", "right", "right", "left"]}>
          {d.gap.slice(0, 30).map((g) => <tr key={g.keyword}>
            <td className="font-medium">{g.keyword}</td>
            <td className="text-right tabular-nums">{volumeLabel(g.searches)}</td>
            <td className="text-right tabular-nums">{g.clientPosition ?? <span className="text-xs text-slate-500">not in top 20</span>}</td>
            <td className="max-w-[240px] truncate" title={g.leaderUrl ?? g.leader}>{g.leaderUrl ? <a href={g.leaderUrl} target="_blank" rel="noreferrer" className="link">{g.leader}</a> : g.leader}<span className="block truncate text-xs text-slate-400">{short(g.leaderUrl)}</span></td>
            <td className="text-right tabular-nums">{g.leaderPosition}</td>
            <td className="text-right tabular-nums">{g.competitorsAhead}</td>
            <td>{own(g.keyword) ? <Link href={`/seo/page-improve?${new URLSearchParams({ client: c.id, page: own(g.keyword)!, keyword: g.keyword })}`} className="link text-xs">Improve page</Link> : g.clientPosition ? null : <Link href={`/seo/content?client=${c.id}`} className="link text-xs">Plan an article</Link>}</td>
          </tr>)}
        </Table>}
    </Card>

    <Card title="Results page by keyword" className="mt-6" padded={false}>
      <Table head={["Keyword", "Searches / mo", "You", "Top 3 results"]} align={["left", "right", "right", "left"]}>
        {d.snapshot.slice().sort((a, b) => (b.searches ?? 0) - (a.searches ?? 0)).slice(0, 50).map((k) => {
          const me = k.results.find((r) => r.domain === d.host || r.domain.endsWith(`.${d.host}`));
          return <tr key={k.keyword}>
            <td className="font-medium">{k.keyword}</td>
            <td className="text-right tabular-nums">{volumeLabel(k.searches)}</td>
            <td className="text-right tabular-nums">{me?.position ?? "—"}</td>
            <td className="text-xs text-slate-600">{k.results.slice(0, 3).map((r) => `${r.position}. ${r.domain}`).join(" · ")}</td>
          </tr>;
        })}
      </Table>
    </Card>
  </>;
}
