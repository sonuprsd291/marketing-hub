import Link from "./client-link";
import { syncClientNow } from "@/app/(app)/actions";
import { SubmitButton } from "./client-widgets";
import { and, count, desc, eq } from "drizzle-orm";
import { db, reports, socialPosts, alerts, type Client } from "@/lib/db";
import { reportingFor, purchaseStats } from "@/lib/client-reporting";
import { lastNDays, daysAgo } from "@/lib/dates";
import { dailySeries, totalsFor, toChart, type Source } from "@/lib/metrics";
import { money, num, pct } from "@/lib/format";
import { PageHeader, Stat, Card, Empty, Flash, Badge } from "./ui";
import { TrendChart } from "./charts";

export async function EcommerceDashboard({client:c, sp}:{client:Client;sp:Record<string,string|string[]|undefined>}) {
  const config=reportingFor(c), show=(section:typeof config.sections[number])=>config.sections.includes(section);
  const {current,previous}=lastNDays(7), chart={start:daysAgo(30),end:daysAgo(1)};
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
    <PageHeader title="Ecommerce overview" description={`${c.name} · last 7 days vs previous 7 days`} actions={<><form action={syncClientNow}><input type="hidden" name="clientId" value={c.id}/><input type="hidden" name="returnTo" value={`/dashboard?client=${c.id}`}/><SubmitButton className="btn btn-sm" pendingText="Syncing…">Sync now</SubmitButton></form><Link href={`/clients/${c.id}/edit`} className="btn btn-sm">Reporting preferences</Link></>}/>
    <Flash sp={sp}/>
    <div className="mb-6 flex flex-wrap items-center gap-2 text-xs"><Badge tone="indigo">Ecommerce / D2C</Badge><span className="text-slate-500">Website sales: Google Analytics · ad attribution: each platform</span></div>
    {show("ecommerce")&&<>
      {!c.ga4PropertyId?<Card className="mb-6"><Empty title="Connect GA4 to see website purchase performance"><Link href={`/clients/${c.id}/edit`} className="link">Add your analytics property</Link></Empty></Card>:<div className="mb-6 grid grid-cols-2 gap-4 xl:grid-cols-3">
        <Stat label="Purchase revenue" value={m(ga.purchaseRevenue)} cur={ga.purchaseRevenue} prev={oldGa.purchaseRevenue} hint="GA4 · after tracked refunds"/>
        <Stat label="Purchases" value={num(ga.purchases)} cur={ga.purchases} prev={oldGa.purchases} hint="GA4 purchase events"/>
        <Stat label="Average order value" value={m(stats.aov)} cur={stats.aov??undefined} prev={before.aov??undefined} hint="Purchase revenue / purchases"/>
        <Stat label="Tracked ad spend" value={m(ads.spend)} cur={ads.spend} prev={oldAds.spend} hint="Connected Meta + Google accounts"/>
        <Stat label="Marketing efficiency" value={ratio(ga.purchaseRevenue,ads.spend)} hint="GA4 revenue / tracked ad spend"/>
        <Stat label="Purchase rate" value={stats.purchaseRate===null?"—":pct(stats.purchaseRate)} cur={stats.purchaseRate??undefined} prev={before.purchaseRate??undefined} hint="Purchases / sessions"/>
      </div>}
      {c.ga4PropertyId&&<Card title="Revenue & purchases · last 30 days" className="mb-6"><TrendChart data={toChart(series,chart,{revenue:t=>t.purchaseRevenue,purchases:t=>t.purchases})} series={[{key:"revenue",label:`Purchase revenue (${c.currency})`,color:"#6366f1",type:"bar"},{key:"purchases",label:"Purchases",color:"#10b981",axis:"right"}]}/><p className="mt-3 text-xs leading-relaxed text-slate-500">GA4 reflects tracked purchases. Fulfilled orders, store refunds, inventory and profit need a store connection. Ad-platform attribution is kept separate below.</p></Card>}
    </>}
    {show("paid_ads")&&<Card title="Paid media · purchase attribution" className="mb-6">{channels.length?<div className="grid gap-4 md:grid-cols-2">{channels.map(({source,totals:t})=>{const p=purchaseStats(t);return <div key={source} className="rounded-xl border border-slate-100 bg-slate-50/60 p-5"><div className="mb-4 flex items-center justify-between"><h3 className="text-sm font-semibold">{source==="meta"?"Meta Ads":"Google Ads"}</h3><Badge tone="indigo">ROAS {ratio(t.purchaseRevenue,t.spend)}</Badge></div><dl className="grid grid-cols-2 gap-4 text-sm">{[["Spend",m(t.spend)],["Attributed purchases",num(t.purchases,1)],["Purchase value",m(t.purchaseRevenue)],["Purchase CPA",m(p.cpa)]].map(([label,value])=><div key={label}><dt className="text-xs text-slate-500">{label}</dt><dd className="mt-1 font-semibold tabular-nums">{value}</dd></div>)}</dl></div>})}</div>:<Empty title="No ad accounts connected"><Link href={`/clients/${c.id}/edit`} className="link">Connect paid media</Link></Empty>}<p className="mt-4 text-xs text-slate-500">Platforms can attribute the same purchase. These purchase counts and values are not combined into store sales or profit.</p></Card>}
    <div className="grid gap-6 xl:grid-cols-2">
      <Card title="Your next actions"><div className="space-y-3 text-sm"><Link href="/reports" className="flex items-center justify-between rounded-xl bg-slate-50 p-3"><span>Reports to review</span><Badge tone="indigo">{drafts.n}</Badge></Link>{show("social")&&<Link href="/social" className="flex items-center justify-between rounded-xl bg-slate-50 p-3"><span>Scheduled posts</span><Badge>{scheduled.n}</Badge></Link>}{show("seo")&&<Link href="/seo" className="btn w-full">Explore search performance →</Link>}{show("analytics")&&<p className="text-xs text-slate-500">{num(ga.sessions)} website sessions in the last 7 days.</p>}</div></Card>
      {show("alerts")&&<Card title="Performance alerts" actions={<Link href="/alerts" className="link text-xs">View all</Link>}>{issues.length?<ul className="space-y-3">{issues.map(a=><li key={a.id} className="text-sm text-slate-600">{a.message}</li>)}</ul>:<Empty title="No open alerts">Your performance checks are clear.</Empty>}</Card>}
    </div>
  </>;
}
