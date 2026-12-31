import { SEO_PAGE } from "@/lib/seo-pages";
import Link from "./client-link";
import { ChooseClient } from "@/components/choose-client";
import { channelConfig, type Channel } from "@/lib/channel-navigation";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { selectedRange } from "@/lib/date-range";
import { dailySeries, totalsFor, toChart, SOURCE_LABEL, type Source } from "@/lib/metrics";
import { prettyRange } from "@/lib/dates";
import { money, num, orDash, pct } from "@/lib/format";
import { searchRates } from "@/lib/seo-number-rules";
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
  const sources:Source[]=channel==="seo"?["gsc"]:[client.metaAdAccountId&&"meta",client.googleAdsCustomerId&&"google_ads"].filter(Boolean) as Source[];
  const [totals,old,rows]=await Promise.all([totalsFor(client.id,sources,current),totalsFor(client.id,sources,previous),dailySeries(client.id,sources,current)]);
  const ecommerce=client.businessType==="ecommerce",rates=searchRates(totals);
  const exportRows:(string|number)[][]=[["Client",client.name],["Channel",config.label],["Period start",current.start],["Period end",current.end],[],["Date","Source","Spend","Clicks","Impressions","Leads / conversions","Purchases","Purchase revenue"]];
  for(const r of rows)exportRows.push([r.date,SOURCE_LABEL[r.source as Source]??r.source,r.spend,r.clicks,r.impressions,r.leads,r.purchases,r.purchaseRevenue]);
  return <><PageHeader title={channel==="seo"?SEO_PAGE.reports:channel==="paid"?"Ads report":"Social report"} description={`${client.name} · ${prettyRange(current)} · imported daily data`} actions={<ReportTools rows={exportRows} name={`${channel}-report-${current.start}-${current.end}`}/>}/>{channel==="paid"&&<><Flash sp={sp}/><AdStepCheck client={client} step="report"/></>}<DateToolbar defaultDays={30}/><DataCoverage clientIds={[client.id]} range={current} sources={sources}/>{!rows.length?<Card><Empty title="No imported data for this report period">Choose covered dates or sync this client.</Empty></Card>:<><div className="mb-6 grid grid-cols-2 gap-4 xl:grid-cols-4">{channel==="seo"?<><Stat label="Organic clicks" value={num(totals.clicks)} cur={totals.clicks} prev={old.clicks}/><Stat label="Impressions" value={num(totals.impressions)} cur={totals.impressions} prev={old.impressions}/><Stat label="CTR" value={orDash(rates.ctr,pct)}/><Stat label="Average position" value={orDash(rates.position,v=>v.toFixed(1))}/></>:<><Stat label="Ad spend" value={money(totals.spend,client.currency)} cur={totals.spend} prev={old.spend}/><Stat label={ecommerce?"Attributed purchases":"Leads / conversions"} value={num(ecommerce?totals.purchases:totals.leads)}/><Stat label={ecommerce?"Purchase CPA":"Cost per lead"} value={(ecommerce?totals.purchases:totals.leads)>0?money(totals.spend/(ecommerce?totals.purchases:totals.leads),client.currency):"—"}/><Stat label="Platform purchase ROAS" value={totals.spend?`${(totals.purchaseRevenue/totals.spend).toFixed(2)}x`:"—"}/></>}</div><Card title="Performance over the selected period" className="mb-6"><TrendChart data={toChart(rows,current,channel==="seo"?{clicks:t=>t.clicks,impressions:t=>t.impressions}:{spend:t=>t.spend,results:t=>ecommerce?t.purchases:t.leads})} series={channel==="seo"?[{key:"clicks",label:"Clicks",color:"#7864d9"},{key:"impressions",label:"Impressions",color:"#a5b4fc",axis:"right"}]:[{key:"spend",label:"Spend",color:"#7864d9",type:"bar"},{key:"results",label:ecommerce?"Purchases":"Results",color:"#5fa78d",axis:"right"}]}/></Card><Card title="Daily detail" padded={false}><Table head={["Date","Source",channel==="seo"?"Clicks":"Spend",channel==="seo"?"Impressions":ecommerce?"Purchases":"Results"]}>{rows.map(r=><tr key={`${r.source}:${r.date}`}><td>{r.date}</td><td>{SOURCE_LABEL[r.source as Source]??r.source}</td><td>{channel==="seo"?num(r.clicks):money(r.spend,client.currency)}</td><td>{num(channel==="seo"?r.impressions:ecommerce?r.purchases:r.leads)}</td></tr>)}</Table></Card></>}<p className="mt-5 text-xs text-slate-500">{channel==="paid"?"Platform attribution can overlap. These values are not deduplicated store revenue. ":"Latest Search Console dates may be incomplete. "}<Link href="/reports" className="link">Open agency reports</Link> for saved reports and email delivery.</p></>;
}
