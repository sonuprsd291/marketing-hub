import 'server-only';
import {pageKeywords} from './page-keywords';
import {targetChoices} from './page-keyword-rules';
import {adviceOf} from './advice';
import {plainUrl} from './spam-rules';
import {targetKeywords} from './target-keywords';
import {targetLevel,pageLevel} from './target-keywords-math';
import {proposeChange} from './onpage/changes';
import {advanceChanges} from './autopilot-advance';
import {safeFetch} from './safe-fetch';
import {and,eq,gte,lt} from 'drizzle-orm';
import {db,clients,contentIdeas,ctrAutomations,ctrAutoRuns,type Client} from './db';
import {automationDue,editorialError,localDay,shiftDay} from './editorial-policy';
import {seoForRange} from './range-details';
import {seoChecks} from './opportunity-rules';
import {clientImpressionAnomaly} from './seo-anomaly-db';
import {clientPage,ctrEvidence,pageKeywordOptions,writeCtrVariants} from './ctr-rewriter';
import {completedCtrPages,titleGuard} from './ctr-done';
import {pageKey,pickTarget,TITLE_COOLDOWN_DAYS} from './ctr-helpers';
import {clientBrandTerms,isBranded} from './seo-insights-math';

const decode=(v:string)=>v.replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#0?39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/\s+/g,' ').trim();
/** Reads the public page's current title, description and visible text. Same-client HTTPS pages only. */
export async function readPageSnippet(c:Pick<Client,'website'|'gscSiteUrl'>,page:string){
 const url=clientPage(c,page);
 const res=await safeFetch(url,{signal:AbortSignal.timeout(15000),headers:{'user-agent':'MarketingHubCTR/1.0'}});
 if(!res.ok)throw new Error('PAGE_UNREADABLE');
 clientPage(c,res.url);
 const html=(await res.text()).slice(0,400000);
 const title=decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]??'');
 const description=decode(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["']/i.exec(html)?.[1]??/<meta[^>]+content=["']([^"']*)["'][^>]*name=["']description["']/i.exec(html)?.[1]??'');
 const text=decode(html.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi,' ').replace(/<[^>]+>/g,' ')).slice(0,1800);
 if(title.length<5||text.length<80)throw new Error('PAGE_UNREADABLE');
 return {url,title:title.slice(0,200),description:description.slice(0,1000),text};
}
/** Pages ranking for a main keyword first, then other target keywords (stable sort keeps the impressions order inside each). */
const PRI:Record<string,number>={main:0,tracked:1,none:2};
export async function ctrCandidates(c:Client,now:Date){
 const end=shiftDay(localDay(now,'Asia/Kolkata'),-3),start=shiftDay(end,-27);
 const r=await seoForRange(c,{start,end},{start:shiftDay(start,-28),end:shiftDay(start,-1)});
 const since=new Date(now.getTime()-TITLE_COOLDOWN_DAYS*86400000);
 const [done,guard]=await Promise.all([completedCtrPages(c.id),titleGuard(c.id,now)]);
 const [runs,ideas]=await Promise.all([db.select({page:ctrAutoRuns.page}).from(ctrAutoRuns).where(and(eq(ctrAutoRuns.clientId,c.id),gte(ctrAutoRuns.createdAt,since))),db.select({data:contentIdeas.data}).from(contentIdeas).where(and(eq(contentIdeas.clientId,c.id),eq(contentIdeas.type,'ctr_rewrite'),gte(contentIdeas.createdAt,since)))]);
 const skip=new Set([...runs.map(x=>x.page),...ideas.map(x=>String(x.data.page??''))]);
 return {period:{start,end},pages:((await clientImpressionAnomaly(c.id).catch(()=>null))?.spike?[]:(r?.data?.pages??[])).filter(p=>seoChecks.ctr(p,r?.data?.ctrCurve)).sort((a,b)=>b.impressions-a.impressions).map(p=>p.page).sort((a,b)=>PRI[pageLevel(a,r?.data?.targets??[])??'none']-PRI[pageLevel(b,r?.data?.targets??[])??'none']).filter(p=>{try{return !skip.has(clientPage(c,p))&&!done.has(pageKey(p))&&!guard.recent.has(pageKey(p));}catch{return false;}})};
}
/** One page per worker tick keeps each tick inside the cron time budget. Never applies anything to a website. */
export async function runCtrAutomation(now=new Date()){
 await db.update(ctrAutoRuns).set({status:'error',error:'Generation was interrupted. It will not retry automatically.'}).where(and(eq(ctrAutoRuns.status,'running'),lt(ctrAutoRuns.createdAt,new Date(now.getTime()-15*60000))));
 const configs=await db.select({config:ctrAutomations,client:clients}).from(ctrAutomations).innerJoin(clients,eq(clients.id,ctrAutomations.clientId)).where(and(eq(ctrAutomations.enabled,true),eq(clients.active,true)));
 for(const {config,client} of configs){
  const day=automationDue(now,config);if(!day||!client.gscSiteUrl||!client.website)continue;
  const used=await db.select({id:ctrAutoRuns.id}).from(ctrAutoRuns).where(and(eq(ctrAutoRuns.clientId,client.id),eq(ctrAutoRuns.runDay,day)));
  if(used.length>=config.pagesPerRun)continue;
  const {pages,period}=await ctrCandidates(client,now).catch(()=>({pages:[] as string[],period:null}));
  for(const page of pages.slice(0,6)){
   const [run]=await db.insert(ctrAutoRuns).values({clientId:client.id,page,runDay:day}).onConflictDoNothing().returning();
   if(!run)continue;
   try{
    const snap=await readPageSnippet(client,page);
    const evidence=await ctrEvidence(client,snap.url,period!);
    const options=await pageKeywordOptions(client,snap.url,period!);
    // Never target a query another page of the site already owns; fall back to page-level queries only when Search Console options are unavailable.
    // Never target a brand search or one with little demand: the title is for what new customers search.
    const terms=clientBrandTerms(client),branded=(q:string)=>terms.length>0&&isBranded(q,terms);
    const targets=await targetKeywords(client.id),level=(q:string)=>targetLevel(q,targets);
    const advice=await adviceOf(client.id),fits=(q:{query:string})=>{if(advice.keyword(q.query))return false;const own=advice.pageFor(q.query);return !own||plainUrl(own)===plainUrl(snap.url);};
    const own=(await pageKeywords(client.id,advice))(snap.url);
    // The page's own main keyword from the Keyword Review wins, also when it is only suggested and no other page ranks better for it.
    const start=targetChoices(options,own,q=>fits({query:q})&&q.length<=50?null:'not for this page').options.find(o=>o.own&&(o.own==='main'||!o.elsewhere)&&!branded(o.query))?.query;
    const target=start??(options.length?pickTarget(options.filter(fits),branded,level):pickTarget(evidence.queries.filter(fits).map(q=>({...q,elsewhere:null})),branded,level));
    if(!target)throw new Error('NO_TARGET_KEYWORD');
    const keywords=[target,...evidence.queries.slice(0,8).map(q=>q.query).filter(q=>q!==target&&!branded(q)&&!advice.keyword(q))];
    const brief=`Improve this page's search snippet. Use only these facts from the live page. Visible text excerpt: ${snap.text}`;
    const result=await writeCtrVariants(client,{page:snap.url,title:snap.title,description:snap.description,keywords:keywords.join(', '),brief,targetKeyword:target},period!);
    const [idea]=await db.insert(contentIdeas).values({clientId:client.id,type:'ctr_rewrite',title:snap.title,brief,keywords,status:'new',data:{channel:'seo',kind:'ctr_rewrite',page:result.page,currentTitle:snap.title,currentDescription:snap.description,evidence:result.evidence,variants:result.variants,targetKeyword:result.targetKeyword,targetElsewhere:result.targetElsewhere,avoid:result.avoid,automation:true,runDay:day,generatedAt:new Date().toISOString()}}).returning();
    await db.update(ctrAutoRuns).set({status:'done',ideaId:idea.id}).where(eq(ctrAutoRuns.id,run.id));
    // The first option is the clear keyword-led one: it goes straight to Approvals; the other two stay in the CTR Rewriter.
    const best=result.variants[0];
    if(best){
     const reason=`CTR Rewriter (automatic): option 1 of 3, target keyword “${result.targetKeyword}”. ${best.reason}`.slice(0,900);
     let sent=0;const made=[];
     for(const [field,value] of [['title',best.title],['meta',best.description]] as const){try{made.push(await proposeChange({clientId:client.id,url:result.page,field,after:value,reason,source:'ctr',sourceId:idea.id}));sent++;}catch{}}
     // Autopilot switches: leave in To approve, approve and hold, or send live.
     await advanceChanges(client,'ctr',made).catch(()=>{});
     if(sent)await db.update(contentIdeas).set({status:'approved',data:{...idea.data,selected:{title:best.title,description:best.description,index:0,reviewedAt:new Date().toISOString(),auto:true},sentToApprovalsAt:new Date().toISOString()}}).where(eq(contentIdeas.id,idea.id));
    }
    return {generated:1,errors:[] as string[]};
   }catch(e){
    const known:Record<string,string>={PAGE_UNREADABLE:'The page could not be read. Skipped.',CTR_BREAKS_RULES:'Every title the AI wrote broke this client\'s own rules. Skipped.',NO_TARGET_KEYWORD:'No non-brand search with at least 20 impressions belongs only to this page and fits the client\'s rules, so no safe target keyword was found. Choose one manually in the CTR Rewriter. Skipped.',CTR_KEYWORD_MISSING:'The AI could not work the target keyword into every title. Skipped.'};
    const msg=e instanceof Error&&known[e.message]?known[e.message]:editorialError(e).replace('Topic discovery could not finish.','CTR suggestions could not be created.');
    await db.update(ctrAutoRuns).set({status:'error',error:msg}).where(eq(ctrAutoRuns.id,run.id));
    return {generated:0,errors:[`${client.name}: ${msg}`]};
   }
  }
 }
 return {generated:0,errors:[] as string[]};
}
