import Link from "./client-link";
import { ChooseClient } from "@/components/choose-client";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { selectedRange } from "@/lib/date-range";
import { dailySeries, sentFor, toChart, SOURCE_LABEL, type Source } from "@/lib/metrics";
import { prettyRange } from "@/lib/dates";
import { money, num } from "@/lib/format";
import { adCells, searchCells } from "@/lib/screen-number-rules";
import { PageHeader, Card, Empty, Flash, Stat, Table } from "./ui";
import { TrendChart } from "./charts";
import { DateToolbar } from "./date-toolbar";
import { DataCoverage } from "./data-coverage";
import { AdStepCheck } from "./ad-workflow";
import { ReportTools } from "./channel-tools";

/** Ads report: what one client's ads cost and brought, day by day, to export or print. Google search figures are on Clicks from Google. */
export async function AdsReport({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams, client = await findClient(await selectedClientId(sp));
  if (!client) return <><PageHeader title="Ads report" description="Review and export one client's channel report." /><ChooseClient path="/ads/reports" why="This report covers one client at a time." /></>;
  const { current, previous } = selectedRange(sp, 30);
  const sources = [client.metaAdAccountId && "meta", client.googleAdsCustomerId && "google_ads"].filter(Boolean) as Source[];
  const [{ cur: totals, prev: old, each }, rows] = await Promise.all([sentFor(client, sources, current, previous), dailySeries(client.id, sources, current)]);
  const ecommerce = client.businessType === "ecommerce", hasData = searchCells(totals, old).has.now, a = adCells(totals, old, ecommerce, client.currency, each);
  const exportRows: (string | number)[][] = [["Client", client.name], ["Channel", "Ads"], ["Period start", current.start], ["Period end", current.end], [],
    ["Date", "Source", "Spend", "Clicks", "Impressions", "Leads / conversions", "Purchases", "Purchase revenue"],
    ...rows.map((r) => [r.date, SOURCE_LABEL[r.source as Source] ?? r.source, r.spend, r.clicks, r.impressions, r.leads, r.purchases, r.purchaseRevenue])];
  return <>
    <PageHeader title="Ads report" description={`${client.name} · ${prettyRange(current)} · imported daily data`} actions={<ReportTools rows={exportRows} name={`paid-report-${current.start}-${current.end}`} />} />
    <Flash sp={sp} /><AdStepCheck client={client} step="report" />
    <DateToolbar defaultDays={30} /><DataCoverage clientIds={[client.id]} range={current} sources={sources} />
    {!rows.length ? <Card>{sources.length ? <Empty title="No imported data for this report period">Choose covered dates or sync this client.</Empty>
      : <Empty title={`${client.name} has no ad accounts`}><Link href={`/clients/${client.id}/edit`} className="link">Connect Meta or Google Ads</Link></Empty>}</Card> : <>
      <div className="mb-6 grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label="Ad spend" {...a.spend} hasData={hasData} />
        <Stat label={ecommerce ? "Attributed purchases" : "Leads / conversions"} value={num(ecommerce ? totals.purchases : totals.leads)} hasData={hasData} />
        <Stat label={ecommerce ? "Purchase CPA" : "Cost per lead"} value={a.cost.value} hasData={hasData} />
        <Stat label="Platform purchase ROAS" value={totals.spend && (ecommerce || totals.purchaseRevenue) ? `${(totals.purchaseRevenue / totals.spend).toFixed(2)}x` : "—"} hasData={hasData} />
      </div>
      <Card title="Performance over the selected period" className="mb-6"><TrendChart data={toChart(rows, current, { spend: (t) => t.spend, results: (t) => ecommerce ? t.purchases : t.leads })} series={[{ key: "spend", label: "Spend", color: "#7864d9", type: "bar" }, { key: "results", label: ecommerce ? "Purchases" : "Results", color: "#5fa78d", axis: "right" }]} /></Card>
      <Card title="Daily detail" padded={false}><Table head={["Date", "Source", "Spend", ecommerce ? "Purchases" : "Results"]}>{rows.map((r) => <tr key={`${r.source}:${r.date}`}><td>{r.date}</td><td>{SOURCE_LABEL[r.source as Source] ?? r.source}</td><td>{money(r.spend, client.currency)}</td><td>{num(ecommerce ? r.purchases : r.leads)}</td></tr>)}</Table></Card>
    </>}
    <p className="mt-5 text-xs text-slate-500">Platform attribution can overlap. These values are not deduplicated store revenue. <Link href="/reports" className="link">Open agency reports</Link> for saved reports and email delivery.</p>
  </>;
}
