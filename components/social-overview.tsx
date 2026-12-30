import {Suspense} from "react";
import Link from "./client-link";
import {and,desc,eq,gte,lt,or,inArray} from "drizzle-orm";
import {db,socialPosts} from "@/lib/db";
import {activeClients,findClient,selectedClientId,one,type SP} from "@/lib/queries";
import {selectedRange,timestampBounds} from "@/lib/date-range";
import {prettyDate,prettyRange} from "@/lib/dates";
import {PageHeader,Card,Fold,Numbers,Badge,Empty} from "./ui";
import {DateToolbar} from "./date-toolbar";
import {CalendarDays,Sparkles,RefreshCw} from "lucide-react";
import {SocialAccountCard,SocialAccountSkeleton} from "./social-account-card";
import type {SocialPlatform} from "@/lib/integrations/meta-social";
import {SocialWhatWorks} from "./social-what-works";
import {Flash} from "./ui";
export async function SocialOverview({searchParams}:{searchParams:SP}){
 const sp=await searchParams,client=await findClient(await selectedClientId(sp));
 const list=client?[client]:await activeClients(),ids=list.map(c=>c.id),{current}=selectedRange(sp,30),bounds=timestampBounds(current),force=one(sp.refreshSocial)==="1";
 const posts=ids.length?await db.select().from(socialPosts).where(and(inArray(socialPosts.clientId,ids),or(and(eq(socialPosts.status,"published"),gte(socialPosts.publishedAt,bounds.start),lt(socialPosts.publishedAt,bounds.end)),and(inArray(socialPosts.status,["scheduled","publishing"]),gte(socialPosts.scheduledAt,bounds.start),lt(socialPosts.scheduledAt,bounds.end)),and(inArray(socialPosts.status,["draft","failed"]),gte(socialPosts.createdAt,bounds.start),lt(socialPosts.createdAt,bounds.end))))).orderBy(desc(socialPosts.createdAt)):[];
 const accounts=list.flatMap(c=>[{platform:"facebook" as SocialPlatform,name:"Facebook",id:c.facebookPageId,client:c},{platform:"instagram" as SocialPlatform,name:"Instagram",id:c.instagramAccountId,client:c}].filter(a=>a.id));
 const refreshHref=`/social?${new URLSearchParams({client:client?.id??"",range:"custom",start:current.start,end:current.end,refreshSocial:"1"})}`;
 return <>
  <PageHeader title="Social overview" description={`${client?`${client.name} · `:""}How the accounts are doing and what is planned.`} actions={<><a href={refreshHref} className="btn"><RefreshCw size={13}/>Refresh profiles</a><Link href="/social/calendar" className="btn"><CalendarDays size={13}/>Calendar</Link><Link href="/social/create" className="btn-primary"><Sparkles size={13}/>Create content</Link></>}/>
  <DateToolbar defaultDays={30} description="Meta account insights and Hub publishing activity" compare={false}/>
  <Numbers className="mb-6" cells={[{label:"Published",value:posts.filter(p=>p.status==="published").length},{label:"Scheduled",value:posts.filter(p=>p.status==="scheduled").length,href:"/social/calendar"},{label:"Drafts",value:posts.filter(p=>p.status==="draft").length,href:"/social/calendar"},{label:"Connected accounts",value:accounts.length}]}/>
  <Flash sp={sp}/>{client&&<Suspense fallback={null}><SocialWhatWorks client={client} back={`/social?client=${client.id}`}/></Suspense>}
  <div className="social-profiles-heading"><div><h2>Accounts</h2></div><span>{prettyRange(current)}</span></div>
  {!accounts.length?<Card><Empty title="No social accounts linked yet"><Link href={client?`/clients/${client.id}/edit`:"/clients"} className="link">Connect a Facebook Page or Instagram account</Link></Empty></Card>:<div className="social-profile-grid">{accounts.map(a=>{const activity=posts.filter(p=>p.clientId===a.client.id&&p.platforms.includes(a.platform));return <Suspense key={`${a.client.id}:${a.platform}:${current.start}:${current.end}:${force}`} fallback={<SocialAccountSkeleton/>}><SocialAccountCard platform={a.platform} id={a.id!} pageId={a.client.facebookPageId} client={{id:a.client.id,name:a.client.name}} range={current} force={force} activity={{published:activity.filter(p=>p.status==="published").length,scheduled:activity.filter(p=>p.status==="scheduled").length,drafts:activity.filter(p=>p.status==="draft").length}}/></Suspense>;})}</div>}
  <div className="fold-list"><Fold title="Recent posts" hint={posts.length?`${posts.length} in these dates`:"None in these dates"}>{!posts.length?<Empty title="No Hub publishing activity in these dates">Posts published directly on Facebook or Instagram are reflected in account insights when Meta provides them; they are not listed in this Hub queue.</Empty>:<ul className="divide-y divide-slate-100">{posts.slice(0,8).map(p=><li key={p.id} className="flex items-start justify-between gap-3 py-4"><div className="min-w-0"><p className="line-clamp-2 text-sm text-slate-700">{p.content}</p><p className="mt-1 text-[10px] text-slate-400">{list.find(c=>c.id===p.clientId)?.name} · {p.platforms.join(" + ")} · {prettyDate(p.publishedAt??p.scheduledAt??p.createdAt)}</p></div><Badge>{p.status}</Badge></li>)}</ul>}</Fold>
  <Fold title="About these numbers"><p className="text-sm text-slate-600">Followers and profile details are live from Meta. The other numbers follow your dates and may include paid reach. Facebook gives up to 90 days here, Instagram up to 30. A dash means Meta did not send that number. Published, scheduled and drafts count only posts made in this Hub.</p></Fold></div>
 </>;
}
