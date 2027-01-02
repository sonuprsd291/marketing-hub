import { SEO_PAGE } from "@/lib/seo-pages";
import { OutArrow } from "@/components/move-arrow";
import { DateToolbar } from "@/components/date-toolbar";
import { DataCoverage } from "@/components/data-coverage";
import { selectedRange, alignComparison } from "@/lib/date-range";
import Link from "@/components/client-link";
import { isNotNull } from "drizzle-orm";
import { db, clients } from "@/lib/db";
import { activeClients, findClient, selectedClientId, type SP } from "@/lib/queries";
import { prettyRange } from "@/lib/dates";
import { totalsFor, totalsByClient, dailySeries, toChart, emptyTotals } from "@/lib/metrics";
import { seoForRange } from "@/lib/range-details";
import { benchmarkCtr } from "@/lib/ctr-benchmark";
import { targetTag, pageLevel, type TargetKeyword, type TargetLevel } from "@/lib/target-keywords-math";
import { hiddenShare } from "@/lib/gsc-sync-math";
import { num, pct } from "@/lib/format";
import { searchCells } from "@/lib/screen-number-rules";
import { ctrText, enoughData, positionText } from "@/lib/seo-number-rules";
import { PageHeader, Card, Stat, Table, Empty, Flash, Delta } from "@/components/ui";
import { TrendChart } from "@/components/charts";
import { BingPanel } from "@/components/bing-panel";
import { Suspense } from "react";
import type { Client } from "@/lib/db";
import type { Range } from "@/lib/dates";
import type { Totals } from "@/lib/metrics";

const path = (u: string) => u.replace(/^https?:\/\/[^/]+/, "") || "/";

export default async function SeoPerformancePage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const client = await findClient(await selectedClientId(sp));
  const { current:cur, previous:prev, compareKey } = selectedRange(sp);
  const coverageIds=client?[client.id]:(await activeClients()).map(c=>c.id);

  const header = (
    <>
    <PageHeader
      title={SEO_PAGE.performance}
      description={`Google Search Console${client ? "" : " for all clients"} · ${prettyRange(cur)} (latest days may be incomplete)`}
    />
    <DateToolbar description="Search Console performance · final data, about 3 days behind"/>
    <DataCoverage clientIds={coverageIds} range={cur} sources={["gsc"]}/>
    </>
  );

  if (!client) {
    const list = await db.select().from(clients).where(isNotNull(clients.gscSiteUrl));
    const [c7, p7] = await Promise.all([totalsByClient("gsc", cur), totalsByClient("gsc", prev)]);
    return (
      <>
        {header}
        <Flash sp={sp} />
        <Card padded={false} title="All clients">
          {list.length ? (
            <Table head={["Client", "Clicks", "Impressions", "CTR", "Avg position"]} align={["left", "right", "right", "right", "right"]}>
              {list.map((c) => {
                const s = searchCells(c7.get(c.id) ?? emptyTotals(), p7.get(c.id) ?? emptyTotals());
                return (
                  <tr key={c.id} className="hover:bg-gray-50">
                    <td><Link href={`/seo/performance?client=${c.id}`} className="font-medium hover:text-indigo-600">{c.name}</Link></td>
                    <td className="text-right tabular-nums">{s.clicks.value} <Delta cur={s.clicks.cur} prev={s.clicks.prev} /></td>
                    <td className="text-right tabular-nums">{s.impressions.value} <Delta cur={s.impressions.cur} prev={s.impressions.prev} /></td>
                    <td className="text-right tabular-nums">{s.ctr.value}</td>
                    <td className="text-right tabular-nums">{s.position.value} <Delta cur={s.position.cur} prev={s.position.prev} invert places /></td>
                  </tr>
                );
              })}
            </Table>
          ) : (
            <div className="p-6"><Empty title="No clients have Search Console connected">Add a GSC property on a client.</Empty></div>
          )}
        </Card>
      </>
    );
  }

  const chart = cur;
  // Totals and the chart come from the app's own database (fast); the Search Console detail tables and Bing are
  // fetched live and stream in underneath, so the page shows straight away.
  const [t, p, series, prevSeries] = await Promise.all([
    totalsFor(client.id, "gsc", cur),
    totalsFor(client.id, "gsc", prev),
    dailySeries(client.id, ["gsc"], chart),
    dailySeries(client.id, ["gsc"], prev),
  ]);
  const s = searchCells(t, p);
  const fields = { clicks: (x: Totals) => x.clicks, impressions: (x: Totals) => x.impressions };
  const chartData = alignComparison(toChart(series, chart, fields), toChart(prevSeries, prev, fields), ["clicks", "impressions"]);
  const compareName = compareKey === "year" ? "last year" : prettyRange(prev);

  return (
    <>
      {header}
      <Flash sp={sp} />
      {!client.gscSiteUrl ? (
        <Card><Empty title={`${client.name} has no Search Console property`}><Link href={`/clients/${client.id}/edit`} className="link">Add one</Link></Empty></Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Clicks" {...s.clicks} hasData={s.has.now} />
            <Stat label="Impressions" {...s.impressions} hasData={s.has.now} />
            <Stat label="CTR" {...s.ctr} hasData={s.has.now} />
            <Stat label="Avg position" {...s.position} hasData={s.has.now} invert places />
          </div>

          <Card
            title={`Clicks & impressions · ${prettyRange(cur)} vs ${prettyRange(prev)}`}
            className="mt-6"
            actions={
              <Link href={`/seo/opportunities?client=${client.id}`} className="btn-primary btn-sm">Explore AI opportunities <OutArrow /></Link>
            }
          >
            <TrendChart
              data={chartData}
              series={[
                { key: "clicks", label: "Clicks", color: "#0ea5e9" },
                { key: "prev_clicks", label: `Clicks · ${compareName}`, color: "#0369a1", dashed: true },
                { key: "impressions", label: "Impressions", color: "#cbd5e1", axis: "right" },
                { key: "prev_impressions", label: `Impressions · ${compareName}`, color: "#94a3b8", axis: "right", dashed: true },
              ]}
            />
          </Card>

          <Suspense fallback={<LoadingCard text="Loading search terms and pages from Search Console…" />}><GscDetail client={client} cur={cur} prev={prev} siteClicks={t.clicks} siteImpressions={t.impressions} /></Suspense>
          <Suspense fallback={<LoadingCard text="Loading Bing…" />}><BingPanel client={client} cur={cur} prev={prev} /></Suspense>
          <p className="mt-4 text-xs text-gray-400">Next step: <Link href={`/seo/technical?client=${client.id}`} className="link">fix site problems</Link> or <Link href={`/seo/opportunities?client=${client.id}`} className="link">review Search ideas</Link>.</p>
        </>
      )}
    </>
  );
}

/** Small "★ Priority" / "Tracked" tag for the client's tracked keywords (and pages that rank for them). A longer search containing the keyword gets a lighter "variant" tag. */
function TargetTag({ level, variant, keyword }: { level: TargetLevel; variant?: boolean; keyword?: string }) {
  if (!level) return null;
  const main = level === "main";
  const text = variant ? (main ? "★ Priority variant" : "Tracked variant") : main ? "★ Priority" : "Tracked";
  const tone = variant ? (main ? "border border-amber-200 text-amber-700" : "border border-blue-200 text-blue-700") : main ? "bg-amber-50 text-amber-700" : "bg-blue-50 text-blue-700";
  return <span className={`ml-1.5 inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-medium ${tone}`} title={variant && keyword ? `Contains the ${main ? "priority" : "tracked"} keyword “${keyword}”` : undefined}>{text}</span>;
}

function KwTable({ rows, hint, targets }: { rows: { id: number; query: string; clicks: number; impressions: number; ctr: number; position: number; prevPosition: number | null; rules?: string[]; approvedPage?: string | null }[]; hint?: string; targets: TargetKeyword[] }) {
  if (!rows.length) return <p className="p-5 text-sm text-gray-500">Nothing here yet.</p>;
  return (
    <>
      {hint && <p className="px-4 pt-3 text-xs text-gray-500">{hint}</p>}
      <Table head={["Query", "Clicks", "Impr.", "CTR", "Pos."]} align={["left", "right", "right", "right", "right"]}>
        {rows.map((k) => (
          <tr key={k.id}>
            <td className="min-w-[9rem] break-words" title={k.query}>{k.query}{(() => { const t = targetTag(k.query, targets); return t ? <TargetTag level={t.level} variant={t.variant} keyword={t.keyword} /> : null; })()}{k.approvedPage && <div className="text-xs text-gray-500">Approved page: {path(k.approvedPage)}</div>}{k.rules?.map((r) => <div key={r} className="text-xs text-amber-800">{r}</div>)}</td>
            <td className="text-right tabular-nums">{num(k.clicks)}</td>
            <td className="text-right tabular-nums">{num(k.impressions)}</td>
            <td className="text-right tabular-nums">{ctrText(k.ctr, k.impressions, 2)}</td>
            <td className="text-right tabular-nums">
              {positionText(k.position, k.impressions)}
              {k.prevPosition && enoughData(k.impressions) ? <div className="whitespace-nowrap text-xs"><Delta cur={k.position} prev={k.prevPosition} invert places /></div> : null}
            </td>
          </tr>
        ))}
      </Table>
    </>
  );
}

function LoadingCard({ text }: { text: string }) {
  return <div className="mt-6 animate-pulse rounded-2xl border border-gray-200 bg-white p-6 text-sm text-gray-500">{text}</div>;
}

/** Search Console detail tables, fetched live from Google (streams in after the rest of the page). */
async function GscDetail({ client, cur, prev, siteClicks, siteImpressions }: { client: Client; cur: Range; prev: Range; siteClicks: number; siteImpressions: number }) {
  const detail = await seoForRange(client, cur, prev);
  if (detail?.error) return <p role="status" className="mt-6 rounded-lg bg-amber-50 p-4 text-xs text-amber-800">{detail.error}</p>;
  if (!detail?.data) return null;
  const opp = detail.data;
  // Nothing to look at is not "no problems found".
  if (!opp.keywords.length && !opp.pages.length) return <Card className="mt-6"><Empty title="No searches or pages for these dates">Google has nothing for {prettyRange(cur)}. Its data is about 3 days behind.</Empty></Card>;
  const hidden = hiddenShare({ clicks: siteClicks, impressions: siteImpressions }, opp.keywords);
  return (
    <div className="mt-6 grid gap-6 xl:grid-cols-2">
            {(opp.rules.note || opp.rules.leftOut > 0) && <p role="note" className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900 xl:col-span-2">{opp.rules.note ?? `${opp.rules.leftOut} near-win ${opp.rules.leftOut === 1 ? "search is" : "searches are"} left out below: excluded in Keyword Review, or ruled out by the client profile.`}</p>}
            <Card title="Quick wins — positions 4–7" padded={false}>
              <KwTable targets={opp.targets} rows={opp.quickWins} hint="Small on-page improvements can push these into the top 3." />
            </Card>
            <Card title="Striking distance — positions 8–20" padded={false}>
              <KwTable targets={opp.targets} rows={opp.striking} hint="Page 2 terms: expand content, add internal links." />
            </Card>
            <Card title="Low-CTR pages (rewrite title & meta)" padded={false} actions={<Link href={`/seo/ctr-rewriter?client=${client.id}`} className="btn btn-sm">Rewrite snippets</Link>}>
              {opp.ctrFixes.length ? (
                <Table head={["Page", "Pos.", "Impr.", "CTR", "Usual CTR"]} align={["left", "right", "right", "right", "right"]}>
                  {opp.ctrFixes.map((r) => (
                    <tr key={r.id}>
                      <td className="min-w-[9rem] break-all" title={r.page}><a href={r.page} target="_blank" className="hover:text-indigo-600">{path(r.page)}</a><TargetTag level={pageLevel(r.page, opp.targets)} /></td>
                      <td className="text-right tabular-nums">{r.position.toFixed(1)}</td>
                      <td className="text-right tabular-nums">{num(r.impressions)}</td>
                      <td className="text-right tabular-nums text-red-600">{pct(r.ctr)}</td>
                      <td className="text-right tabular-nums text-gray-500" title="This site's own non-brand click rate at this position">{benchmarkCtr(r.position, opp.ctrCurve).toFixed(1)}%</td>
                    </tr>
                  ))}
                </Table>
              ) : <p className="p-5 text-sm text-gray-500">No obvious CTR problems. 👍</p>}
            </Card>
            <Card title="Pages losing traffic (refresh these)" padded={false} actions={<Link href={`/seo/content-refresh?client=${client.id}`} className="btn btn-sm">Pages to refresh</Link>}>
              {opp.declining.length ? (
                <Table head={["Page", "Clicks now", "Before", "Change"]} align={["left", "right", "right", "right"]}>
                  {opp.declining.map((r) => (
                    <tr key={r.id}>
                      <td className="min-w-[9rem] break-all" title={r.page}><a href={r.page} target="_blank" className="hover:text-indigo-600">{path(r.page)}</a><TargetTag level={pageLevel(r.page, opp.targets)} /></td>
                      <td className="text-right tabular-nums">{num(r.clicks)}</td>
                      <td className="text-right tabular-nums text-gray-500">{num(r.prevClicks)}</td>
                      <td className="text-right"><Delta cur={r.clicks} prev={r.prevClicks} /></td>
                    </tr>
                  ))}
                </Table>
              ) : <p className="p-5 text-sm text-gray-500">{opp.hasPrevious ? "No pages are declining significantly." : `Google has nothing for ${prettyRange(prev)}, so there is nothing to compare.`}</p>}
            </Card>
            <Card title="Top queries · selected dates" padded={false}>
              {hidden.clicks >= 5 && <p className="px-5 pt-4 text-xs text-gray-500">{hidden.clicks}% of clicks came from searches Google does not list (hidden for privacy or too rare). Query lists and keyword tools only see the rest.</p>}
              <KwTable targets={opp.targets} rows={opp.keywords.slice().sort((a, b) => b.clicks - a.clicks).slice(0, 25)} />
            </Card>
            <Card title="Top pages · selected dates" padded={false}>
              <Table head={["Page", "Clicks", "Impr.", "CTR", "Pos."]} align={["left", "right", "right", "right", "right"]}>
                {opp.pages.slice().sort((a, b) => b.clicks - a.clicks).slice(0, 25).map((r) => (
                  <tr key={r.id}>
                    <td className="min-w-[9rem] break-all" title={r.page}>{path(r.page)}<TargetTag level={pageLevel(r.page, opp.targets)} /></td>
                    <td className="whitespace-nowrap text-right tabular-nums">{num(r.clicks)}<div className="text-xs"><Delta cur={r.clicks} prev={opp.hasPrevious ? r.prevClicks : undefined} /></div></td>
                    <td className="text-right tabular-nums">{num(r.impressions)}</td>
                    <td className="text-right tabular-nums">{ctrText(r.ctr, r.impressions, 2)}</td>
                    <td className="text-right tabular-nums">{positionText(r.position, r.impressions)}</td>
                  </tr>
                ))}
              </Table>
            </Card>
          </div>
  );
}
