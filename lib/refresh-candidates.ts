import 'server-only';
import {targetsForPage,targetWeight} from './target-keywords-math';
import type {Client} from './db';
import type {Range} from './dates';
import {seoForRange} from './range-details';
import {gscQuery} from './integrations/google';
import {seoChecks} from './opportunity-rules';
import {benchmarkCtr} from './ctr-benchmark';
import {clientPage} from './ctr-rewriter';
import {clientImpressionAnomaly} from './seo-anomaly-db';

export type RefreshQuery={query:string;clicks:number;impressions:number;position:number;ctr:number};
export type RefreshCandidate={page:string;clicks:number;prevClicks:number;impressions:number;ctr:number;position:number;score:number;reasons:string[];suggestions:string[];queries:RefreshQuery[];ctrFix:boolean};
const pct=(n:number)=>`${Math.round(n*10)/10}%`;
/** Evidence-only: every reason and suggestion below is derived from the supplied Search Console numbers. */
export async function refreshCandidates(c:Client,current:Range,previous:Range,limit=10):Promise<{items:RefreshCandidate[];error:string|null;notice?:string|null}>{
 if(!c.gscSiteUrl)return {items:[],error:'Connect Search Console to find pages that need a refresh.'};
 const anomaly=await clientImpressionAnomaly(c.id).catch(()=>null);
 const r=await seoForRange(c,current,previous);
 if(!r?.data)return {items:[],error:r?.error??'Search Console data is unavailable for these dates.'};
 const picked=r.data.pages.map(p=>{
  const reasons:string[]=[];let score=0;
  const decl=seoChecks.declining(p),ctr=!anomaly?.spike&&seoChecks.ctr(p,r?.data?.ctrCurve),striking=p.position>=8&&p.position<=20&&p.impressions>=30,quick=p.position>3&&p.position<8&&p.impressions>=100;
  if(decl){const lost=p.prevClicks-p.clicks;score+=lost*3;reasons.push(`Clicks fell from ${p.prevClicks} to ${p.clicks} (${Math.round((1-p.clicks/p.prevClicks)*100)}% down) versus the previous period.`);}
  if(ctr){const exp=benchmarkCtr(p.position,r.data.ctrCurve);score+=p.impressions*Math.max(0,exp-p.ctr)/100;reasons.push(`CTR is ${pct(p.ctr)} at average position ${p.position.toFixed(1)}; this site's non-brand searches at that position get about ${pct(exp)}.`);}
  if(striking){score+=p.impressions*0.05;reasons.push(`Average position ${p.position.toFixed(1)} with ${p.impressions} impressions: close enough to page one that stronger coverage could move it up.`);}
  if(quick){score+=p.impressions*0.03;reasons.push(`Position ${p.position.toFixed(1)} with ${p.impressions} impressions: a near-top ranking that fuller coverage could improve.`);}
  // A page that ranks for a target keyword counts more (main ×3, tracked ×1.5) and says so.
  const t=reasons.length?targetsForPage(p.page,r.data.targets??[])[0]:undefined;
  if(t){score*=targetWeight(t.main?'main':'tracked');reasons.unshift(`Ranks for ${t.main?'main':'target'} keyword “${t.keyword}”.`);}
  return {p,reasons,score,ctrFix:ctr,decl,striking};
 }).filter(x=>x.reasons.length).sort((a,b)=>b.score-a.score).slice(0,limit);
 let byPage=new Map<string,RefreshQuery[]>();
 if(picked.length){try{
  const rows=await gscQuery(c.gscSiteUrl,{startDate:current.start,endDate:current.end,dimensions:['page','query'],rowLimit:5000});
  for(const row of rows){const list=byPage.get(row.keys[0])??[];list.push({query:row.keys[1],clicks:row.clicks,impressions:row.impressions,position:row.position,ctr:row.ctr*100});byPage.set(row.keys[0],list);}
 }catch{byPage=new Map();}}
 const items=picked.flatMap(({p,reasons,score,ctrFix,decl,striking})=>{
  try{clientPage(c,p.page);}catch{return [];}
  return [candidate(p,reasons,score,ctrFix,decl,striking,byPage.get(p.page)??[])];
 });
 return {items,error:null,notice:anomaly?.spike?anomaly.note:null};
}
type PageRow={page:string;clicks:number;prevClicks:number;impressions:number;ctr:number;position:number};
function candidate(p:PageRow,reasons:string[],score:number,ctrFix:boolean,decl:boolean,striking:boolean,all:RefreshQuery[],keyword?:string):RefreshCandidate{
  const sorted=[...all].sort((a,b)=>b.impressions-a.impressions);
  const queries=sorted.slice(0,8);
  const kw=keyword?.trim().toLowerCase();
  if(kw&&!queries.some(q=>q.query.toLowerCase()===kw)){const hit=sorted.find(q=>q.query.toLowerCase()===kw);if(hit)queries.push(hit);}
  const suggestions:string[]=[];
  const reach=queries.filter(q=>q.position>8&&q.impressions>=10).slice(0,3);
  for(const q of reach)suggestions.push(`Add a section or FAQ that answers “${q.query}” directly (position ${q.position.toFixed(1)}, ${q.impressions} impressions).`);
  const strong=queries.filter(q=>q.position<=8&&q.impressions>=10).slice(0,2);
  for(const q of strong)suggestions.push(`Strengthen the opening and headings around “${q.query}”, where the page already ranks (position ${q.position.toFixed(1)}).`);
  if(ctrFix)suggestions.push('Rewrite the SEO title and meta description with the CTR Rewriter, using the search queries above.');
  if(decl)suggestions.push('Check dates, figures, offers and examples for anything outdated, and add what has changed since the page was written.');
  if(striking||decl)suggestions.push('Add internal links to this page from related pages, and link out from it to your most relevant pages.');
  if(!suggestions.length)suggestions.push('Review the page against the queries above and fill any questions it does not yet answer.');
  return {page:p.page,clicks:p.clicks,prevClicks:p.prevClicks,impressions:p.impressions,ctr:p.ctr,position:p.position,score,reasons,suggestions,queries,ctrFix};
}
/** Evidence for any one page on the client's site (flagged or not), e.g. from Rankings › Improve this page. */
export async function pageEvidence(c:Client,current:Range,previous:Range,page:string,keyword?:string):Promise<RefreshCandidate>{
 clientPage(c,page);
 if(!c.gscSiteUrl)throw new Error('Connect Search Console to analyse this page.');
 const anomaly=await clientImpressionAnomaly(c.id).catch(()=>null);
 const r=await seoForRange(c,current,previous);
 const p=r?.data?.pages.find(x=>x.page===page)??{page,clicks:0,prevClicks:0,impressions:0,ctr:0,position:0};
 const reasons:string[]=[];
 const decl=p.impressions>0&&seoChecks.declining(p),ctr=p.impressions>0&&!anomaly?.spike&&seoChecks.ctr(p,r?.data?.ctrCurve),striking=p.position>=8&&p.position<=20&&p.impressions>=30;
 if(decl)reasons.push(`Clicks fell from ${p.prevClicks} to ${p.clicks} versus the previous period.`);
 if(ctr)reasons.push(`CTR is ${pct(p.ctr)} at average position ${p.position.toFixed(1)}; this site's non-brand searches at that position get about ${pct(benchmarkCtr(p.position,r?.data?.ctrCurve))}.`);
 if(striking)reasons.push(`Average position ${p.position.toFixed(1)} with ${p.impressions} impressions: close to page one.`);
 let rows:RefreshQuery[]=[];
 try{rows=(await gscQuery(c.gscSiteUrl,{startDate:current.start,endDate:current.end,dimensions:['query'],rowLimit:250,dimensionFilterGroups:[{groupType:'and',filters:[{dimension:'page',operator:'equals',expression:page}]}]})).map(row=>({query:row.keys[0],clicks:row.clicks,impressions:row.impressions,position:row.position,ctr:row.ctr*100}));}catch{rows=[];}
 return candidate(p,reasons,0,ctr,decl,striking,rows,keyword);
}
