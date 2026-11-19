import "server-only";
import {createHash} from "node:crypto";
import {metaToken} from "./meta";
import {jsonFetch} from "./http";
import type {Range} from "../dates";

export type SocialPlatform="facebook"|"instagram";
export type SocialProfile={id:string;name:string|null;username:string|null;bio:string|null;website:string|null;url:string|null;picture:string|null;followers:number|null;following:number|null;posts:number|null;likes:number|null;category:string|null;fetchedAt:string;error:string|null};
export type SocialMetric={key:string;label:string;value:number|null;status:"available"|"unavailable"|"partial";reason:string|null;days:number;series:{date:string;value:number}[]};
export type SocialAccount={platform:SocialPlatform;profile:SocialProfile;metrics:SocialMetric[];period:Range;fetchedAt:string;note:string};
const cache=new Map<string,{expires:number;value:Promise<unknown>}>();
const fresh=<T,>(key:string,loader:()=>Promise<T>,force:boolean)=>{const old=cache.get(key);if(!force&&old&&old.expires>Date.now())return old.value as Promise<T>;if(cache.size>=200)cache.delete(cache.keys().next().value!);const value=loader().catch(e=>{cache.delete(key);throw e;});cache.set(key,{expires:Date.now()+300000,value});return value;};
let active=0;const queue:(()=>void)[]=[];
async function read<T>(id:string,params:Record<string,string>,token:string):Promise<T>{
 await new Promise<void>(resolve=>{if(active<6){active++;resolve();}else queue.push(resolve);});
 try{return await jsonFetch<T>("meta-social",`https://graph.facebook.com/${process.env.META_API_VERSION||"v26.0"}/${id}?${new URLSearchParams(params)}`,{headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(12000)});}finally{const next=queue.shift();if(next)next();else active--;}
}
const number=(v:unknown):number|null=>typeof v==="number"&&Number.isFinite(v)&&v>=0?v:null;
export function safeSocialUrl(value:unknown){if(typeof value!=="string")return null;try{const u=new URL(value);return u.protocol==="https:"&&!u.username&&!u.password?u.href:null;}catch{return null;}}
export function socialError(error:unknown){const text=error instanceof Error?error.message:String(error);if(/timeout|abort/i.test(text))return "Meta took too long to respond. Try refreshing.";if(/expired|invalid.*token|OAuth|session/i.test(text))return "The Meta connection needs a fresh access token in Settings.";if(/permission|read_insights|manage_insights|authorized|access.*denied|ANALYZE/i.test(text))return "Insights access is missing. Check the token permissions and assigned Page / Instagram assets.";if(/metric|unsupported|nonexisting field|does not exist/i.test(text))return "Meta does not expose this field or metric for this account / API version.";return "Meta could not return this data. Check the connection, account access and selected dates.";}
export function socialRange(range:Range){const start=Date.parse(`${range.start}T00:00:00Z`),last=Date.parse(`${range.end}T00:00:00Z`);if(!Number.isFinite(start)||!Number.isFinite(last)||new Date(start).toISOString().slice(0,10)!==range.start||new Date(last).toISOString().slice(0,10)!==range.end||last<start||(last-start)/86400000>365)throw new Error("Invalid social reporting dates.");return {since:String(start/1000),until:String((last+86400000)/1000),days:(last-start)/86400000+1};}
const SPECS={facebook:[{key:"page_media_view",label:"Content views"},{key:"page_post_engagements",label:"Post engagements"},{key:"page_daily_follows",label:"New follows"},{key:"page_total_actions",label:"Page actions"}],instagram:[{key:"views",label:"Content views"},{key:"reach",label:"Accounts reached"},{key:"total_interactions",label:"Interactions"},{key:"profile_links_taps",label:"Profile link taps"}]} as const;
type Insight={name:string;total_value?:{value?:unknown};values?:{value:unknown;end_time?:string}[]};
/** Never add daily unique reach. Missing values stay unavailable; zero is a real value. */
export function parseSocialMetric(spec:{key:string;label:string},platform:SocialPlatform,response:{data?:Insight[]},range:Range):SocialMetric{
 const row=response.data?.find(r=>r.name===spec.key);const total=number(row?.total_value?.value);const empty={...spec,value:null,status:"unavailable" as const,reason:"Meta returned no value for these dates. This is not a recorded zero.",days:0,series:[]};
 if(platform==="instagram")return total===null?empty:{...spec,value:total,status:"available",reason:null,days:socialRange(range).days,series:[]};
 const points=new Map<string,number>();for(const v of row?.values??[]){const value=number(v.value);if(value===null||!v.end_time)continue;const end=Date.parse(v.end_time);if(!Number.isFinite(end))continue;const date=new Date(end-86400000).toISOString().slice(0,10);if(date>=range.start&&date<=range.end)points.set(date,value);}
 const series=[...points].map(([date,value])=>({date,value})).sort((a,b)=>a.date.localeCompare(b.date));if(!series.length)return empty;
 const complete=series.length===socialRange(range).days;return {...spec,value:complete?series.reduce((sum,p)=>sum+p.value,0):null,status:complete?"available":"partial",reason:complete?null:`Meta returned ${series.length} of ${socialRange(range).days} reporting days. A complete period total is unavailable.`,days:series.length,series};
}
function emptyProfile(id:string,error:string|null):SocialProfile{return {id,name:null,username:null,bio:null,website:null,url:null,picture:null,followers:null,following:null,posts:null,likes:null,category:null,fetchedAt:new Date().toISOString(),error};}
async function profile(platform:SocialPlatform,id:string,token:string):Promise<SocialProfile>{
 const fields=platform==="facebook"?"id,name,about,category,website,link,followers_count,fan_count,picture.type(large){url}":"id,name,username,biography,website,profile_picture_url,followers_count,follows_count,media_count";
 try{const p=await read<Record<string,unknown>>(id,{fields},token);return {...emptyProfile(id,null),name:typeof p.name==="string"?p.name:null,username:typeof p.username==="string"?p.username:null,bio:typeof(p.biography??p.about)==="string"?String(p.biography??p.about):null,website:safeSocialUrl(p.website),url:platform==="facebook"?safeSocialUrl(p.link):typeof p.username==="string"?`https://www.instagram.com/${encodeURIComponent(p.username)}/`:null,picture:safeSocialUrl(platform==="facebook"?(p.picture as {data?:{url?:string}})?.data?.url:p.profile_picture_url),followers:number(p.followers_count),following:number(p.follows_count),posts:number(p.media_count),likes:number(p.fan_count),category:typeof p.category==="string"?p.category:null};}catch(error){return emptyProfile(id,socialError(error));}
}
export async function socialAccount(platform:SocialPlatform,id:string,pageId:string|null,range:Range,force=false):Promise<SocialAccount>{
 const bounds=socialRange(range),specs=SPECS[platform],stamp=()=>new Date().toISOString();
 const unavailable=(reason:string)=>specs.map(s=>({...s,value:null,status:"unavailable" as const,reason,days:0,series:[]}));
 const note=platform==="facebook"?"Page reporting days follow Meta’s reporting timezone. Content views may include ads; this is not an organic-only report.":"Account totals may include promoted content. Reach is Meta’s period-level unique estimate, never a sum of daily reach.";
 if(!/^\d+$/.test(id)||pageId&&!/^\d+$/.test(pageId))return {platform,profile:emptyProfile(id,"Enter a numeric Facebook Page / Instagram account ID in Client settings."),metrics:unavailable("The saved account ID is invalid."),period:range,fetchedAt:stamp(),note};
 let agency:string;try{agency=await metaToken();}catch(error){return {platform,profile:emptyProfile(id,socialError(error)),metrics:unavailable("Connect Meta in Settings to load insights."),period:range,fetchedAt:stamp(),note};}
 const signature=createHash("sha256").update(`${agency}:${process.env.META_API_VERSION||"v26.0"}`).digest("hex");const key=`${signature}:${platform}:${id}:${pageId??""}`;
 return fresh(`${key}:${range.start}:${range.end}`,async()=>{
  let token=agency;const page=platform==="facebook"?id:pageId;
  if(page){try{token=await fresh(`${signature}:page-token:${page}`,async()=>{const result=await read<{access_token?:string}>(page,{fields:"access_token"},agency);return result.access_token??agency;},force);}catch{/* Some system users can read the assigned asset directly. Individual reads still validate access. */}}
  let granted:Set<string>|null=null;
  try{granted=await fresh(`${signature}:permissions`,async()=>{const p=await read<{data?:{permission?:string;status?:string}[]}>("me/permissions",{},agency);return Array.isArray(p.data)&&p.data.every(r=>typeof r.permission==="string"&&typeof r.status==="string")?new Set(p.data.filter(r=>r.status==="granted").map(r=>r.permission!)):null;},force);}catch{/* If permission introspection is unavailable, the metric request remains authoritative. */}
  const required=platform==="facebook"?["read_insights","pages_read_engagement"]:["instagram_basic","instagram_manage_insights","pages_read_engagement"];
  const missing=granted?required.filter(permission=>!granted!.has(permission)):[];
  const [info,metrics]=await Promise.all([fresh(`${key}:profile`,()=>profile(platform,id,token),force),Promise.all(specs.map(async spec=>{
   if(missing.length)return {...spec,value:null,status:"unavailable" as const,reason:`Missing token permission: ${missing.join(", ")}. An Admin needs to regenerate the token with insights access and replace it in Settings.`,days:0,series:[]};
   const limit=platform==="facebook"?90:30;
   if(bounds.days>limit)return {...spec,value:null,status:"unavailable" as const,reason:`Choose up to ${limit} days for this platform. This date range has ${bounds.days} days.`,days:0,series:[]};
   if(platform==="instagram"&&Number(bounds.since)<Date.now()/1000-90*86400)return {...spec,value:null,status:"unavailable" as const,reason:"Instagram account insights are retained for a limited recent history. Choose dates within the last 90 days.",days:0,series:[]};
   try{return parseSocialMetric(spec,platform,await read<{data:Insight[]}>(`${id}/insights`,{metric:spec.key,period:"day",since:bounds.since,until:bounds.until,...(platform==="instagram"?{metric_type:"total_value"}:{})},token),range);}catch(error){return {...spec,value:null,status:"unavailable" as const,reason:socialError(error),days:0,series:[]};}
  }))]);return {platform,profile:info,metrics,period:range,fetchedAt:stamp(),note};
 },force);
}
