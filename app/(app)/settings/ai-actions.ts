"use server";
import {randomUUID} from "node:crypto";
import {redirect} from "next/navigation";
import {revalidatePath} from "next/cache";
import {requirePermission} from "@/lib/auth";
import {AI_PRESETS,getAiProviders,saveAiProviders,isLocalUrl,type AiPreset,type AiProvider} from "@/lib/service-config";
import {aiComplete,testProvider,listProviderModels,lastUsedProvider} from "@/lib/ai";
import {setSetting} from "@/lib/settings";

const field=(fd:FormData,k:string)=>String(fd.get(k)??"").trim();
function done(msg:{ok?:string;error?:string}):never{
 const p=new URLSearchParams({tab:"ai"});if(msg.ok)p.set("ok",msg.ok);if(msg.error)p.set("error",msg.error.slice(0,300));
 revalidatePath("/settings");redirect(`/settings?${p}`);
}
const safe=(e:unknown)=>e instanceof Error&&!e.message.startsWith("AI request failed")&&e.message!=="fetch failed"&&e.name!=="TimeoutError"?e.message:"The provider could not be reached or rejected the request. Check the key, base URL, model and balance.";
function cleanUrl(value:string){
 const baseUrl=value.replace(/\/+$/,"");let u:URL;try{u=new URL(baseUrl);}catch{throw new Error("Enter a valid API base URL.");}
 if(u.protocol!=="https:"&&!(u.protocol==="http:"&&isLocalUrl(baseUrl)))throw new Error("Use an HTTPS API base URL, or HTTP for a local provider.");
 if(u.username||u.password||u.search||u.hash)throw new Error("Enter the API base URL without credentials, query parameters or fragments.");
 return baseUrl;
}
const find=(list:AiProvider[],id:string)=>list.find(p=>p.id===id);

export async function saveAiProvider(fd:FormData){
 await requirePermission("manage_settings");
 try{
  const {enabled,providers}=await getAiProviders();
  const id=field(fd,"providerId"),existing=id?find(providers,id):undefined;
  if(id&&!existing)throw new Error("Provider not found.");
  const preset=(field(fd,"preset")||existing?.preset||"custom") as AiPreset;if(!(preset in AI_PRESETS))throw new Error("Choose a provider type.");
  const d=AI_PRESETS[preset];
  const baseUrl=cleanUrl(field(fd,"baseUrl")||existing?.baseUrl||d.baseUrl),model=field(fd,"model")||existing?.model||d.model;
  if(!baseUrl)throw new Error("Enter the API base URL.");if(!model)throw new Error("Enter or pick a model.");
  const apiKey=field(fd,"apiKey")||existing?.apiKey||"";
  const on=existing?fd.get("enabled")==="on":true;
  if(on&&!apiKey&&!isLocalUrl(baseUrl))throw new Error("Enter this provider's API key.");
  const t=field(fd,"tier"),tier:AiProvider["tier"]=t==="paid"||t==="free"?t:existing?.tier??d.tier;
  const priority=Math.min(99,Math.max(1,Math.round(Number(field(fd,"priority")||existing?.priority||providers.length+1))||1));
  const label=(field(fd,"label")||d.label).slice(0,40);
  const num=(k:string,old?:number)=>{const v=field(fd,k);if(v==="")return fd.has(k)?undefined:old;const n=Number(v);if(!Number.isFinite(n)||n<0||n>100000)throw new Error("Prices and caps must be positive numbers.");return n;};
  const adminKey=field(fd,"adminKey")==="-"?undefined:field(fd,"adminKey")||(existing?.preset===preset?existing?.adminKey:undefined);
  if(adminKey&&preset==="anthropic"&&!/^sk-ant-admin/.test(adminKey))throw new Error("That is not a Claude Admin key (they start with sk-ant-admin). An organisation admin can create one in Claude Console → Settings → Admin keys.");
  if(adminKey&&preset==="openai"&&!/^sk-admin-/.test(adminKey))throw new Error("That is not an OpenAI Admin key (they start with sk-admin-). Create one under OpenAI → Settings → Organization → Admin keys.");
  // Optional cheaper model for small tasks; "-" or blank clears it when the field was on the form.
  const lightRaw=field(fd,"lightModel"),lightModel=fd.has("lightModel")?(lightRaw&&lightRaw!=="-"?lightRaw.slice(0,120):undefined):existing?.lightModel;
  const next:AiProvider={id:existing?.id??randomUUID(),label,preset,tier,priority,enabled:on,apiKey,baseUrl,model,priceIn:num("priceIn",existing?.priceIn),priceOut:num("priceOut",existing?.priceOut),monthlyCapUsd:num("monthlyCapUsd",existing?.monthlyCapUsd),...(lightModel?{lightModel}:{}),...((preset==="openai"||preset==="anthropic")&&adminKey?{adminKey}:{})};
  const list=existing?providers.map(p=>p.id===existing.id?next:p):[...providers,next];
  if(list.length>8)throw new Error("You can add up to 8 providers.");
  await saveAiProviders(enabled,list);
 }catch(e){done({error:safe(e)});}
 done({ok:"Provider saved."});
}
export async function removeAiProvider(fd:FormData){
 await requirePermission("manage_settings");
 try{const {enabled,providers}=await getAiProviders();await saveAiProviders(enabled,providers.filter(p=>p.id!==field(fd,"providerId")));}catch(e){done({error:safe(e)});}
 done({ok:"Provider removed."});
}
export async function saveAiGlobal(fd:FormData){
 await requirePermission("manage_settings");
 try{const {providers}=await getAiProviders();await saveAiProviders(fd.get("enabled")==="on",providers);}catch(e){done({error:safe(e)});}
 done({ok:"AI setting saved."});
}
export async function testAiProvider(fd:FormData){
 await requirePermission("manage_settings");
 let msg:{ok?:string;error?:string};
 try{const p=find((await getAiProviders()).providers,field(fd,"providerId"));if(!p)throw new Error("Provider not found.");
  msg=(await testProvider(p))?{ok:`${p.label} works with ${p.model}.`}:{error:`${p.label} returned an empty response. Try another model.`};
 }catch(e){msg={error:safe(e)};}
 done(msg);
}
export async function loadAiModels(fd:FormData){
 await requirePermission("manage_settings");
 try{const p=find((await getAiProviders()).providers,field(fd,"providerId"));if(!p)throw new Error("Provider not found.");
  const models=await listProviderModels(p);if(!models.length)throw new Error("The provider returned no models.");
  await setSetting(`ai_models:${p.id}`,JSON.stringify({at:new Date().toISOString(),models}));
  done({ok:`${models.length} models loaded for ${p.label}. Pick one in its Model field.`});
 }catch(e){done({error:safe(e)});}
}
export async function testAiChain(){
 await requirePermission("manage_settings");
 let msg:{ok?:string;error?:string};
 try{const r=await aiComplete("Reply with OK only.","Connection test",{maxTokens:16});const used=await lastUsedProvider();msg=r?{ok:`Working. Answered by ${used?.label??"a provider"}${used?.model?` (${used.model})`:""}.`}:{error:"AI returned an empty response."};}catch(e){msg={error:safe(e)};}
 done(msg);
}

/** Which background AI features run (Settings → AI → AI features). */
export async function saveAiFeatures(fd:FormData){
 await requirePermission("manage_settings");
 try{const {saveAiFeatureToggles}=await import("@/lib/ai-features");const {togglesFromForm}=await import("@/lib/ai-features-rules");await saveAiFeatureToggles(togglesFromForm(fd.getAll("feature").map(String)));}catch(e){done({error:safe(e)});}
 done({ok:"AI features saved."});
}
