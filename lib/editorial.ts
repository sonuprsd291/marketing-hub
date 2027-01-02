import 'server-only';
import {learnedContext} from './ai-learning';
import {targetsFirst,targetLevel} from './target-keywords-math';
import {contentMatches} from './content-overlap';
import {publishedInventory} from './published-content';
import {assessTopics,checkArticle,assertArticleClear,type DuplicateReview} from './editorial-duplicates';
import {and,eq,inArray,lte,lt} from 'drizzle-orm';
import {db,clients,editorialEntries,editorialAutomations,siteConnections,type Client,type EditorialEntry,type SiteProvider} from './db';
import {aiJson,brandContext} from './ai';
import {seoForRange} from './range-details';
import {articleToHtml} from './article-html';
import {sendArticle} from './site-connections';
import {ARTICLE_MIN_CHARS,CONTENT_STANDARD,articleDraft,articleLength,articleOutput,articleQuality,unfilledMarkers,automationDue,internalUrls,localDay,monday,restrictLinks,shiftDay,scheduledInstant,editorialError} from './editorial-policy';
import {runCtrAutomation} from './ctr-automation';
import {gscQuery} from './integrations/google';
import {allowedIdeas,articleProblems} from './advice';
import {findCoverage,coveredQueries,type PageQuery} from './cannibalization';
import {z} from 'zod';
import {getSetting} from './settings';
import {autopilotKey,parseAutopilot} from './seo-autopilot-policy';
import {fetchSitemapUrls,rankLinkCandidates,tokens} from './sitemap';

export async function editorialEvidence(c:Client,now=new Date()){
 const end=shiftDay(localDay(now,'Asia/Kolkata'),-3),start=shiftDay(end,-27);
 const {data,error}=(c.gscSiteUrl?await seoForRange(c,{start,end},{start:shiftDay(start,-28),end:shiftDay(start,-1)}):null)??{data:null,error:'Search Console is not connected.'};
 const targets=data?.targets??[];
 // Target keyword searches first (main, then tracked), then by impressions.
 const queries=targetsFirst((data?.keywords??[]).slice().sort((a,b)=>b.impressions-a.impressions),q=>targetLevel(q.query,targets)).slice(0,35);
 const pages=(data?.pages??[]).slice(0,40);
 const urls=internalUrls([c.website,...pages.map(p=>p.page)].filter((v):v is string=>!!v),c.website??'');
 return {period:{start,end},fetchedAt:now.toISOString(),targets,queries,pages:pages.map(p=>({url:p.page,clicks:p.clicks,impressions:p.impressions})),urls,notice:error??null};
}
const topicsSchema=z.object({topics:z.array(z.object({title:z.string().min(5).max(180),keywords:z.array(z.string().min(1).max(100)).min(1).max(8),brief:z.string().min(20).max(2500),reason:z.string().min(10).max(1000),query:z.string().max(150).nullish()})).min(1).max(6)});
/** Page × query rows from Search Console for the evidence period; empty when not connected or the call fails. */
async function pageQueriesFor(c:Client,period:{start:string;end:string}):Promise<PageQuery[]>{
 if(!c.gscSiteUrl)return [];
 try{return (await gscQuery(c.gscSiteUrl,{startDate:period.start,endDate:period.end,dimensions:['page','query'],rowLimit:5000})).map(r=>({page:r.keys[0],query:r.keys[1],impressions:r.impressions,position:r.position,clicks:r.clicks}));}catch{return [];}
}
/** The existing page that already ranks for a topic's keywords (Search Console top 20, or a tracked keyword's page), or null. */
export async function topicCoverage(c:Client,keywords:string[]){
 const evidence=await editorialEvidence(c);
 return findCoverage(keywords,await pageQueriesFor(c,evidence.period),undefined,undefined,evidence.targets);
}
export type SkippedTopic={title:string;page:string;query:string;position:number|null};
export async function discoverEditorial(c:Client,weekStart:string,focus:string,count=3,occurrence?:string){
 const [evidence,inventory]=await Promise.all([editorialEvidence(c),publishedInventory(c)]);
 const pageQueries=await pageQueriesFor(c,evidence.period);
 const existing=await db.select({title:editorialEntries.title}).from(editorialEntries).where(eq(editorialEntries.clientId,c.id)).limit(200);
 // Ask for a few spares: ideas an existing page already ranks for are routed to that page, not written again.
 const ask=Math.min(6,count+3);
 const result=topicsSchema.parse(await aiJson('You are an SEO editorial strategist. Return JSON {topics:[{title,keywords:[\"keyword\"],brief,reason,query?}]}. Return exactly the requested count, best first; each brief and reason is 1–2 concise sentences. Propose original useful article topics matching the business goals and audience. Use actual supplied Search Console queries when relevant; query must exactly match a supplied query or be omitted. keywords[0] is the one search the article is for. Explain the evidence and business fit. Do not invent search volumes, competitor research or business claims. Use publishedTitles as context, not as a ban on related subjects. Suggest useful new angles for specific audiences, questions, use cases or buying stages. Avoid exact title repeats. Do NOT propose a topic whose main search is in alreadyRanking (an existing page already ranks on the first two pages; a new article would compete with it, so that page should be improved instead). Prefer gaps: real questions and subjects with no ranking page. Shared subject matter is welcome when the article answers a different search. When Search Console is missing, clearly state business-context suggestion in reason. Never claim keyword research was performed beyond supplied data.',JSON.stringify({business:brandContext(c),businessType:c.businessType,focus,weekStart,count:ask,existing:existing.slice(-60),publishedTitles:inventory.articles.slice(0,80).map(a=>a.title),alreadyRanking:coveredQueries(pageQueries),targetKeywords:evidence.targets.length?{main:evidence.targets.filter(t=>t.main).map(t=>({keyword:t.keyword,rankingPage:t.page})),other:evidence.targets.filter(t=>!t.main).slice(0,20).map(t=>({keyword:t.keyword,rankingPage:t.page})),rule:'These are the client\'s chosen target keywords; main ones matter most. Prefer topics that win them. When a target already has a rankingPage, do not propose an article for that same keyword: propose a supporting article on a related question that will link to that page.'}:undefined,search:{period:evidence.period,notice:evidence.notice,queries:evidence.queries.slice(0,20).map(q=>({query:q.query,clicks:q.clicks,impressions:q.impressions,position:Math.round(q.position*10)/10}))}}),1800,{timeoutMs:180000,jsonSchema:z.toJSONSchema(topicsSchema)}));
 // Hard check after the AI: a topic whose main search already has a ranking page is skipped (improve that page instead).
 const allowed=await allowedIdeas(c.id,result.topics.map(t=>({...t,type:'blog'})));
 const checked=allowed.map(topic=>({topic,coverage:findCoverage([topic.query??'',topic.keywords[0]??''].filter(Boolean),pageQueries,undefined,undefined,evidence.targets)}));
 const fresh=checked.filter(t=>!t.coverage).slice(0,count);
 const skipped:SkippedTopic[]=checked.filter(t=>t.coverage).map(t=>({title:t.topic.title,page:t.coverage!.page,query:t.coverage!.query,position:t.coverage!.position}));
 if(!fresh.length)return Object.assign([] as EditorialEntry[],{skipped});
 const duplicateReviews=await assessTopics(fresh.map(f=>f.topic),inventory);
 const known=new Map(evidence.queries.map(q=>[q.query,q]));
 const values=fresh.map(({topic},index)=>({clientId:c.id,title:topic.title,brief:topic.brief,keywords:topic.keywords,weekStart,status:'topic',occurrence:occurrence?`${occurrence}:${index}`:null,data:{duplicateReview:duplicateReviews[index],coverage:findCoverage(topic.keywords.slice(1),pageQueries,undefined,undefined,evidence.targets),source:'ai',reason:topic.reason,evidence:{period:evidence.period,fetchedAt:evidence.fetchedAt,notice:evidence.notice,...(topic.query&&known.has(topic.query)?{query:known.get(topic.query)}:{})},urls:evidence.urls}}));
 const rows=await db.insert(editorialEntries).values(values).onConflictDoNothing().returning();
 return Object.assign(rows,{skipped});
}
const ARTICLE_PROMPT=`You are a senior SEO, AEO (answer engine) and GEO (generative engine) content writer. Write the best possible article for the given topic as JSON: {title,seoTitle,metaDescription,slug,article,factsNeeded}. article is Markdown with no H1 (the website supplies the title). metaDescription 120-160 characters, specific and benefit-led; slug lowercase hyphenated. The title must contain the primary keyword and promise something specific (never start with Navigating, Unlocking or Understanding). If the input contains revise, return the same article rewritten to fix every listed problem while keeping what already works.\n\n${CONTENT_STANDARD}`;
export async function generateEditorial(id:string,clientId:string){
 const [entry]=await db.update(editorialEntries).set({status:'writing',error:null,updatedAt:new Date()}).where(and(eq(editorialEntries.id,id),eq(editorialEntries.clientId,clientId),inArray(editorialEntries.status,['topic','planned','review','error']))).returning();
 if(!entry)throw new Error('This article is already processing, scheduled or delivered. Refresh the page.');
 try{
 const c=await db.query.clients.findFirst({where:eq(clients.id,clientId)});if(!c)throw new Error('Client not found.');
 const {review,inventory}=await checkArticle(c,entry,entry.data.duplicateReview as DuplicateReview|undefined);
 await db.update(editorialEntries).set({data:{...entry.data,duplicateReview:review}}).where(eq(editorialEntries.id,id));
 assertArticleClear(review);
 const evidence=await editorialEvidence(c);
 const sitemapUrls=c.website?await fetchSitemapUrls(c.website,c.sitemapUrl).catch(()=>[] as string[]):[];
 const candidates=rankLinkCandidates([...sitemapUrls,...inventory.articles.map(a=>a.url)],c.website??'',[entry.title,...entry.keywords,entry.brief??''],30);
 evidence.urls=internalUrls([...candidates,...evidence.urls],c.website??'');
 const linkChoices=evidence.urls.map(url=>({url,about:tokens(decodeURIComponent(new URL(url).pathname)).join(' ')||'home'}));
 const target=articleLength(entry.data.length);
 const input={targetWords:target,business:brandContext(c)+(await learnedContext(c.id,"article")),businessType:c.businessType,title:entry.title,primaryKeyword:entry.keywords[0]??null,keywords:entry.keywords,brief:entry.brief,internalLinkChoices:linkChoices,evidence:entry.data.evidence};
 const began=Date.now();
 let result=articleDraft.parse(await aiJson(ARTICLE_PROMPT,JSON.stringify(input),7000,{timeoutMs:240000,jsonSchema:z.toJSONSchema(articleOutput)}));
 let quality=articleQuality(result.article,target),revised=false;
 // Up to three corrective passes while the draft is short, thin or generic: many models stop near 650 words however long the brief asks for. None starts once 110 seconds are used (to stay inside the cron time budget), unless the draft is too short to save at all.
 const unusable=()=>result.article.trim().length<ARTICLE_MIN_CHARS;
 for(let pass=0;pass<3&&quality.blocking&&(Date.now()-began<110000||(pass===0&&unusable()));pass++){
 try{
 const second=articleDraft.parse(await aiJson(ARTICLE_PROMPT,JSON.stringify({...input,revise:{problems:quality.problems,previousArticle:result.article}}),7000,{timeoutMs:150000,jsonSchema:z.toJSONSchema(articleOutput)}));
 const q2=articleQuality(second.article,target);
 if((unusable()&&second.article.trim().length>=ARTICLE_MIN_CHARS)||(q2.problems.length<=quality.problems.length&&q2.words>=quality.words)){const grew=q2.words>quality.words,better=q2.problems.length<quality.problems.length;result=second;quality=q2;revised=true;if(unusable()||(!grew&&!better))break;}else break;
 }catch{break;/* keep the last good draft; the checks below still show its problems */}
 }
 if(unusable())throw new Error('ARTICLE_TOO_SHORT');

 const article=restrictLinks(result.article,evidence.urls);
 const fullReview={...review,matches:[...new Map([...review.matches,...contentMatches(result.title,entry.keywords,article,inventory.articles)].map(m=>[m.url,m])).values()]};
 const [saved]=await db.update(editorialEntries).set({title:result.title,article,status:'review',error:null,data:{...entry.data,duplicateReview:fullReview,seoTitle:result.seoTitle,metaDescription:result.metaDescription,slug:result.slug,urls:evidence.urls,generatedAt:new Date().toISOString(),modelSource:'configured AI provider',factsNeeded:result.factsNeeded??[],quality:{problems:quality.problems,revised}},updatedAt:new Date()}).where(and(eq(editorialEntries.id,id),eq(editorialEntries.status,'writing'))).returning();
 if(!saved)throw new Error('Generation expired. Please retry.');
 return saved;
 }catch(e){await db.update(editorialEntries).set({status:'error',error:`${editorialError(e)} Your previous copy has been retained.`,updatedAt:new Date()}).where(and(eq(editorialEntries.id,id),eq(editorialEntries.status,'writing')));throw e;}
}
export async function validateEditorialDestination(clientId:string,provider:SiteProvider,blogId?:string|null){
 const conn=await db.query.siteConnections.findFirst({where:and(eq(siteConnections.clientId,clientId),eq(siteConnections.provider,provider))});
 if(!conn)throw new Error(`Connect ${provider} for this client first.`);
 if(provider==='shopify'){
 const blogs=conn.data.blogs as {id:string;title:string}[]|undefined;
 if(!blogId||!blogs?.some(b=>b.id===blogId))throw new Error('Select a blog from this client’s Shopify connection. Re-save the connection if the blog list has changed.');
 }
 return conn;
}
/** Atomic status claim: uncertain external writes are never retried automatically. */
export async function deliverEditorial(entry:EditorialEntry){
 if(!entry.provider)throw new Error('Choose a website destination.');
 await validateEditorialDestination(entry.clientId,entry.provider,entry.blogId);
 const c=await db.query.clients.findFirst({where:eq(clients.id,entry.clientId)});if(!c)throw new Error('Client not found.');
 const {review}=await checkArticle(c,entry,entry.data.duplicateReview as DuplicateReview|undefined,true);
 await db.update(editorialEntries).set({data:{...entry.data,duplicateReview:review}}).where(eq(editorialEntries.id,entry.id));
 assertArticleClear(review);
 const markers=unfilledMarkers(entry.article);
 if(markers.length){await db.update(editorialEntries).set({status:'needs_review',error:`${markers.length} fact${markers.length===1?'':'s'} still need checking (${markers.slice(0,3).join(' ')}). Fill or remove them in the article, then deliver again.`,updatedAt:new Date()}).where(and(eq(editorialEntries.id,entry.id),eq(editorialEntries.clientId,entry.clientId)));return false;}
 // The schedule sends this without anyone looking, so a rule the article breaks today stops it.
 const broken=(await articleProblems([entry])).get(entry.id);
 if(broken){await db.update(editorialEntries).set({status:'review',error:`Not sent: this breaks the client's rules. ${broken.slice(0,2).map(h=>h.text).join(' ')} Change the article, or approve it anyway from To approve.`,updatedAt:new Date()}).where(and(eq(editorialEntries.id,entry.id),eq(editorialEntries.clientId,entry.clientId)));return false;}
 const [claimed]=await db.update(editorialEntries).set({status:'delivering',updatedAt:new Date()}).where(and(eq(editorialEntries.id,entry.id),eq(editorialEntries.clientId,entry.clientId),eq(editorialEntries.status,'scheduled'))).returning();
 if(!claimed)return false;
 try{
 const result=await sendArticle(claimed.clientId,claimed.provider!,{title:claimed.title,html:articleToHtml(claimed.article),summary:String(claimed.data.metaDescription??''),seoTitle:String(claimed.data.seoTitle??''),metaDescription:String(claimed.data.metaDescription??''),slug:String(claimed.data.slug??''),tags:claimed.keywords,publish:claimed.data.autoPublish===true,blogId:claimed.blogId??undefined,brief:claimed.brief,duplicateReview:review});
 await db.update(editorialEntries).set({status:'delivered',error:null,data:{...claimed.data,remote:{...result,provider:claimed.provider,at:new Date().toISOString()}},updatedAt:new Date()}).where(eq(editorialEntries.id,claimed.id));
 return true;
 }catch{
 await db.update(editorialEntries).set({status:'needs_review',error:'Delivery could not be confirmed. Check the website for an existing draft before taking further action. Automatic retries are paused to prevent duplicate drafts.',updatedAt:new Date()}).where(eq(editorialEntries.id,claimed.id));
 return false;
 }
}
export async function runEditorial(now=new Date()){
 const started=Date.now();
 const expired=new Date(now.getTime()-15*60000);
 await db.update(editorialEntries).set({status:'error',error:'Generation was interrupted. Your previous copy is retained. Retry manually.',updatedAt:now}).where(and(eq(editorialEntries.status,'writing'),lt(editorialEntries.updatedAt,expired)));
 await db.update(editorialEntries).set({status:'needs_review',error:'Delivery was interrupted. Check the website for an existing draft. It will not be retried automatically.',updatedAt:now}).where(and(eq(editorialEntries.status,'delivering'),lt(editorialEntries.updatedAt,expired)));
 await db.update(editorialEntries).set({status:'error',error:'Topic discovery was interrupted. Retry manually.',updatedAt:now}).where(and(eq(editorialEntries.status,'discovering'),lt(editorialEntries.updatedAt,expired)));
 let generated=0,delivered=0;const errors:string[]=[];
 // A unique occurrence reserves one recurring run per client and local day.
 const configs=await db.select({config:editorialAutomations,client:clients}).from(editorialAutomations).innerJoin(clients,eq(clients.id,editorialAutomations.clientId)).where(and(eq(editorialAutomations.enabled,true),eq(clients.active,true)));
 let discoveries=0;
 for(const {config,client} of configs){
 if(discoveries>=1)break;
 const day=automationDue(now,config);if(!day)continue;
 const occurrence=`${client.id}:${day}`;
 try{
 // Reserve an occurrence before any slow AI request. A failed occurrence is visible, never silently repeated.
 const [reserved]=await db.insert(editorialEntries).values({clientId:client.id,title:'Scheduled topic discovery',weekStart:monday(day),status:'discovering',occurrence,data:{source:'automation'},updatedAt:now}).onConflictDoNothing().returning();
 if(!reserved)continue;discoveries++;
 try{
 const topics=await discoverEditorial(client,monday(day),config.focus,1,occurrence);
 const topic=topics[0];if(!topic)throw new Error(topics.skipped.length?'ALL_TOPICS_COVERED':'No topic generated.');
 await db.transaction(async tx=>{
 await tx.update(editorialEntries).set({title:topic.title,brief:topic.brief,keywords:topic.keywords,scheduledAt:scheduledInstant(day,config.time,config.timezone),provider:config.provider,blogId:config.blogId,data:{...topic.data,timezone:config.timezone,autoDeliver:config.deliver,autoPublish:config.deliver&&parseAutopilot(await getSetting(autopilotKey(client.id))).modes.articles.live},status:'planned',updatedAt:now}).where(eq(editorialEntries.id,reserved.id));
 await tx.delete(editorialEntries).where(eq(editorialEntries.id,topic.id));
 });
 }catch(e){await db.update(editorialEntries).set({status:'error',error:`Automatic topic discovery failed (${editorialError(e).slice(0,160)}). Add a topic manually or retry discovery.`,updatedAt:now}).where(eq(editorialEntries.id,reserved.id));throw e;}
 }catch{errors.push(`${client.name}: topic discovery failed`);}
 }
 // Keep the combined discovery + generation work within the cron route's 300-second budget.
 if(Date.now()-started>75000)return {status:errors.length?'partial' as const:'success' as const,message:`Topic discovery finished; due articles will continue on the next worker tick.${errors.length?' '+errors.join('; '):''}`};
 const due=await db.select({entry:editorialEntries}).from(editorialEntries).innerJoin(clients,eq(clients.id,editorialEntries.clientId)).where(and(eq(clients.active,true),inArray(editorialEntries.status,['planned','scheduled']),lte(editorialEntries.scheduledAt,now))).orderBy(editorialEntries.scheduledAt).limit(1);
 for(const {entry} of due){try{
 let current=entry;
 if(current.status==='planned'){
 current=await generateEditorial(entry.id,entry.clientId);generated++;
 if(current.data.autoDeliver===true){const [queued]=await db.update(editorialEntries).set({status:'scheduled',updatedAt:new Date()}).where(and(eq(editorialEntries.id,current.id),eq(editorialEntries.status,'review'))).returning();if(!queued)continue;current=queued;}
 }
 if(current.status==='scheduled'&&Date.now()-started<200000){
 const sent=await deliverEditorial(current);if(sent)delivered++;
 else {const state=await db.query.editorialEntries.findFirst({where:eq(editorialEntries.id,current.id)});if(state?.status==='needs_review')errors.push(`${current.title}: delivery needs review`);}
 }
 }catch(e){await db.update(editorialEntries).set({status:'error',error:editorialError(e),updatedAt:new Date()}).where(and(eq(editorialEntries.id,entry.id),inArray(editorialEntries.status,['planned','scheduled'])));errors.push(`${entry.title}: action failed; check the article queue`);}}
 let ctrMade=0;
 if(Date.now()-started<150000){try{const r=await runCtrAutomation(now);ctrMade=r.generated;errors.push(...r.errors);}catch{errors.push('CTR automation could not run');}}
 return {status:errors.length?'partial' as const:'success' as const,message:`${generated} articles generated, ${delivered} website drafts delivered, ${ctrMade} CTR suggestions created${errors.length?`. ${errors.join('; ')}`:''}`};
}
