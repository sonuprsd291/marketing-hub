import { OutArrow } from "./move-arrow";
import Link from "./client-link";
import {socialAccount,type SocialPlatform} from "@/lib/integrations/meta-social";
import type {Range} from "@/lib/dates";
import {prettyDate,prettyRange} from "@/lib/dates";
import {num} from "@/lib/format";
import {Camera,MessageCircle,ExternalLink,Globe,Users} from "lucide-react";
import {SocialProfileAvatar} from "./social-profile-avatar";
import {Badge} from "./ui";
import {TrendChart} from "./charts";
export function SocialAccountSkeleton(){return <div className="social-account-card" aria-label="Loading social profile"><div className="skeleton h-16 w-16"/><div className="skeleton mt-5 h-5 w-2/3"/><div className="skeleton mt-4 h-32 w-full"/></div>;}
export async function SocialAccountCard({platform,id,pageId,client,range,force,activity}:{platform:SocialPlatform;id:string;pageId:string|null;client:{id:string;name:string};range:Range;force:boolean;activity:{published:number;scheduled:number;drafts:number}}){
 const data=await socialAccount(platform,id,pageId,range,force),p=data.profile,isIg=platform==="instagram",label=isIg?"Instagram":"Facebook",Icon=isIg?Camera:MessageCircle;
 const stats=isIg?[["Followers",p.followers],["Following",p.following],["Posts",p.posts]] as const:[["Followers",p.followers],["Page likes",p.likes]] as const;
 const ok=data.metrics.filter(m=>m.status==="available").length,reason=[...new Set(data.metrics.filter(m=>m.reason).map(m=>m.reason))];
 const chart=data.metrics.find(m=>m.key==="page_media_view");
 return <section className={`social-account-card ${isIg?"is-instagram":"is-facebook"}`}>
  <header><span className="social-network"><Icon size={16}/>{label}</span><Badge tone={p.error?"amber":"green"}>{p.error?"Check access":"Profile loaded"}</Badge></header>
  <div className="social-profile-identity"><SocialProfileAvatar src={p.picture} name={p.name??client.name}/><div><h3>{p.name??client.name}</h3><p>{p.username?`@${p.username}`:p.category??label+" Page"}</p><span>{client.name}</span></div>{p.url&&<a href={p.url} target="_blank" rel="noreferrer" className="social-open-profile" aria-label={`Open ${label} profile`}><ExternalLink size={16}/></a>}</div>
  {p.error?<div className="social-access-note">{p.error}</div>:<>{p.bio&&<p className="social-profile-bio">{p.bio}</p>}{p.website&&<a href={p.website} className="social-profile-website" target="_blank" rel="noreferrer"><Globe size={13}/><span>{p.website.replace(/^https?:\/\//,"")}</span><ExternalLink size={11}/></a>}</>}
  <div className="social-profile-totals">{stats.map(([label,value])=><div key={label}><span>{label}</span><strong>{value===null?"—":num(value)}</strong></div>)}</div>
  <p className="social-data-caption"><Users size={12}/>Current profile totals · not historical follower growth</p>
  <div className="social-insights-heading"><div><h4>Account insights</h4><p>{prettyRange(range)}</p></div><Badge tone={ok===data.metrics.length?"blue":"amber"}>{ok}/{data.metrics.length} metrics</Badge></div>
  <div className="social-insights-grid">{data.metrics.map(m=><div key={m.key}><span>{m.label}</span><strong>{m.value===null?"—":num(m.value)}</strong><small>{m.status==="available"?"Selected period":m.status==="partial"?"Incomplete period":"Unavailable"}</small></div>)}</div>
  {reason.length>0&&<details className="social-insights-help" open={ok===0||undefined}><summary>Why some insights are unavailable</summary><ul>{reason.map(r=><li key={r}>{r}</li>)}</ul><p>{isIg?"This connection uses Facebook Login: instagram_basic, instagram_manage_insights and pages_read_engagement are needed for insights.":"Facebook Page Insights requires read_insights, pages_read_engagement and the Page’s ANALYZE task."} Ask an Admin to update the token or asset access in <Link href="/settings?tab=connections" className="link">Settings → Connections</Link>.</p></details>}
  {chart&&chart.series.length>1&&<div className="social-views-chart"><h4>Content views by reporting day</h4><TrendChart height={160} data={chart.series.map(row=>({date:row.date,value:row.value}))} series={[{key:"value",label:"Views",color:"#2563EB",type:"bar"}]}/></div>}
  <p className="social-data-caption social-metric-note">{data.note}</p>
  <footer><div><strong>Hub publishing activity</strong><span>Published {activity.published} · Scheduled {activity.scheduled} · Drafts {activity.drafts}</span></div><Link href={`/social/calendar?client=${client.id}`} className="link">Calendar <OutArrow /></Link></footer>
  <details className="social-source-details"><summary>Source & freshness</summary><p>Account ID {id} · Profile read {prettyDate(p.fetchedAt)}; insights checked {prettyDate(data.fetchedAt)}. Cached for 5 minutes. Profile totals are current snapshots; insight cards use the selected dates. A dash means unavailable, never zero.</p></details>
 </section>;
}
