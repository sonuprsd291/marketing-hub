import "server-only";
import { eq } from "drizzle-orm";
import { db, settings } from "./db";
export type SourceHistory = { linkedAt?: string | null; asset?: string | null; lastSuccess?: string; lastAttempt?: string; status?: "ok" | "error" };
export const historyKey=(clientId:string,source:string)=>`data_history:${clientId}:${source}`;
export function parseHistory(value:string|null|undefined):SourceHistory { try{const data=value?JSON.parse(value):{};return data&&typeof data==="object"&&!Array.isArray(data)?data:{};}catch{return {};} }
async function update(clientId:string,source:string,change:(old:SourceHistory)=>SourceHistory) {
  const key=historyKey(clientId,source);
  await db.transaction(async tx=>{
    // Serialize metadata updates for this client/source, including its first insert.
    const {sql}=await import("drizzle-orm");
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`);
    const [row]=await tx.select({value:settings.value}).from(settings).where(eq(settings.key,key));
    const value=JSON.stringify(change(parseHistory(row?.value)));
    await tx.insert(settings).values({key,value}).onConflictDoUpdate({target:settings.key,set:{value}});
  });
}
export async function recordSourceLink(clientId:string,source:string,asset:string|null,previous:string|null) {
  if(asset===previous)return;
  await update(clientId,source,()=>({asset,linkedAt:asset?new Date().toISOString():null}));
}
export async function recordSourceSync(clientId:string,source:string,ok:boolean) {
  await update(clientId,source,old=>({...old,lastAttempt:new Date().toISOString(),...(ok?{lastSuccess:new Date().toISOString()}:{}),status:ok?"ok":"error"}));
}
