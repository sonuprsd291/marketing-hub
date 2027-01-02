import "server-only";
import {foldSections} from "./gsc-sync-math";
import { metaCampaignInsights } from "./integrations/meta";
import { gscQuery } from "./integrations/google";
import { targetKeywords } from "./target-keywords";
import { adviceOf } from "./advice";
import { NO_RULES } from "./advice-rules";
import { targetsFirst, targetLevel, pageLevel } from "./target-keywords-math";
import { googleAdsCampaigns } from "./jobs/sync";
import { memoAssets } from "./asset-memo";
import { seoChecks, SEO_RULES } from "./opportunity-rules";
import { siteRates } from "./ctr-benchmark";
import { enoughData } from "./seo-number-rules";
import { searchDates } from "./search-dates";
import type { Client } from "./db";
import type { Range } from "./dates";
type CampaignMetrics={campaignId:string;name:string;status:string|null;spend:number;impressions:number;clicks:number;leads:number;revenue:number;purchases:number;purchaseRevenue:number};

/** Read-only, date-specific detail requests. Never relabel a saved snapshot as another period. */
export async function campaignsForRange(client:Client,range:Range,platform?:"meta"|"google_ads") {
  const tasks: {platform:string;asset:string;load:()=>Promise<CampaignMetrics[]>}[] = [client.metaAdAccountId ? {platform:"meta",asset:client.metaAdAccountId,load:async()=>(await metaCampaignInsights(client.metaAdAccountId!,range.start,range.end)).map(r=>({...r,purchaseRevenue:r.revenue}))}:null,client.googleAdsCustomerId?{platform:"google_ads",asset:client.googleAdsCustomerId,load:async()=>(await googleAdsCampaigns(client.googleAdsCustomerId!,range.start,range.end)).map(r=>({...r,leads:r.conversions}))}:null].filter(t=>t!==null).filter(t=>!platform||t.platform===platform);
  const blocks=await Promise.all(tasks.map(async task=>{
    try { const rows=await memoAssets(`campaign-range:${task.platform}:${task.asset}:${range.start}:${range.end}`,task.load);return {rows:rows.map((r,i)=>({id:`${task.platform}:${r.campaignId}:${i}`,platform:task.platform,campaignId:r.campaignId,name:r.name,status:r.status,spend:r.spend,impressions:r.impressions,clicks:r.clicks,leads:r.leads,revenue:r.revenue,purchases:r.purchases,purchaseRevenue:r.purchaseRevenue})),error:null}; }
    catch {return {rows:[],error:`${task.platform==="meta"?"Meta Ads":"Google Ads"} campaign details are unavailable for this period. Check the connection or try again.`};}
  }));
  return {rows:blocks.flatMap(b=>b.rows),errors:blocks.flatMap(b=>b.error?[b.error]:[])};
}
export async function seoForRange(client:Client,chosen:Range,before:Range) {
  if(!client.gscSiteUrl)return null;
  try {
    const dates=await searchDates(client.id,chosen,before),{current,previous}=dates;
    const result=await memoAssets(`seo-range:${client.gscSiteUrl}:${current.start}:${current.end}:${previous.start}:${previous.end}`,async()=>{
      const query=(range:Range,dimension:string)=>gscQuery(client.gscSiteUrl!,{startDate:range.start,endDate:range.end,dimensions:[dimension],rowLimit:25000});
      const [curK,prevK,curP,prevP]=await Promise.all([query(current,"query"),query(previous,"query"),query(current,"page").then(r=>foldSections(r,0)),query(previous,"page").then(r=>foldSections(r,0))]);
      function combine(cur:typeof curK,prev:typeof curK) { const old=new Map(prev.map(r=>[r.keys[0],r])); return cur.map((r,id)=>{const was=old.get(r.keys[0]);return {id,term:r.keys[0],clicks:r.clicks,impressions:r.impressions,ctr:r.ctr*100,position:r.position,prevClicks:was?.clicks??0,/** Null when it was not shown before, or too little for a position. */prevPosition:was&&enoughData(was.impressions)?was.position:null};}); }
      const keywords=combine(curK,prevK).map(r=>({...r,query:r.term}));
      const pages=combine(curP,prevP).map(r=>({...r,page:r.term}));
      // Without any row for the period before, “0 clicks before” is unknown, not 0.
      return {keywords,pages,hasPrevious:prevK.length>0||prevP.length>0};
    });
    // Target keywords (tracked in Rankings) go first in each list, main ones before the rest; applied outside the cache so a change shows at once.
    const [targets,advice]=await Promise.all([targetKeywords(client.id),adviceOf(client.id)]);
    // A search the client excluded, or that its profile rules out, is never offered as an easy win.
    const fits=(k:{query:string})=>!advice.keyword(k.query);
    const remind=<T extends {query:string}>(k:T)=>({...k,rules:advice.remind(k.query),approvedPage:advice.pageFor(k.query)});
    const kwFirst=<T extends {query:string}>(xs:T[])=>targetsFirst(xs,k=>targetLevel(k.query,targets));
    const pageFirst=<T extends {page:string}>(xs:T[])=>targetsFirst(xs,p=>pageLevel(p.page,targets));
    const {keywords,pages,hasPrevious}=result,rates=siteRates(pages);
    const lists={quickWins:kwFirst(keywords.filter(k=>seoChecks.quickWin(k)&&fits(k))),striking:kwFirst(keywords.filter(k=>seoChecks.striking(k)&&fits(k))),ctrFixes:pageFirst(pages.filter(p=>seoChecks.ctr(p,rates))),declining:pageFirst(pages.filter(seoChecks.declining).sort((a,b)=>(b.prevClicks-b.clicks)-(a.prevClicks-a.clicks)))};
    return {data:{/** The days these figures cover. */dates,keywords,pages,/** What its own pages get, for the low click rate check. */rates,hasPrevious,targets,quickWins:lists.quickWins.slice(0,SEO_RULES.quickWin.limit).map(remind),striking:lists.striking.slice(0,SEO_RULES.striking.limit).map(remind),ctrFixes:lists.ctrFixes.slice(0,SEO_RULES.ctr.limit),declining:lists.declining.slice(0,SEO_RULES.declining.limit),/** How many each of these lists has in all. */found:{quickWins:lists.quickWins.length,striking:lists.striking.length,ctrFixes:lists.ctrFixes.length,declining:lists.declining.length},rules:{note:advice.known.profile||advice.known.keywords?null:NO_RULES,leftOut:keywords.filter(k=>(seoChecks.quickWin(k)||seoChecks.striking(k))&&!fits(k)).length}},error:null};
  }catch{return {data:null,error:"Search Console detail tables are unavailable for these dates. Daily totals remain based on imported history. Check access or try again."};}
}
