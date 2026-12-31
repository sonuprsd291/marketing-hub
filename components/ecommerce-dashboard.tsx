import { DateToolbar } from "@/components/date-toolbar";
import { LeadResults } from "./lead-results";
import { DataCoverage } from "@/components/data-coverage";
import { selectedRange, rangeQuery } from "@/lib/date-range";
import Link from "./client-link";
import { and, desc, eq } from "drizzle-orm";
import { db, alerts, type Client } from "@/lib/db";
import { reportingFor, purchaseStats } from "@/lib/client-reporting";
import { prettyDate } from "@/lib/dates";
import { dailySeries, totalsFor, toChart, type Source } from "@/lib/metrics";
import { money, num, pct, rateCell } from "@/lib/format";
import { blank, known } from "@/lib/report-data-rules";
import { countCell, emptyNote } from "@/lib/screen-number-rules";
import { Card, Empty, Flash, Fold, Numbers } from "./ui";
import { ClientHeader } from "./client-header";
import { SetupNotice } from "./setup-notice";
import { TrendChart } from "./charts";

export async function EcommerceDashboard({client:c, sp, workspace=false}:{client:Client;sp:Record<string,string|string[]|undefined>;workspace?:boolean}) {
  const config=reportingFor(c), show=(section:typeof config.sections[number])=>config.sections.includes(section);
  const {current,previous}=selectedRange(sp), chart=current;
  const sources=[c.metaAdAccountId&&"meta",c.googleAdsCustomerId&&"google_ads"].filter(Boolean) as Source[];
  const [ga,oldGa,ads,oldAds,series,channels,issues]=await Promise.all([
    totalsFor(c.id,"ga4",current),totalsFor(c.id,"ga4",previous),totalsFor(c.id,sources,current),totalsFor(c.id,sources,previous),
    dailySeries(c.id,["ga4"],chart),
    Promise.all(sources.map(async source=>({source,totals:await totalsFor(c.id,source,current)}))),
    db.select().from(alerts).where(and(eq(alerts.clientId,c.id),eq(alerts.resolved,false))).orderBy(desc(alerts.createdAt)).limit(5),
  ]);
  const stats=purchaseStats(ga), before=purchaseStats(oldGa), site=known({cur:ga,prev:oldGa}), paid=known({cur:ads,prev:oldAds});
  // Why a tile shows a dash.
  const noSite=emptyNote(site.now), noAds=emptyNote(paid.now);
  const m=(n:number|null)=>n===null?"—":money(n,c.currency);
  const ratio=(a:number,b:number)=>b>0?`${(a/b).toFixed(2)}x`:"—";
  return <>
    <ClientHeader client={c} range={current} here={`${workspace?`/clients/${c.id}`:`/dashboard`}?client=${c.id}&${rangeQuery(sp)}`} title={workspace?undefined:"Performance overview"}/>
    <SetupNotice client={c}/>
    <DateToolbar/>
    <DataCoverage clientIds={[c.id]} range={current}/>
    <Flash sp={sp}/>
    <LeadResults client={c} range={current} prev={previous}/>
    {show("ecommerce")&&<>
      {!c.ga4PropertyId?<Card className="mb-6"><Empty title="Connect GA4 to see website purchase performance"><Link href={`/clients/${c.id}/edit`} className="link">Add your analytics property</Link></Empty></Card>:<Numbers className="mb-6" cells={[
        {label:"Website sales",...countCell(site,ga.purchaseRevenue,oldGa.purchaseRevenue,m),hint:noSite},
        {label:"Orders",...countCell(site,ga.purchases,oldGa.purchases,num),hint:noSite},
        {label:"Average order",...rateCell(stats.aov,before.aov,m),hint:noSite},
        sources.length>0&&{label:"Ad spend",...countCell(paid,ads.spend,oldAds.spend,m),hint:noAds},
      ]}/>}
      {c.ga4PropertyId&&<Card title="Sales and orders" className="mb-6"><TrendChart data={toChart(series,chart,{revenue:t=>t.purchaseRevenue,purchases:t=>t.purchases})} series={[{key:"revenue",label:`Sales (${c.currency})`,color:"#1746ff",type:"bar"},{key:"purchases",label:"Orders",color:"#10b981",axis:"right"}]}/></Card>}
    </>}
    {show("alerts")&&issues.length>0&&<Card title="Needs a look" actions={<Link href="/dashboard?tab=alerts" className="link text-xs">All alerts</Link>} className="mb-6"><ul className="space-y-3">{issues.slice(0,2).map(a=><li key={a.id} className="text-sm text-slate-700">{a.message}</li>)}</ul></Card>}
    <div className="fold-list">
      {show("paid_ads")&&<Fold title="Sales from ads" hint={channels.length?noAds??`${ratio(ads.purchaseRevenue,ads.spend)} return on ad spend`:"No ad accounts connected"}>{channels.length?<><div className="table-wrap"><table className="table"><thead><tr><th>Platform</th><th className="num">Spend</th><th className="num">Orders</th><th className="num">Sales</th><th className="num">Cost per order</th><th className="num">Return</th></tr></thead><tbody>{channels.map(({source,totals:t})=><tr key={source}><td>{source==="meta"?"Meta Ads":"Google Ads"}{blank(t)&&<div className="text-xs text-slate-500">{emptyNote(false)}</div>}</td><td className="num">{blank(t)?"—":m(t.spend)}</td><td className="num">{blank(t)?"—":num(t.purchases,1)}</td><td className="num">{blank(t)?"—":m(t.purchaseRevenue)}</td><td className="num">{m(purchaseStats(t).cpa)}</td><td className="num">{ratio(t.purchaseRevenue,t.spend)}</td></tr>)}</tbody></table></div><p className="mt-3 text-xs text-slate-500">These are the platforms&apos; own counts. Both can claim the same order, so they don&apos;t add up to website sales.</p></>:<Link href={`/clients/${c.id}/edit`} className="link text-sm">Connect an ad account</Link>}</Fold>}
      <Fold title="About these numbers" hint={`Last sync ${prettyDate(c.lastSyncedAt)}`}><p className="text-sm text-slate-600">Website sales come from Google Analytics, after tracked refunds. {site.now?<>{num(ga.sessions)} website sessions in this period{stats.purchaseRate===null?"":`, and ${pct(stats.purchaseRate)} of them ended in an order`}.{ads.spend>0&&` Sales are ${ratio(ga.purchaseRevenue,ads.spend)} ad spend.`}</>:"It has no data for this period."} Delivered orders, stock and profit need a store connection.</p></Fold>
    </div>
  </>;
}
