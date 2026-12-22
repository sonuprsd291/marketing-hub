import { OutArrow } from "./move-arrow";
import { DateToolbar } from "@/components/date-toolbar";
import { LeadResults } from "./lead-results";
import { DataCoverage } from "@/components/data-coverage";
import { selectedRange, rangeQuery } from "@/lib/date-range";
import Link from "./client-link";
import { and, count, desc, eq } from "drizzle-orm";
import { db, reports, socialPosts, alerts, type Client } from "@/lib/db";
import { reportingFor, purchaseStats } from "@/lib/client-reporting";
import { prettyRange, prettyDate } from "@/lib/dates";
import { dailySeries, totalsFor, toChart, type Source } from "@/lib/metrics";
import { money, num, pct } from "@/lib/format";
import { Stat, Card, Empty, Flash, Badge } from "./ui";
import { ClientHeader } from "./client-header";
import { SetupNotice } from "./setup-notice";
import { TrendChart } from "./charts";

export async function EcommerceDashboard({client:c, sp, workspace=false, cycle}:{client:Client;sp:Record<string,string|string[]|undefined>;workspace?:boolean;cycle?:React.ReactNode}) {
  const config=reportingFor(c), show=(section:typeof config.sections[number])=>config.sections.includes(section);
  const {current,previous}=selectedRange(sp), chart=current;
  const sources=[c.metaAdAccountId&&"meta",c.googleAdsCustomerId&&"google_ads"].filter(Boolean) as Source[];
  const [ga,oldGa,ads,oldAds,series,channels,[drafts],[scheduled],issues]=await Promise.all([
    totalsFor(c.id,"ga4",current),totalsFor(c.id,"ga4",previous),totalsFor(c.id,sources,current),totalsFor(c.id,sources,previous),
    dailySeries(c.id,["ga4"],chart),
    Promise.all(sources.map(async source=>({source,totals:await totalsFor(c.id,source,current)}))),
    db.select({n:count()}).from(reports).where(and(eq(reports.clientId,c.id),eq(reports.status,"draft"))),
    db.select({n:count()}).from(socialPosts).where(and(eq(socialPosts.clientId,c.id),eq(socialPosts.status,"scheduled"))),
    db.select().from(alerts).where(and(eq(alerts.clientId,c.id),eq(alerts.resolved,false))).orderBy(desc(alerts.createdAt)).limit(5),
  ]);
  const stats=purchaseStats(ga), before=purchaseStats(oldGa);
  const m=(n:number|null)=>n===null?"—":money(n,c.currency);
  const ratio=(a:number,b:number)=>b>0?`${(a/b).toFixed(2)}x`:"—";
  return <>
    <ClientHeader client={c} range={current} here={`${workspace?`/clients/${c.id}`:`/dashboard`}?client=${c.id}&${rangeQuery(sp)}`} title={workspace?undefined:"Performance overview"}/>
    <SetupNotice client={c}/>
    {cycle}
    <DateToolbar/>
    <DataCoverage clientIds={[c.id]} range={current}/>
    <Flash sp={sp}/>
    <section className="overview-banner"><div><div className="overview-banner-label">Workspace pulse</div><h2>{issues.length ? `${issues.length} performance ${issues.length===1?"alert":"alerts"} to review.` : "A clear view of your next move."}</h2><p>{drafts.n} {drafts.n===1?"report":"reports"} waiting for review · {scheduled.n} {scheduled.n===1?"post":"posts"} scheduled. Open an alert to understand what changed, or plan your next piece of content.</p></div><div className="overview-banner-actions"><Link href={issues.length ? "/dashboard?tab=alerts" : "/reports"} className="btn">{issues.length ? "Review alerts" : "Review reports"} <OutArrow /></Link><Link href="/social" className="btn-primary">Plan content <OutArrow /></Link></div></section>
    <LeadResults client={c} range={current} prev={previous}/>
    <div className="overview-period"><span/><span>Website sales · Google Analytics</span><span className="ml-auto">Last sync: {prettyDate(c.lastSyncedAt)}</span></div>
    {show("ecommerce")&&<>
      {!c.ga4PropertyId?<Card className="mb-6"><Empty title="Connect GA4 to see website purchase performance"><Link href={`/clients/${c.id}/edit`} className="link">Add your analytics property</Link></Empty></Card>:<div className="ecommerce-stats mb-6 grid grid-cols-2 gap-4 xl:grid-cols-3">
        <Stat label="Purchase revenue" value={m(ga.purchaseRevenue)} cur={ga.purchaseRevenue} prev={oldGa.purchaseRevenue} hint="GA4 · after tracked refunds"/>
        <Stat label="Purchases" value={num(ga.purchases)} cur={ga.purchases} prev={oldGa.purchases} hint="GA4 purchase events"/>
        <Stat label="Average order value" value={m(stats.aov)} cur={stats.aov??undefined} prev={before.aov??undefined} hint="Purchase revenue / purchases"/>
        <Stat label="Tracked ad spend" value={m(ads.spend)} cur={ads.spend} prev={oldAds.spend} hint="Connected Meta + Google accounts"/>
        <Stat label="Marketing efficiency" value={ratio(ga.purchaseRevenue,ads.spend)} hint="GA4 revenue / tracked ad spend"/>
        <Stat label="Purchase rate" value={stats.purchaseRate===null?"—":pct(stats.purchaseRate)} cur={stats.purchaseRate??undefined} prev={before.purchaseRate??undefined} hint="Purchases / sessions"/>
      </div>}
      {c.ga4PropertyId&&<Card title={`Revenue & purchases · ${prettyRange(current)}`} className="mb-6"><TrendChart data={toChart(series,chart,{revenue:t=>t.purchaseRevenue,purchases:t=>t.purchases})} series={[{key:"revenue",label:`Purchase revenue (${c.currency})`,color:"#2563EB",type:"bar"},{key:"purchases",label:"Purchases",color:"#10b981",axis:"right"}]}/><p className="mt-3 text-xs leading-relaxed text-slate-500">GA4 reflects tracked purchases. Fulfilled orders, store refunds, inventory and profit need a store connection. Ad-platform attribution is kept separate below.</p></Card>}
    </>}
    {show("paid_ads")&&<Card title="Paid media · purchase attribution" className="mb-6">{channels.length?<div className="grid gap-4 md:grid-cols-2">{channels.map(({source,totals:t})=>{const p=purchaseStats(t);return <div key={source} className="rounded-xl border border-slate-100 bg-slate-50/60 p-5"><div className="mb-4 flex items-center justify-between"><h3 className="text-sm font-semibold">{source==="meta"?"Meta Ads":"Google Ads"}</h3><Badge tone="indigo">ROAS {ratio(t.purchaseRevenue,t.spend)}</Badge></div><dl className="grid grid-cols-2 gap-4 text-sm">{[["Spend",m(t.spend)],["Attributed purchases",num(t.purchases,1)],["Purchase value",m(t.purchaseRevenue)],["Purchase CPA",m(p.cpa)]].map(([label,value])=><div key={label}><dt className="text-xs text-slate-500">{label}</dt><dd className="mt-1 font-semibold tabular-nums">{value}</dd></div>)}</dl></div>})}</div>:<Empty title="No ad accounts connected"><Link href={`/clients/${c.id}/edit`} className="link">Connect paid media</Link></Empty>}<p className="mt-4 text-xs text-slate-500">Platforms can attribute the same purchase. These purchase counts and values are not combined into store sales or profit.</p></Card>}
    <div className="grid gap-6 xl:grid-cols-2">
      <Card title="Your next actions"><div className="space-y-3 text-sm"><Link href="/reports" className="flex items-center justify-between rounded-xl bg-slate-50 p-3"><span>Reports to review</span><Badge tone="indigo">{drafts.n}</Badge></Link>{show("social")&&<Link href="/social" className="flex items-center justify-between rounded-xl bg-slate-50 p-3"><span>Scheduled posts</span><Badge>{scheduled.n}</Badge></Link>}{show("seo")&&<Link href="/seo/performance" className="btn w-full">Explore search performance →</Link>}{show("analytics")&&<p className="text-xs text-slate-500">{num(ga.sessions)} website sessions in the selected period.</p>}</div></Card>
      {show("alerts")&&<Card title="Performance alerts" actions={<Link href="/dashboard?tab=alerts" className="link text-xs">View all</Link>}>{issues.length?<ul className="space-y-3">{issues.map(a=><li key={a.id} className="text-sm text-slate-600">{a.message}</li>)}</ul>:<Empty title="No open alerts">Your performance checks are clear.</Empty>}</Card>}
    </div>
  </>;
}
