import { SEO_PAGE } from "@/lib/seo-pages";
import Link from "./client-link";
import { ChooseClient } from "@/components/choose-client";
import { channelConfig, type Channel } from "@/lib/channel-navigation";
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
export async function ChannelReports({channel,searchParams}:{channel:Channel;searchParams:SP}) {
  const sp=await searchParams,client=await findClient(await selectedClientId(sp)),config=channelConfig(channel);
  if(!client)return <><PageHeader title={channel==="seo"?SEO_PAGE.reports:channel==="paid"?"Ads report":"Social report"} description="Review and export one client's channel report."/><ChooseClient path={`${config.root}/reports`} why="This report covers one client at a time." /></>;
  const {current,previous}=selectedRange(sp,30);
  const sources:Source[]=channel==="seo"?["gsc"]:[client.metaAdAccountId&&"meta",client.googleAdsCustomerId&&"google_ads"].filter(Boolean) as Source[],linked=channel==="seo"?!!client.gscSiteUrl:sources.length>0;
  const [{cur:totals,prev:old,each},rows]=await Promise.all([sentFor(client,sources,current,previous),dailySeries(client.id,sources,current)]);
  const ecommerce=client.businessType==="ecommerce",s=searchCells(totals,old),a=adCells(totals,old,ecommerce,client.currency,each),hasData=s.has.now;
  const exportRows:(string|number)[][]=[["Client",client.name],["Channel",config.label],["Period start",current.start],["Period end",current.end],[],["Date","Source","Spend","Clicks","Impressions","Leads / conversions","Purchases","Purchase revenue"]];
  for(const r of rows)exportRows.push([r.date,SOURCE_LABEL[r.source as Source]??r.source,r.spend,r.clicks,r.impressions,r.leads,r.purchases,r.purchaseRevenue]);
  return <><PageHeader title={channel==="seo"?SEO_PAGE.reports:channel==="paid"?"Ads report":"Social report"} description={`${client.name} · ${prettyRange(current)} · imported daily data`} actions={<ReportTools rows={exportRows} name={`${channel}-report-${current.start}-${current.end}`}/>}/>{channel==="paid"&&<><Flash sp={sp}/><AdStepCheck client={client} step="report"/></>}<DateToolbar defaultDays={30}/><DataCoverage clientIds={[client.id]} range={current} sources={sources}/>{!rows.length?<Card>{linked?<Empty title="No imported data for this report period">Choose covered dates or sync this client.</Empty>:<Empty title={`${client.name} has no ${channel==="seo"?"Search Console property":"ad accounts"}`}><Link href={`/clients/${client.id}/edit`} className="link">{channel==="seo"?"Add one":"Connect Meta or Google Ads"}</Link></Empty>}</Card>:<><div className="mb-6 grid grid-cols-2 gap-4 xl:grid-cols-4">{channel==="seo"?<><Stat label="Organic clicks" {...s.clicks} hasData={hasData}/><Stat label="Impressions" {...s.impressions} hasData={hasData}/><Stat label="CTR" value={s.ctr.value} hasData={hasData}/><Stat label="Average position" value={s.position.value} hasData={hasData}/></>:<><Stat label="Ad spend" {...a.spend} hasData={hasData}/><Stat label={ecommerce?"Attributed purchases":"Leads / conversions"} value={num(ecommerce?totals.purchases:totals.leads)} hasData={hasData}/><Stat label={ecommerce?"Purchase CPA":"Cost per lead"} value={a.cost.value} hasData={hasData}/><Stat label="Platform purchase ROAS" value={totals.spend&&(ecommerce||totals.purchaseRevenue)?`${(totals.purchaseRevenue/totals.spend).toFixed(2)}x`:"—"} hasData={hasData}/></>}</div><Card title="Performance over the selected period" className="mb-6"><TrendChart data={toChart(rows,current,channel==="seo"?{clicks:t=>t.clicks,impressions:t=>t.impressions}:{spend:t=>t.spend,results:t=>ecommerce?t.purchases:t.leads})} series={channel==="seo"?[{key:"clicks",label:"Clicks",color:"#7864d9"},{key:"impressions",label:"Impressions",color:"#a5b4fc",axis:"right"}]:[{key:"spend",label:"Spend",color:"#7864d9",type:"bar"},{key:"results",label:ecommerce?"Purchases":"Results",color:"#5fa78d",axis:"right"}]}/></Card><Card title="Daily detail" padded={false}><Table head={["Date","Source",channel==="seo"?"Clicks":"Spend",channel==="seo"?"Impressions":ecommerce?"Purchases":"Results"]}>{rows.map(r=><tr key={`${r.source}:${r.date}`}><td>{r.date}</td><td>{SOURCE_LABEL[r.source as Source]??r.source}</td><td>{channel==="seo"?num(r.clicks):money(r.spend,client.currency)}</td><td>{num(channel==="seo"?r.impressions:ecommerce?r.purchases:r.leads)}</td></tr>)}</Table></Card></>}<p className="mt-5 text-xs text-slate-500">{channel==="paid"?"Platform attribution can overlap. These values are not deduplicated store revenue. ":"Latest Search Console dates may be incomplete. "}<Link href="/reports" className="link">Open agency reports</Link> for saved reports and email delivery.</p></>;
}
