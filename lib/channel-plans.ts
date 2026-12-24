import "server-only";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePermission } from "./auth";
import { db, clients, contentIdeas } from "./db";
import { aiJson, brandContext } from "./ai";
import { analysisFacts } from "./channel-data";
import { selectedRange } from "./date-range";
import { channelConfig, type Channel } from "./channel-navigation";
import { belowEvidenceFloor } from "./evidence-floor";
import { knownIdeas } from "./idea-memory";
import { freshIdeas } from "./idea-dedupe";
import { allowedIdeas } from "./advice";
import { channelPlanPrompt, RULESET_VERSION, REVIEW_RULES } from "./opportunity-rules";
export const channelPlanSchema=z.object({items:z.array(z.object({title:z.string().min(3).max(180),brief:z.string().min(10).max(5000),keywords:z.array(z.string().max(100)).max(12).optional(),page:z.string().max(600).optional(),tool:z.enum(["ctr","refresh","article","links","technical"]).optional().catch(undefined)})).min(1).max(6)});
export async function generateChannelPlan(fd:FormData,tasks=false):Promise<never> {
  await requirePermission("edit_content");
  let message:{ok?:string;error?:string}={};
  const channel=z.enum(["seo","paid","social"]).safeParse(String(fd.get("channel")));
  const id=z.uuid().safeParse(String(fd.get("clientId")));
  const type:Channel=channel.success?channel.data:"seo";
  try {
    if(!channel.success||!id.success)throw new Error("Choose a client and channel first.");
    const client=await db.query.clients.findFirst({where:eq(clients.id,id.data)});if(!client)throw new Error("Client not found.");
    const {current,previous}=selectedRange(Object.fromEntries([...fd.entries()].map(([k,v])=>[k,String(v)])),30);
    const brief=z.string().max(12000).parse(String(fd.get("brief")??""));
    const facts=await analysisFacts(client,type,current,previous);
    const system=channelPlanPrompt(type,tasks);
    const evidence=`${brandContext(client)}\nFocus: ${brief}\nSelected-period evidence:\n${JSON.stringify(facts).slice(0,22000)}`;
    const parsed=channelPlanSchema.parse(await aiJson(system,evidence,2600));
    const kept=parsed.items.filter(i=>!belowEvidenceFloor(`${i.title} ${i.brief}`));
    if(!kept.length)throw new Error("The AI only found changes based on very small numbers (under 10 clicks or 100 impressions), so nothing was saved. Try a longer date range.");
    // Never repeat a page or topic that is already in the list (open, or done/dismissed in the last 90 days).
    const unseen=freshIdeas(kept.map(item=>({...item,type:"channel_opportunity",data:ideaTarget(item)})),await knownIdeas(client.id));
    if(!unseen.length)throw new Error("Nothing new: everything the AI found is already in your list (open, done or dismissed in the last 90 days).");
    const fresh=await allowedIdeas(client.id,unseen);
    if(!fresh.length)throw new Error("Everything the AI found breaks this client's own rules (excluded keywords, or what the profile says never to say), so nothing was saved.");
    const result={items:fresh};
    await db.insert(contentIdeas).values(result.items.map(item=>({clientId:client.id,type:tasks?"channel_task":"channel_opportunity",title:item.title,brief:item.brief,keywords:item.keywords??[],status:tasks?"approved":"new",data:{channel:type,kind:tasks?"task":"opportunity",period:current,source:"ai",...ideaTarget(item),analysis:{version:RULESET_VERSION,system,evidence,checks:REVIEW_RULES.filter(r=>r.channel===type&&r.kind!=="Performance alert"&&r.kind!=="Weekly autopilot").map(r=>r.id)}}})));
    message={ok:`${result.items.length} AI ${tasks?"tasks added to your queue":"opportunities saved for review"}.`};
  }catch(error){message={error:error instanceof Error?error.message:"AI generation failed. Try again."};}
  const fallback=`${channelConfig(type).root}/${tasks?"tasks":"opportunities"}`;
  const raw=String(fd.get("returnTo")??fallback);
  const url=new URL(raw.startsWith(fallback+"?")||raw===fallback?raw:fallback,"http://hub.local");
  if(id.success)url.searchParams.set("client",id.data);
  url.searchParams.delete("ok");url.searchParams.delete("error");
  if(message.ok)url.searchParams.set("ok",message.ok);if(message.error)url.searchParams.set("error",message.error.slice(0,350));
  revalidatePath("/","layout");redirect(url.pathname+url.search);
}

/** The page and tool an SEO idea points at (only real URLs are kept). */
export function ideaTarget(item:{page?:string;tool?:string}):{page?:string;tool?:string}{
  const page=item.page&&/^https?:\/\//.test(item.page)?item.page:undefined;
  return {...(page?{page}:{}),...(item.tool?{tool:item.tool}:{})};
}

/** Weekly autopilot: 3–5 SEO ideas from this week's data, each tied to a page and the tool that fixes it. No form, no redirect. */
export async function weeklySeoIdeas(client:typeof clients.$inferSelect,week:string){return weeklyChannelIdeas(client,"seo",week);}

/** Weekly ideas for one channel from the last 28 final days vs the 28 before. SEO ideas must name a tool. */
export async function weeklyChannelIdeas(client:typeof clients.$inferSelect,channel:"seo"|"paid",week:string){
  const end=new Date();end.setDate(end.getDate()-3);
  const iso=(d:Date)=>d.toISOString().slice(0,10);
  const start=new Date(end);start.setDate(start.getDate()-27);
  const pend=new Date(start);pend.setDate(pend.getDate()-1);const pstart=new Date(pend);pstart.setDate(pstart.getDate()-27);
  const current={start:iso(start),end:iso(end)},previous={start:iso(pstart),end:iso(pend)};
  const facts=await analysisFacts(client,channel,current,previous);
  const system=channelPlanPrompt(channel,false);
  const evidence=`${brandContext(client)}\nFocus: this week's most valuable ${channel==="seo"?"SEO":"paid ads"} actions.\nSelected-period evidence:\n${JSON.stringify(facts).slice(0,22000)}`;
  const parsed=channelPlanSchema.parse(await aiJson(system,evidence,2600));
  const kept=parsed.items.filter(i=>!belowEvidenceFloor(`${i.title} ${i.brief}`)&&(channel!=="seo"||i.tool));
  const fresh=await allowedIdeas(client.id,freshIdeas(kept.map(item=>({...item,type:"channel_opportunity",data:ideaTarget(item)})),await knownIdeas(client.id)));
  if(!fresh.length)return 0;
  await db.insert(contentIdeas).values(fresh.map(item=>({clientId:client.id,type:"channel_opportunity",title:item.title,brief:item.brief,keywords:item.keywords??[],status:"new" as const,data:{channel,kind:"opportunity",period:current,source:"ai",autopilotWeek:week,...ideaTarget(item),analysis:{version:RULESET_VERSION,system,evidence,checks:REVIEW_RULES.filter(r=>r.channel===channel&&r.kind!=="Performance alert"&&r.kind!=="Weekly autopilot").map(r=>r.id)}}})));
  return fresh.length;
}
