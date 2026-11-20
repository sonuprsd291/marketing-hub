import 'server-only';
import {contentMatches} from './content-overlap';
import {publishedInventory} from './published-content';
import {assessTopics,checkArticle,assertArticleClear,type DuplicateReview} from './editorial-duplicates';
import {and,eq,inArray,lte,lt} from 'drizzle-orm';
import {db,clients,editorialEntries,editorialAutomations,siteConnections,type Client,type EditorialEntry,type SiteProvider} from './db';
import {aiJson,brandContext} from './ai';
import {seoForRange} from './range-details';
import {articleToHtml} from './article-html';
import {sendArticle} from './site-connections';
import {articleOutput,automationDue,internalUrls,localDay,monday,restrictLinks,shiftDay,scheduledInstant,editorialError} from './editorial-policy';
import {runCtrAutomation} from './ctr-automation';
import {gscQuery} from './integrations/google';
import {findCoverage,coveredQueries,type PageQuery} from './cannibalization';
import {z} from 'zod';
import {fetchSitemapUrls,rankLinkCandidates,tokens} from './sitemap';

export async function editorialEvidence(c:Client,now=new Date()){
 const end=shiftDay(localDay(now,'Asia/Kolkata'),-3),start=shiftDay(end,-27);
 const {data,error}=(c.gscSiteUrl?await seoForRange(c,{start,end},{start:shiftDay(start,-28),end:shiftDay(start,-1)}):null)??{data:null,error:'Search Console is not connected.'};
 const queries=(data?.keywords??[]).slice().sort((a,b)=>b.impressions-a.impressions).slice(0,35);
 const pages=(data?.pages??[]).slice(0,40);
 const urls=internalUrls([c.website,...pages.map(p=>p.page)].filter((v):v is string=>!!v),c.website??'');
 return {period:{start,end},fetchedAt:now.toISOString(),queries,pages:pages.map(p=>({url:p.page,clicks:p.clicks,impressions:p.impressions})),urls,notice:error??null};
}
const topicsSchema=z.object({topics:z.array(z.object({title:z.string().min(5).max(180),keywords:z.array(z.string().min(1).max(100)).min(1).max(8),brief:z.string().min(20).max(2500),reason:z.string().min(10).max(1000),query:z.string().max(150).nullish()})).min(1).max(6)});
export async function discoverEditorial(c:Client,weekStart:string,focus:string,count=3,occurrence?:string){
 const [evidence,inventory]=await Promise.all([editorialEvidence(c),publishedInventory(c)]);
 let pageQueries:PageQuery[]=[];
 if(c.gscSiteUrl){try{pageQueries=(await gscQuery(c.gscSiteUrl,{startDate:evidence.period.start,endDate:evidence.period.end,dimensions:['page','query'],rowLimit:5000})).map(r=>({page:r.keys[0],query:r.keys[1],impressions:r.impressions,position:r.position,clicks:r.clicks}));}catch{pageQueries=[];}}
 const existing=await db.select({title:editorialEntries.title}).from(editorialEntries).where(eq(editorialEntries.clientId,c.id)).limit(200);
 const result=topicsSchema.parse(await aiJson('You are an SEO editorial strategist. Return JSON {topics:[{title,keywords:[\"keyword\"],brief,reason,query?}]}. Return exactly the requested count; each brief and reason is 1–2 concise sentences. Propose original useful article topics matching the business goals and audience. Use actual supplied Search Console queries when relevant; query must exactly match a supplied query or be omitted. Explain the evidence and business fit. Do not invent search volumes, competitor research or business claims. Use publishedTitles as context, not as a ban on related subjects. Suggest useful new angles for specific audiences, questions, use cases or buying stages. Avoid exact title repeats. Do NOT propose a topic whose target query is in alreadyRankingTop10 (an existing page already ranks there; a new article would compete with it). Prefer gaps: queries with position above 10, or subjects with no ranking page. Shared keywords and subject matter are welcome when the article adds distinct value. When Search Console is missing, clearly state business-context suggestion in reason. Never claim keyword research was performed beyond supplied data.',JSON.stringify({business:brandContext(c),businessType:c.businessType,focus,weekStart,count,existing:existing.slice(-60),publishedTitles:inventory.articles.slice(0,80).map(a=>a.title),alreadyRankingTop10:coveredQueries(pageQueries),search:{period:evidence.period,notice:evidence.notice,queries:evidence.queries.slice(0,20).map(q=>({query:q.query,clicks:q.clicks,impressions:q.impressions,position:Math.round(q.position*10)/10}))}}),1400,{timeoutMs:180000,jsonSchema:z.toJSONSchema(topicsSchema)}));
 const duplicateReviews=await assessTopics(result.topics.slice(0,count),inventory);
 const known=new Map(evidence.queries.map(q=>[q.query,q]));
 const values=result.topics.slice(0,count).map((topic,index)=>({clientId:c.id,title:topic.title,brief:topic.brief,keywords:topic.keywords,weekStart,status:'topic',occurrence:occurrence?`${occurrence}:${index}`:null,data:{duplicateReview:duplicateReviews[index],coverage:findCoverage([topic.query??'',...topic.keywords].filter(Boolean),pageQueries),source:'ai',reason:topic.reason,evidence:{period:evidence.period,fetchedAt:evidence.fetchedAt,notice:evidence.notice,...(topic.query&&known.has(topic.query)?{query:known.get(topic.query)}:{})},urls:evidence.urls}}));
 return db.insert(editorialEntries).values(values).onConflictDoNothing().returning();
}
const ARTICLE_PROMPT=`You are a senior SEO, AEO (answer engine) and GEO (generative engine) content writer. Write the best possible article for the given topic as JSON: {title,seoTitle,metaDescription,slug,article}. article is Markdown.

GOAL: fully satisfy the searcher. After reading, nobody should need another page: cover every sub-question a person (and an AI assistant) expects for this topic, concisely but in real detail. Every paragraph must add value; no filler, no generic padding, no keyword stuffing.

STRUCTURE (article body, no H1; the website supplies the title):
1. Opening direct answer: 2-3 sentences (40-60 words) that answer the main query immediately, with the primary keyword. Then "Key takeaways" as 3-5 bullet points.
2. 5-8 H2 sections. Headings must be specific and meaningful, naming the actual subject, question or outcome (for example "How much does white label packaged water cost per bottle?" not "Pricing"). NEVER use generic headings such as Introduction, Overview, Conclusion, Final thoughts, Benefits, Tips, Understanding X, Everything you need to know. Use question-style headings where people really ask them. Use H3 for sub-points.
3. Begin each section with a one or two sentence answer to its heading, then support it with detail.
4. Make the content rich: use bullet or numbered lists for features, steps and criteria; include at least one Markdown table (comparison, options, specs, checklist or cost factors) with a clear header row; use short paragraphs; bold key terms sparingly. Add a step-by-step list where the topic involves a process.
5. Include a "Frequently asked questions" H2 with 4-6 real questions people ask (People Also Ask style), each as an H3 question followed by a direct 40-70 word answer.
6. End with a specific, business-appropriate next step (a CTA section with a meaningful heading), not a generic conclusion.

AEO/GEO: state facts plainly and self-contained so each passage can be quoted on its own; define key terms the first time; use consistent entity names (brand, product, place); prefer concrete specifics (numbers, ranges, steps, criteria) over vague claims; mention the business naturally where relevant.

TRUTH: use only verified facts from the brief and business profile; general, widely-known information is fine. Mark anything uncertain [VERIFY]. Never invent certifications, prices, statistics, studies, customer stories, dates, awards or results. Search Console data shows audience interest, not proof of product claims.

INTERNAL LINKS: from internalLinkChoices pick 4-6 pages that are genuinely relevant and link to them with descriptive, natural keyword anchor text (2-5 words describing the destination, never "click here" or the bare URL), placed in the sentence where the reader would want that page. Use each URL at most once, spread across sections, not in the first sentence or in headings. Use the exact URL given. Never invent URLs; link fewer if few are relevant. No images, raw HTML or external links.

LENGTH: 1400-2000 words, as long as needed to be complete and no longer. seoTitle 50-60 characters with the primary keyword near the start; metaDescription 120-160 characters, specific and benefit-led; slug lowercase hyphenated.`;
export async function generateEditorial(id:string,clientId:string){
 const [entry]=await db.update(editorialEntries).set({status:'writing',error:null,updatedAt:new Date()}).where(and(eq(editorialEntries.id,id),eq(editorialEntries.clientId,clientId),inArray(editorialEntries.status,['topic','planned','review','error']))).returning();
 if(!entry)throw new Error('This article is already processing, scheduled or delivered. Refresh the page.');
 try{
 const c=await db.query.clients.findFirst({where:eq(clients.id,clientId)});if(!c)throw new Error('Client not found.');
 const {review,inventory}=await checkArticle(c,entry,entry.data.duplicateReview as DuplicateReview|undefined);
 await db.update(editorialEntries).set({data:{...entry.data,duplicateReview:review}}).where(eq(editorialEntries.id,id));
 assertArticleClear(review);
 const evidence=await editorialEvidence(c);
 const sitemapUrls=c.website?await fetchSitemapUrls(c.website).catch(()=>[] as string[]):[];
 const candidates=rankLinkCandidates([...sitemapUrls,...inventory.articles.map(a=>a.url)],c.website??'',[entry.title,...entry.keywords,entry.brief??''],30);
 evidence.urls=internalUrls([...candidates,...evidence.urls],c.website??'');
 const linkChoices=evidence.urls.map(url=>({url,about:tokens(decodeURIComponent(new URL(url).pathname)).join(' ')||'home'}));
 const result=articleOutput.parse(await aiJson(ARTICLE_PROMPT,JSON.stringify({business:brandContext(c),businessType:c.businessType,title:entry.title,keywords:entry.keywords,brief:entry.brief,internalLinkChoices:linkChoices,evidence:entry.data.evidence}),7000,{timeoutMs:240000,jsonSchema:z.toJSONSchema(articleOutput)}));
 const article=restrictLinks(result.article,evidence.urls);
 const fullReview={...review,matches:[...new Map([...review.matches,...contentMatches(result.title,entry.keywords,article,inventory.articles)].map(m=>[m.url,m])).values()]};
 const [saved]=await db.update(editorialEntries).set({title:result.title,article,status:'review',error:null,data:{...entry.data,duplicateReview:fullReview,seoTitle:result.seoTitle,metaDescription:result.metaDescription,slug:result.slug,urls:evidence.urls,generatedAt:new Date().toISOString(),modelSource:'configured AI provider'},updatedAt:new Date()}).where(and(eq(editorialEntries.id,id),eq(editorialEntries.status,'writing'))).returning();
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
 const [claimed]=await db.update(editorialEntries).set({status:'delivering',updatedAt:new Date()}).where(and(eq(editorialEntries.id,entry.id),eq(editorialEntries.clientId,entry.clientId),eq(editorialEntries.status,'scheduled'))).returning();
 if(!claimed)return false;
 try{
 const result=await sendArticle(claimed.clientId,claimed.provider!,{title:claimed.title,html:articleToHtml(claimed.article),summary:String(claimed.data.metaDescription??''),tags:claimed.keywords,publish:false,blogId:claimed.blogId??undefined,brief:claimed.brief,duplicateReview:review});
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
 const topic=topics[0];if(!topic)throw new Error('No topic generated.');
 await db.transaction(async tx=>{
 await tx.update(editorialEntries).set({title:topic.title,brief:topic.brief,keywords:topic.keywords,scheduledAt:scheduledInstant(day,config.time,config.timezone),provider:config.provider,blogId:config.blogId,data:{...topic.data,timezone:config.timezone,autoDeliver:config.deliver},status:'planned',updatedAt:now}).where(eq(editorialEntries.id,reserved.id));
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
