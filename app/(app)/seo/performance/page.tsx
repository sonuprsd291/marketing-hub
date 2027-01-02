import { Suspense } from "react";
import { SEO_PAGE } from "@/lib/seo-pages";
import { OutArrow } from "@/components/move-arrow";
import Link from "@/components/client-link";
import { DateToolbar } from "@/components/date-toolbar";
import { DataCoverage } from "@/components/data-coverage";
import { ReportTools } from "@/components/channel-tools";
import { BingPanel } from "@/components/bing-panel";
import { TrendChart } from "@/components/charts";
import { PageHeader, Card, Fold, Numbers, Table, Empty, Flash, Delta } from "@/components/ui";
import type { Client } from "@/lib/db";
import { activeClients, findClient, selectedClientId, type SP } from "@/lib/queries";
import { selectedRange, alignComparison } from "@/lib/date-range";
import { prettyRange, type Range } from "@/lib/dates";
import { dailySeries, toChart, type Totals } from "@/lib/metrics";
import { seoForRange } from "@/lib/range-details";
import { searchDates, searchTotals } from "@/lib/search-dates";
import { benchmarkCtr } from "@/lib/ctr-benchmark";
import { canJudge, EXPECTED_RATE } from "@/lib/opportunity-rules";
import { targetTag, pageLevel, type TargetKeyword, type TargetLevel } from "@/lib/target-keywords-math";
import { hiddenShare } from "@/lib/gsc-sync-math";
import { num, pct, safeDiv } from "@/lib/format";
import { fairNote, googleCells, searchTiles } from "@/lib/screen-number-rules";
import { ctrText, enoughData, positionText } from "@/lib/seo-number-rules";

const path = (u: string) => u.replace(/^https?:\/\/[^/]+/, "") || "/";
const workbench = (page: string) => `/seo/page-improve?page=${encodeURIComponent(page)}`;
const many = (n: number, one: string, more: string) => `${num(n)} ${n === 1 ? one : more}`;

export default async function SeoPerformancePage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const client = await findClient(await selectedClientId(sp));
  const { current: cur, previous: prev, compareKey } = selectedRange(sp);

  if (!client) {
    const list = (await activeClients()).filter((c) => c.gscSiteUrl), totals = await searchTotals(list.map((c) => c.id), cur, prev);
    const rows = list.map((c) => ({ c, s: googleCells(totals.get(c.id), cur), clicks: totals.get(c.id)?.clicks ?? -1 })).sort((a, b) => b.clicks - a.clicks);
    return (
      <>
        <PageHeader title={SEO_PAGE.performance} description="Every client's clicks from Google search. Open one to see its searches, its pages and what to improve." />
        <DateToolbar description="Google search" />
        <Flash sp={sp} />
        <Card padded={false}>
          {rows.length ? (
            <div className="num-stack">
              <Table stack head={["Client", "Clicks", "Times shown", "Click rate", "Average position"]} align={["left", "right", "right", "right", "right"]}>
                {rows.map(({ c, s }) => (
                  <tr key={c.id} className="hover:bg-gray-50">
                    <td><Link href={`/seo/performance?client=${c.id}`} className="font-medium hover:text-indigo-600">{c.name}</Link></td>
                    <td data-label="Clicks" className="text-right tabular-nums">{s.clicks.value} <Delta cur={s.clicks.cur} prev={s.clicks.prev} /></td>
                    <td data-label="Times shown" className="text-right tabular-nums">{s.impressions.value} <Delta cur={s.impressions.cur} prev={s.impressions.prev} /></td>
                    <td data-label="Click rate" className="text-right tabular-nums">{s.ctr.value}</td>
                    <td data-label="Position" className="text-right tabular-nums">{s.position.value} <Delta cur={s.position.cur} prev={s.position.prev} invert places /></td>
                  </tr>
                ))}
              </Table>
            </div>
          ) : <div className="p-6"><Empty title="No client has Search Console connected">Add a Search Console property in a client&apos;s setup.</Empty></div>}
        </Card>
        {rows.some((r) => r.s.until) && <p className="mt-3 text-xs text-slate-500">Google sends its figures two to three days later. A change compares only the days it has sent with as many days before.</p>}
      </>
    );
  }

  if (!client.gscSiteUrl) {
    return (
      <>
        <PageHeader title={SEO_PAGE.performance} description={client.name} />
        <Flash sp={sp} />
        <Card><Empty title={`Search Console is not connected for ${client.name}`}>Connect it to see clicks, searches and pages. <Link href={`/clients/${client.id}/edit#channels`} className="link">Connect Search Console</Link></Empty></Card>
      </>
    );
  }

  // Totals and the chart come from the Hub's own database (fast); the lists of searches and pages, and Bing, are
  // fetched live and stream in underneath, so the page shows straight away.
  const dates = await searchDates(client.id, cur, prev);
  const [totals, series, before] = await Promise.all([
    searchTotals([client.id], cur, prev),
    dailySeries(client.id, ["gsc"], dates.current),
    dailySeries(client.id, ["gsc"], dates.previous),
  ]);
  const t = totals.get(client.id), note = fairNote(dates);
  const fields = { clicks: (x: Totals) => x.clicks, impressions: (x: Totals) => x.impressions };
  const chartData = alignComparison(toChart(series, dates.current, fields), toChart(before, dates.previous, fields), ["clicks"]);
  const csv: (string | number)[][] = [["Client", client.name], ["From", dates.current.start], ["To", dates.current.end], [], ["Date", "Clicks", "Times shown", "Click rate (%)", "Average position"],
    ...series.map((r) => [r.date, r.clicks, r.impressions, r.impressions ? Number((safeDiv(r.clicks, r.impressions) * 100).toFixed(2)) : "", r.impressions ? Number(safeDiv(r.positionSum, r.impressions).toFixed(1)) : ""])];

  return (
    <>
      <PageHeader
        title={SEO_PAGE.performance}
        description={`${client.name} · what people searched for, which pages they opened, and what is worth improving.`}
        actions={series.length > 0 ? <ReportTools rows={csv} name={`google-clicks-${dates.current.start}-${dates.current.end}`} /> : undefined}
      />
      <DateToolbar description="Google search" />
      <DataCoverage clientIds={[client.id]} range={cur} sources={["gsc"]} />
      <Flash sp={sp} />
      <Card title={`How Google search is going · ${prettyRange(dates.current)}`}>
        <Numbers className="is-plain" cells={searchTiles(googleCells(t, cur), series.length > 0)} />
        {note && <p className="mt-3 text-xs text-slate-500">{note}</p>}
        {t && !t.compare && <p className="mt-3 text-xs text-slate-500">No comparison: the period before has too few clicks or missing days.</p>}
        {series.length > 1 && (
          <div className="mt-5">
            <TrendChart
              height={220}
              data={chartData}
              series={[
                { key: "clicks", label: "Clicks", color: "#1746ff" },
                ...(before.length ? [{ key: "prev_clicks", label: `Clicks ${compareKey === "year" ? "last year" : "before"}`, color: "#8b93a7", dashed: true }] : []),
                { key: "impressions", label: "Times shown (right)", color: "#c3cad9", axis: "right" as const },
              ]}
            />
          </div>
        )}
      </Card>

      <Suspense fallback={<LoadingCard text="Loading searches and pages from Google…" />}><GscDetail client={client} cur={cur} prev={prev} siteClicks={t?.clicks ?? 0} siteImpressions={t?.impressions ?? 0} /></Suspense>
      <Suspense fallback={null}><BingPanel client={client} cur={cur} prev={prev} /></Suspense>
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

type Search = { id: number; query: string; clicks: number; impressions: number; ctr: number; position: number; prevPosition: number | null; rules?: string[]; approvedPage?: string | null };
function SearchTable({ rows, targets }: { rows: Search[]; targets: TargetKeyword[] }) {
  return (
    <div className="num-stack">
      <Table stack head={["Search", "Clicks", "Times shown", "Click rate", "Position"]} align={["left", "right", "right", "right", "right"]}>
        {rows.map((k) => {
          const tag = targetTag(k.query, targets);
          return (
            <tr key={k.id}>
              <td className="min-w-[9rem] break-words">{k.query}{tag && <TargetTag level={tag.level} variant={tag.variant} keyword={tag.keyword} />}{k.approvedPage && <div className="text-xs text-gray-500">Approved page: <Link href={workbench(k.approvedPage)} className="link">{path(k.approvedPage)}</Link></div>}{k.rules?.map((r) => <div key={r} className="text-xs text-amber-800">{r}</div>)}</td>
              <td data-label="Clicks" className="text-right tabular-nums">{num(k.clicks)}</td>
              <td data-label="Times shown" className="text-right tabular-nums">{num(k.impressions)}</td>
              <td data-label="Click rate" className="text-right tabular-nums">{ctrText(k.ctr, k.impressions, 2)}</td>
              <td data-label="Position" className="text-right tabular-nums">
                {positionText(k.position, k.impressions)}
                {k.prevPosition && enoughData(k.impressions) ? <div className="whitespace-nowrap text-xs"><Delta cur={k.position} prev={k.prevPosition} invert places /></div> : null}
              </td>
            </tr>
          );
        })}
      </Table>
    </div>
  );
}
const PageCell = ({ page, targets }: { page: string; targets: TargetKeyword[] }) => <td className="min-w-[9rem] break-all"><Link href={workbench(page)} className="hover:text-indigo-600">{path(page)}</Link><TargetTag level={pageLevel(page, targets)} /></td>;
/** What a list is for, and where the work on it is done. */
const Intro = ({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) => <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-2 pt-4 text-sm text-slate-600"><p className="min-w-0 flex-1">{children}</p>{action}</div>;

function LoadingCard({ text }: { text: string }) {
  return <div className="mt-6 animate-pulse rounded-2xl border border-gray-200 bg-white p-6 text-sm text-gray-500">{text}</div>;
}

/** What is worth improving and the top lists, fetched live from Google (streams in after the rest of the page). */
async function GscDetail({ client, cur, prev, siteClicks, siteImpressions }: { client: Client; cur: Range; prev: Range; siteClicks: number; siteImpressions: number }) {
  const detail = await seoForRange(client, cur, prev);
  if (detail?.error) return <p role="status" className="mt-6 rounded-lg bg-amber-50 p-4 text-xs text-amber-800">{detail.error}</p>;
  if (!detail?.data) return null;
  const opp = detail.data, { targets, found, rules } = opp;
  // Nothing to look at is not "no problems found".
  if (!opp.keywords.length && !opp.pages.length) return <Card className="mt-6"><Empty title="No searches or pages for these dates">Google lists nothing for {prettyRange(opp.dates.current)}. Try a longer date range.</Empty></Card>;
  const hidden = hiddenShare({ clicks: siteClicks, impressions: siteImpressions }, opp.keywords), best = <T extends { clicks: number }>(rows: T[]) => rows.slice().sort((a, b) => b.clicks - a.clicks).slice(0, 25);
  const [down] = opp.declining, [low] = opp.ctrFixes, [near] = opp.quickWins, [next] = opp.striking, more = (shown: number, all: number) => (all > shown ? ` The ${shown} biggest are listed.` : "");
  // Each check: what it found, or whether there was enough to go by. "Nothing found" and "too little data" are two results.
  const checks = [
    { name: "pages losing clicks", found: found.declining, judged: opp.hasPrevious && canJudge.declining(opp.pages) > 0, needs: "20 clicks in the period before" },
    { name: "pages clicked too little", found: found.ctrFixes, judged: canJudge.ctr(opp.pages) > 0, needs: "200 views at positions 2 to 10" },
    { name: "searches close to the top", found: found.quickWins + found.striking, judged: opp.keywords.some((k) => k.impressions >= 30), needs: "30 views" },
  ];
  const fine = checks.filter((c) => !c.found && c.judged), little = checks.filter((c) => !c.found && !c.judged);
  return (
    <>
      <section className="mt-6" aria-labelledby="improve">
        <h2 id="improve" className="text-[15px] font-semibold text-slate-900">Worth improving</h2>
        {rules.note && <p role="note" className="mt-1 text-xs text-slate-500">{rules.note}</p>}
        <div className="fold-list !mt-3">
          {down && <Fold padded={false} title="Pages losing clicks" hint={`${many(found.declining, "page", "pages")} · most: ${path(down.page)}, ${num(down.prevClicks)} to ${num(down.clicks)}`}>
            <Intro action={<Link href="/seo/content-refresh" className="btn btn-sm">{SEO_PAGE["content-refresh"]} <OutArrow /></Link>}>Down 30% or more, from at least 20 clicks.{more(opp.declining.length, found.declining)}</Intro>
            <div className="num-stack"><Table stack head={["Page", "Clicks before", "Clicks now", "Change"]} align={["left", "right", "right", "right"]}>
              {opp.declining.map((r) => <tr key={r.id}><PageCell page={r.page} targets={targets} /><td data-label="Before" className="text-right tabular-nums">{num(r.prevClicks)}</td><td data-label="Now" className="text-right tabular-nums">{num(r.clicks)}</td><td data-label="Change" className="text-right"><Delta cur={r.clicks} prev={r.prevClicks} /></td></tr>)}
            </Table></div>
          </Fold>}
          {low && <Fold padded={false} title="Seen often, clicked too little" hint={`${many(found.ctrFixes, "page", "pages")} · first: ${path(low.page)}, ${pct(low.ctr)} click rate`}>
            <Intro action={<Link href="/seo/ctr-rewriter" className="btn btn-sm">Write new titles <OutArrow /></Link>}>A better Google title and description can win these clicks.{more(opp.ctrFixes.length, found.ctrFixes)}</Intro>
            <div className="num-stack"><Table stack head={["Page", "Position", "Times shown", "Click rate", "Expected"]} align={["left", "right", "right", "right", "right"]}>
              {opp.ctrFixes.map((r) => <tr key={r.id}><PageCell page={r.page} targets={targets} /><td data-label="Position" className="text-right tabular-nums">{r.position.toFixed(1)}</td><td data-label="Times shown" className="text-right tabular-nums">{num(r.impressions)}</td><td data-label="Click rate" className="text-right tabular-nums text-red-600">{pct(r.ctr)}</td><td data-label="Expected" className="text-right tabular-nums" title={`To be expected at this position: ${EXPECTED_RATE}.`}>{benchmarkCtr(r.position, opp.rates, r.page).toFixed(1)}%</td></tr>)}
            </Table></div>
          </Fold>}
          {near && <Fold padded={false} title="Close to the top 3" hint={`${many(found.quickWins, "search", "searches")} at positions 4 to 7 · first: “${near.query}”`}>
            <Intro action={<Link href="/seo/queue" className="btn btn-sm">{SEO_PAGE.queue} <OutArrow /></Link>}>A small improvement on the page can push these into the top 3.{more(opp.quickWins.length, found.quickWins)}</Intro>
            <SearchTable targets={targets} rows={opp.quickWins} />
          </Fold>}
          {next && <Fold padded={false} title="Next in line" hint={`${many(found.striking, "search", "searches")} at positions 8 to 20 · first: “${next.query}”`}>
            <Intro action={<Link href="/seo/queue" className="btn btn-sm">{SEO_PAGE.queue} <OutArrow /></Link>}>These need a fuller answer on the page and links from your other pages.{more(opp.striking.length, found.striking)}</Intro>
            <SearchTable targets={targets} rows={opp.striking} />
          </Fold>}
        </div>
        {fine.length > 0 && <p className="mt-3 text-xs text-slate-500">Checked, nothing found: {fine.map((c) => c.name).join(", ")}.</p>}
        {little.length > 0 && <p className="mt-3 text-xs text-slate-500">Too little data to judge: {little.map((c) => `${c.name} (needs ${c.needs})`).join(", ")}.</p>}
        {rules.leftOut > 0 && <p className="mt-3 text-xs text-slate-500">{many(rules.leftOut, "search is", "searches are")} left out: excluded in {SEO_PAGE.review}, or ruled out by the client profile.</p>}
      </section>

      <div className="fold-list">
        {opp.keywords.length > 0 && <Fold open padded={false} title="Top searches" hint={`${many(opp.keywords.length, "search", "searches")} listed by Google`}>
          <Intro action={<Link href="/seo/search-data" className="btn btn-sm">All {SEO_PAGE["search-data"].toLowerCase()} <OutArrow /></Link>}>{hidden.clicks >= 5 ? `${hidden.clicks}% of clicks came from searches Google does not list (hidden for privacy or too rare).` : "The 25 with the most clicks."}</Intro>
          <SearchTable targets={targets} rows={best(opp.keywords)} />
        </Fold>}
        {opp.pages.length > 0 && <Fold padded={false} title="Top pages" hint={`${many(opp.pages.length, "page", "pages")} shown in Google · most clicks: ${path(best(opp.pages)[0].page)}`}>
          <div className="num-stack"><Table stack head={["Page", "Clicks", "Times shown", "Click rate", "Position"]} align={["left", "right", "right", "right", "right"]}>
            {best(opp.pages).map((r) => <tr key={r.id}><PageCell page={r.page} targets={targets} />
              <td data-label="Clicks" className="whitespace-nowrap text-right tabular-nums">{num(r.clicks)}<div className="text-xs"><Delta cur={r.clicks} prev={opp.hasPrevious ? r.prevClicks : undefined} /></div></td>
              <td data-label="Times shown" className="text-right tabular-nums">{num(r.impressions)}</td>
              <td data-label="Click rate" className="text-right tabular-nums">{ctrText(r.ctr, r.impressions, 2)}</td>
              <td data-label="Position" className="text-right tabular-nums">{positionText(r.position, r.impressions)}</td></tr>)}
          </Table></div>
        </Fold>}
      </div>
    </>
  );
}
