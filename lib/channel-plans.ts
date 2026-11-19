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
import { channelPlanPrompt, RULESET_VERSION, REVIEW_RULES } from "./opportunity-rules";
export const channelPlanSchema=z.object({items:z.array(z.object({title:z.string().min(3).max(180),brief:z.string().min(10).max(5000),keywords:z.array(z.string().max(100)).max(12).optional()})).min(1).max(6)});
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
    const result={items:kept};
    await db.insert(contentIdeas).values(result.items.map(item=>({clientId:client.id,type:tasks?"channel_task":"channel_opportunity",title:item.title,brief:item.brief,keywords:item.keywords??[],status:tasks?"approved":"new",data:{channel:type,kind:tasks?"task":"opportunity",period:current,source:"ai",analysis:{version:RULESET_VERSION,system,evidence,checks:REVIEW_RULES.filter(r=>r.channel===type&&r.kind!=="Performance alert").map(r=>r.id)}}})));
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
