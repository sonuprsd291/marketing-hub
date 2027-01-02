import 'server-only';
import {targetWeight} from './target-keywords-math';
import {declineCause,pageTarget,refreshSuggestions,siteSearches,type RefreshQuery,type SiteSearches} from './refresh-rules';
import {clientBrandTerms} from './seo-insights-math';
import type {Client} from './db';
import type {Range} from './dates';
import {seoForRange} from './range-details';
import type {FairDates} from './seo-number-rules';
import {gscQuery} from './integrations/google';
import {adviceOf} from './advice';
import {phraseOwners} from './phrase-owners';
import {ownedHere,ownerLookup,type PhraseOwner} from './page-advice-rules';
import {canJudge,seoChecks} from './opportunity-rules';
import {pushGoal} from './seo-queue-rules';
import {refreshWhy,type RefreshWhy} from './refresh-list-rules';
import {benchmarkCtr,lowRateText,type SiteRates} from './ctr-benchmark';
import {num} from './format';
import {clientPage} from './ctr-rewriter';
import {clientImpressionAnomaly} from './seo-anomaly-db';
import {frozenPages} from './seo-safe';
import {pageKeyOf} from './seo-safe-rules';

export type {RefreshQuery} from './refresh-rules';
export type RefreshCandidate={page:string;clicks:number;/** Null when Google has nothing for the period before. */prevClicks:number|null;impressions:number;ctr:number;position:number;score:number;reasons:string[];suggestions:string[];queries:RefreshQuery[];/** Every search the page shows for, also ones the client leaves out. */seen?:(RefreshQuery&{excluded?:boolean})[];/** Searches the keyword map gives to another page. */linkTo?:{phrase:string;page:string}[];ctrFix:boolean;/** It lost clicks on its own, not with the rest of the site. */ownFall:boolean;/** The main reason it is listed. */why:RefreshWhy;/** It is clicked less than usual at its position, in a sentence. */lowRate?:string;/** The keyword this page holds. */target?:{main:boolean;keyword:string}};
type PageRow={page:string;clicks:number;prevClicks:number;impressions:number;ctr:number;position:number};
const siteTotals=(pages:PageRow[])=>pages.reduce((a,p)=>({clicks:a.clicks+p.clicks,prevClicks:a.prevClicks+p.prevClicks}),{clicks:0,prevClicks:0});
function declineReason(p:PageRow,site:{clicks:number;prevClicks:number}){
 const cause=declineCause(p,site),base=`Clicks fell from ${num(p.prevClicks)} to ${num(p.clicks)} (${Math.round((1-p.clicks/p.prevClicks)*100)}% down) versus the previous period`;
 return {siteWide:cause.siteWide,text:cause.siteWide?`${base}, but the rest of the site fell ${Math.abs(cause.restChange??0)}% too.`:`${base}.`};
}
/** Evidence-only: every reason and suggestion below is derived from the supplied Search Console numbers. */
export async function refreshCandidates(c:Client,current:Range,previous:Range,limit=10,/** Pages a person dismissed. */skip?:Set<string>):Promise<{items:RefreshCandidate[];error:string|null;notice?:string|null;/** Pages that match a check, dismissed ones left out: `items` holds the most valuable of them. */total?:number;/** Matching pages left out because a person dismissed them. */dismissed?:number;/** Matching pages left out because they changed in the last four weeks. */resting?:number;/** Google has no page of this site for these dates: then an empty list does not mean every page is fine. */noData?:boolean;/** The days the figures are for: Google sends the last ones late. */dates?:FairDates;/** Pages with enough data to be judged at all. */judged?:number}>{
 if(!c.gscSiteUrl)return {items:[],error:'Connect Search Console to find pages that need a refresh.'};
 const anomaly=await clientImpressionAnomaly(c.id).catch(()=>null);
 const r=await seoForRange(c,current,previous);
 if(!r?.data)return {items:[],error:r?.error??'Search Console data is unavailable for these dates.'};
 const site=siteTotals(r.data.pages);
 // Pages changed in the last four weeks wait until their result can be read.
 const frozen=await frozenPages(c.id).catch(()=>new Map<string,unknown>());
 const own=(page:string)=>{try{clientPage(c,page);return true;}catch{return false;}};
 const matching=r.data.pages.filter(p=>own(p.page)).map(p=>{
  const reasons:string[]=[];let score=0,siteWide=false,lowRate:string|undefined;
  const decl=seoChecks.declining(p),ctr=!anomaly?.spike&&seoChecks.ctr(p,r.data.rates),striking=p.position>=8&&p.position<=20&&p.impressions>=30,quick=p.position>3&&p.position<8&&p.impressions>=100;
  // A drop the whole site shares (season, Google update) is noted but weighs little: rewriting this page will not fix it.
  if(decl){const d=declineReason(p,site);siteWide=d.siteWide;score+=(p.prevClicks-p.clicks)*(siteWide?0.5:3);reasons.push(d.text);}
  if(ctr){const exp=benchmarkCtr(p.position,r.data.rates,p.page);score+=p.impressions*Math.max(0,exp-p.ctr)/100;reasons.push(lowRate=lowRateText(p,exp));}
  if(striking){score+=p.impressions*0.05;reasons.push(`Shown ${num(p.impressions)} times at average position ${p.position.toFixed(1)}: answering its searches better could move it ${pushGoal(p.position)}.`);}
  if(quick){score+=p.impressions*0.03;reasons.push(`Shown ${num(p.impressions)} times at average position ${p.position.toFixed(1)}: just below the top three, where most clicks go.`);}
  return {p,reasons,score,ctrFix:ctr,lowRate,decl,siteWide,striking,quick};
 }).filter(x=>x.reasons.length);
 const rested=matching.filter(x=>!frozen.has(pageKeyOf(x.p.page))),flagged=rested.filter(x=>!skip?.has(x.p.page));
 let byPage=new Map<string,Seen[]>(),best:SiteSearches|undefined;
 if(flagged.length){try{
  const {current:now}=r.data.dates,rows=await gscQuery(c.gscSiteUrl,{startDate:now.start,endDate:now.end,dimensions:['page','query'],rowLimit:5000});
  const advice=await adviceOf(c.id);
  for(const row of rows){const list=byPage.get(row.keys[0])??[];list.push({query:row.keys[1],clicks:row.clicks,impressions:row.impressions,position:row.position,ctr:row.ctr*100,...(advice.keyword(row.keys[1])?{excluded:true}:{})});byPage.set(row.keys[0],list);}
  best=siteSearches(rows.map(row=>({page:row.keys[0],query:row.keys[1],impressions:row.impressions,position:row.position})));
 }catch{byPage=new Map();}}
 // A page that holds a target keyword (as its ranking page, or by its own searches) counts more (main ×3, tracked ×1.5) and says so.
 const picked=flagged.map(x=>{
  const t=pageTarget(x.p.page,r.data?.targets??[],kept(byPage.get(x.p.page)??[]),best);
  return t?{...x,target:t,score:x.score*targetWeight(t.main?'main':'tracked'),reasons:[`Ranks for ${t.main?'main':'target'} keyword “${t.keyword}”.`,...x.reasons]}:{...x,target:undefined};
 }).sort((a,b)=>b.score-a.score).slice(0,limit);
 const brand=clientBrandTerms(c),owners=picked.length?(await phraseOwners(c.id).catch(()=>({owners:[]}))).owners:[];
 const items=picked.map(({p,reasons,score,lowRate,target,ctrFix,decl,siteWide,striking,quick})=>({...candidate(p,reasons,score,{ctrFix,decl,siteWide,striking,quick,brand,best,owners,hasPrevious:r.data.hasPrevious},byPage.get(p.page)??[]),lowRate,target}));
 return {items,total:flagged.length,dismissed:rested.length-flagged.length,resting:matching.length-rested.length,error:null,notice:anomaly?.spike?anomaly.note:null,noData:!r.data.pages.length,dates:r.data.dates,judged:canJudge.refresh(r.data.pages)};
}
type Flags={ctrFix:boolean;decl:boolean;siteWide:boolean;striking:boolean;quick:boolean;hasPrevious:boolean;brand:string[];best?:SiteSearches;owners?:PhraseOwner[]};
type Seen=RefreshQuery&{excluded?:boolean};
const kept=(rows:Seen[])=>rows.filter(q=>!q.excluded);
function candidate(p:PageRow,reasons:string[],score:number,f:Flags,all:Seen[],keyword?:string):RefreshCandidate{
  const sorted=[...all].sort((a,b)=>b.impressions-a.impressions);
  const owner=ownerLookup(f.owners??[],p.page),usable=kept(sorted),queries:RefreshQuery[]=usable.slice(0,8);
  const kw=keyword?.trim().toLowerCase();
  if(kw&&!queries.some(q=>q.query.toLowerCase()===kw)){const hit=sorted.find(q=>q.query.toLowerCase()===kw);if(hit)queries.push(hit);}
  const suggestions=refreshSuggestions({page:p.page,queries,best:f.best,brand:f.brand,ctrFix:f.ctrFix,decl:f.decl,siteWide:f.siteWide,striking:f.striking,owner,mine:ownedHere(f.owners??[],p.page)});
  const linkTo=usable.slice(0,25).flatMap(q=>{const to=owner(q.query);return to?[{phrase:q.query,page:to}]:[];}).filter((x,i,l)=>l.findIndex(y=>y.page===x.page)===i).slice(0,3);
  return {page:p.page,clicks:p.clicks,prevClicks:f.hasPrevious?p.prevClicks:null,impressions:p.impressions,ctr:p.ctr,position:p.position,score,reasons,suggestions,queries,seen:sorted.slice(0,15),linkTo,ctrFix:f.ctrFix,ownFall:f.decl&&!f.siteWide,why:refreshWhy(f)};
}
/** Evidence for any one page on the client's site (flagged or not), e.g. from Rankings › Improve this page. */
export async function pageEvidence(c:Client,current:Range,previous:Range,page:string,keyword?:string):Promise<RefreshCandidate&{/** The click rate to expect at its position. */expected:number;rates:SiteRates;dates:FairDates}>{
 clientPage(c,page);
 if(!c.gscSiteUrl)throw new Error('Connect Search Console to analyse this page.');
 const anomaly=await clientImpressionAnomaly(c.id).catch(()=>null);
 const r=await seoForRange(c,current,previous);
 // Unread is not 0 clicks: without Google's answer there is no evidence to show or to give the AI.
 if(!r?.data)throw new Error(r?.error??'Search Console data is unavailable for these dates.');
 // The list holds pages shown in this period, so for one that wasn't the clicks before are not known here.
 // Typed without its last slash, or with www, it is still the page Google lists.
 const listed=r.data.pages.find(x=>x.page===page)??r.data.pages.find(x=>pageKeyOf(x.page)===pageKeyOf(page)),p=listed??{page,clicks:0,prevClicks:0,impressions:0,ctr:0,position:0};
 const reasons:string[]=[];let siteWide=false;
 const decl=p.impressions>0&&seoChecks.declining(p),ctr=p.impressions>0&&!anomaly?.spike&&seoChecks.ctr(p,r.data.rates),striking=p.position>=8&&p.position<=20&&p.impressions>=30,quick=p.position>3&&p.position<8&&p.impressions>=100;
 if(decl){const d=declineReason(p,siteTotals(r.data.pages));siteWide=d.siteWide;reasons.push(d.text);}
 if(ctr)reasons.push(lowRateText(p,benchmarkCtr(p.position,r.data.rates,p.page)));
 if(striking)reasons.push(`Shown ${num(p.impressions)} times at average position ${p.position.toFixed(1)}: the next goal is to get it ${pushGoal(p.position)}.`);
 let rows:Seen[]=[];
 const [advice,{owners}]=await Promise.all([adviceOf(c.id),phraseOwners(c.id).catch(()=>({owners:[]}))]);
 const {current:now}=r.data.dates;
 try{rows=(await gscQuery(c.gscSiteUrl,{startDate:now.start,endDate:now.end,dimensions:['query'],rowLimit:250,dimensionFilterGroups:[{groupType:'and',filters:[{dimension:'page',operator:'equals',expression:p.page}]}]})).map(row=>({query:row.keys[0],clicks:row.clicks,impressions:row.impressions,position:row.position,ctr:row.ctr*100,...(advice.keyword(row.keys[0])?{excluded:true}:{})}));}catch{rows=[];}
 // Which of its searches another page ranks clearly better for, so they are linked to, not added here.
 let best:SiteSearches|undefined;
 if(rows.some(q=>q.impressions>=10)){try{best=siteSearches((await gscQuery(c.gscSiteUrl,{startDate:now.start,endDate:now.end,dimensions:['page','query'],rowLimit:5000})).map(row=>({page:row.keys[0],query:row.keys[1],impressions:row.impressions,position:row.position})));}catch{best=undefined;}}
 return {...candidate(p,reasons,0,{ctrFix:ctr,decl,siteWide,striking,quick,hasPrevious:!!listed&&r.data.hasPrevious,brand:clientBrandTerms(c),best,owners},rows,keyword),expected:benchmarkCtr(p.position,r.data.rates,p.page),rates:r.data.rates,dates:r.data.dates};
}
