import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, metricsDaily, settings } from "./db";
import { localDay, shiftDay } from "./editorial-policy";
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
/** Every sync loads this many days of a source's daily figures again. Older days stay as they are. */
export const HISTORY_DAYS=60;
/** The days each of these sources was read for. A source without a good read on record is left out. */
export async function daysRead(clientId:string,sources:("meta"|"google_ads")[]) {
  const day=(iso:string)=>localDay(new Date(iso),"Asia/Kolkata");
  const [saved,first]=await Promise.all([
    db.select({key:settings.key,value:settings.value}).from(settings).where(inArray(settings.key,sources.map(s=>historyKey(clientId,s)))),
    db.select({source:metricsDaily.source,day:sql<string>`min(${metricsDaily.date})::text`}).from(metricsDaily).where(and(eq(metricsDaily.clientId,clientId),inArray(metricsDaily.source,sources))).groupBy(metricsDaily.source),
  ]);
  return new Map(sources.flatMap(source=>{
    const h=parseHistory(saved.find(x=>x.key===historyKey(clientId,source))?.value);
    if(!h.lastSuccess)return [];
    // A sync reads up to the day before it.
    const from=[h.lastSuccess,...(h.linkedAt?[h.linkedAt]:[])].map(x=>shiftDay(day(x),-HISTORY_DAYS)).concat(first.filter(f=>f.source===source).map(f=>f.day)).sort()[0];
    return [[source,{from,to:shiftDay(day(h.lastSuccess),-1)}] as const];
  }));
}
export async function recordSourceLink(clientId:string,source:string,asset:string|null,previous:string|null) {
  if(asset===previous)return;
  await update(clientId,source,()=>({asset,linkedAt:asset?new Date().toISOString():null}));
}
export async function recordSourceSync(clientId:string,source:string,ok:boolean) {
  await update(clientId,source,old=>({...old,lastAttempt:new Date().toISOString(),...(ok?{lastSuccess:new Date().toISOString()}:{}),status:ok?"ok":"error"}));
}
