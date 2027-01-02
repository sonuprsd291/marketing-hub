'use server';
import {checkArticle,assertArticleClear} from '@/lib/editorial-duplicates';
import {publishedInventory} from '@/lib/published-content';
import {and,eq,inArray,isNull,sql} from 'drizzle-orm';
import {redirect} from 'next/navigation';
import {revalidatePath} from 'next/cache';
import {z} from 'zod';
import {db,clients,contentIdeas,editorialEntries,editorialAutomations,siteConnections,type EditorialEntry} from '@/lib/db';
import {requirePermission} from '@/lib/auth';
import {articleProblems} from '@/lib/advice';
import {DEFAULT_ZONE,canEdit,foundText,nextRun,onWebsite,openFacts,openFactsText,whenText} from '@/lib/article-view-rules';
import {discoverEditorial,earlierText,generateEditorial,thisWeek,topicCoverage,topicFromIdea,validateEditorialDestination} from '@/lib/editorial';
import {internalUrls,monday,scheduledInstant,zone,editorialError} from '@/lib/editorial-policy';
import {BoxProblem,readBox} from '@/lib/form-text';
import {addQuestion} from '@/lib/client-questions';
import {count} from '@/lib/format';
import {pageAnchor} from '@/lib/refresh-list-rules';
const PAGE='/seo/article-drafting';
const str=(fd:FormData,k:string)=>String(fd.get(k)??'').trim();
async function context(fd:FormData){await requirePermission('edit_content');const id=z.uuid().parse(str(fd,'clientId'));const c=await db.query.clients.findFirst({where:eq(clients.id,id)});if(!c)throw new Error('Client not found.');return c;}
/** Back to the page with one sentence. `article`: the one that is open there afterwards; `idea`: an idea that isn't an article yet. `part`: the box it goes to. */
function finish(fd:FormData,msg:string,error=false,to:{article?:string;idea?:string;part?:string}={}):never{
 revalidatePath(PAGE);
 const p=new URLSearchParams({client:str(fd,'clientId'),[error?'error':'ok']:msg});if(to.article)p.set('article',to.article);if(to.idea)p.set('brief',to.idea);
 const open=to.article??to.idea,at=open?`article-${open}`:to.part;redirect(`${PAGE}?${p}${at?`#${at}`:''}`);
}
/** What went wrong, in words for the person. A box they filled in wrongly names itself. */
const said=(e:unknown)=>(e instanceof BoxProblem?e.message:editorialError(e));
/** The article a form is about. A saved idea becomes one first; if it breaks a rule of the client, only with “Approve anyway”. */
async function entry(fd:FormData){
 const c=await context(fd),idea=str(fd,'ideaId')?z.uuid().parse(str(fd,'ideaId')):null;let id=idea?'':z.uuid().parse(str(fd,'id'));
 if(idea)try{id=await topicFromIdea(c,idea,fd.get('acceptRules')==='1');}catch(e){finish(fd,e instanceof Error?e.message:'This idea could not be opened. Try again.',true,{idea});}
 const row=await db.query.editorialEntries.findFirst({where:and(eq(editorialEntries.id,id),eq(editorialEntries.clientId,c.id))});
 if(!row)throw new Error('Article not found for this client.');
 return row;
}
/** Only while it still stands where it stood when it was read. */
const same=(row:EditorialEntry)=>and(eq(editorialEntries.id,row.id),eq(editorialEntries.clientId,row.clientId),eq(editorialEntries.status,row.status));
const MOVED='Something else happened to this article at the same moment. Reload the page and try again.';
const locked=(row:EditorialEntry)=>(['planned','scheduled'].includes(row.status)?'Cancel its plan first, then you can change it.':editorialError({message:'ARTICLE_BUSY'}));
const keywords=(value:string)=>value.split(',').map(s=>s.trim()).filter(Boolean).slice(0,12).map(s=>s.slice(0,100));
const zoneOf=async(clientId:string)=>(await db.query.editorialAutomations.findFirst({where:eq(editorialAutomations.clientId,clientId)}))?.timezone??DEFAULT_ZONE;
/** The website and blog an article goes to. Where there is only one, the form doesn't ask. */
async function destination(fd:FormData,clientId:string){
 const conns=await db.select({provider:siteConnections.provider,data:siteConnections.data}).from(siteConnections).where(eq(siteConnections.clientId,clientId)),wanted=str(fd,'provider');
 const conn=wanted?conns.find(x=>x.provider===wanted):conns[0];if(!conn)throw new Error('Connect the website first, in the client settings.');
 const blogId=conn.provider==='shopify'?str(fd,'blogId')||(conn.data.blogs as {id:string}[]|undefined)?.[0]?.id||null:null;
 await validateEditorialDestination(clientId,conn.provider,blogId);
 return {provider:conn.provider,blogId};
}

export async function discoverTopics(fd:FormData){
 const c=await context(fd);let msg='',wrong='';
 try{const rows=await discoverEditorial(c,thisWeek(),str(fd,'focus').slice(0,2500));msg=foundText(rows.length,3,rows.skipped,rows.dropped);}catch(e){wrong=said(e);}
 finish(fd,wrong||msg,!!wrong,{part:'topics'});
}
export async function addEditorialTopic(fd:FormData){
 const c=await context(fd),kws=keywords(str(fd,'keywords')),write=str(fd,'then')==='write';let row:EditorialEntry|undefined,wrong='';
 // A page that already ranks for the main search is named before anything is written. The person decides.
 const coverage=kws.length?await topicCoverage(c,[kws[0]]).catch(()=>null):null;
 try{
 const title=readBox('Topic or title',z.string().min(5).max(180),str(fd,'title')||(kws[0]?kws[0][0].toUpperCase()+kws[0].slice(1):''));
 [row]=await db.insert(editorialEntries).values({clientId:c.id,title,brief:str(fd,'brief').slice(0,18000),keywords:kws,weekStart:thisWeek(),data:{source:'manual',coverage,urls:internalUrls(c.website?[c.website]:[],c.website??'')}}).returning();
 }catch(e){wrong=e instanceof BoxProblem?e.message:'The topic could not be saved. Try again.';}
 if(!row)finish(fd,wrong||'The topic could not be saved. Try again.',true,{part:'add-topic'});
 if(coverage)finish(fd,`${write?'Added, but not written yet':'Added'}: ${coverage.page.replace(/^https?:\/\/[^/]+/,'')||'/'} already ranks for “${coverage.query}”. Improving that page may be faster than a new article.`,false,{article:row.id});
 if(write){fd.set('id',row.id);return generateArticle(fd);}
 finish(fd,'Topic added.',false,{article:row.id});
}
/** An older draft, or an idea somebody opened: from now on it is worked on here. */
export async function openSavedIdea(fd:FormData){const row=await entry(fd);finish(fd,row.article.trim()?'It is with the articles to read now.':'It is on the list of topics now.',false,{article:row.id});}

/** Stores what is in the form. An article counts for the week in which it first has a text. */
async function saveForm(fd:FormData,row:EditorialEntry){
 const title=readBox('Title',z.string().min(5).max(180),str(fd,'title')),article=readBox('Article',z.string().max(60000),str(fd,'article'));
 // Passed on to Approvals: from then on this page doesn't ask anybody to read it again, until the text changes.
 const readyAt=str(fd,'then')==='approve'&&article&&!openFactsText({article})?new Date().toISOString():undefined;
 // Manual copy may include editorial links; accept HTTPS only in the safe website renderer.
 const [saved]=await db.update(editorialEntries).set({title,article,brief:str(fd,'brief').slice(0,18000),keywords:keywords(str(fd,'keywords')),status:article?'review':'topic',error:null,...(article&&!row.article.trim()?{weekStart:thisWeek()}:{}),data:{...row.data,duplicateReview:undefined,readyAt,seoTitle:str(fd,'seoTitle').slice(0,90),metaDescription:str(fd,'metaDescription').slice(0,200),slug:str(fd,'slug').slice(0,180)},updatedAt:new Date()}).where(same(row)).returning();
 if(!saved)throw new BoxProblem(MOVED);
 return saved;
}
export async function generateArticle(fd:FormData){
 let row=await entry(fd),wrong='';const to={article:row.id};
 if(!canEdit(row)&&row.status!=='planned')finish(fd,locked(row),true,to);
 try{
 // What is typed in the boxes counts, also when nobody pressed Save first.
 if(fd.has('article'))row=await saveForm(fd,row);
 else if(row.status==='needs_review')await db.update(editorialEntries).set({status:'review'}).where(same(row));
 row=await generateEditorial(row.id,row.clientId);
 }catch(e){wrong=said(e);}
 if(wrong)finish(fd,`Not written. ${wrong}`,true,to);
 const open=openFacts(row).length;
 finish(fd,`Written. ${open?`Read it and fill in the ${count(open,'open fact')}`:'Read it'}, then send it to Approvals.`,false,to);
}
export async function saveEditorialArticle(fd:FormData){
 const row=await entry(fd),to={article:row.id};let saved:EditorialEntry|undefined,wrong='';
 if(!canEdit(row))finish(fd,locked(row),true,to);
 try{saved=await saveForm(fd,row);}catch(e){wrong=e instanceof BoxProblem?e.message:'The article could not be saved. Try again.';}
 if(!saved)finish(fd,wrong,true,to);
 const open=openFactsText(saved);
 if(str(fd,'then')==='approve'){
 if(!saved.article.trim()||open)finish(fd,`Saved, but it can't go to Approvals yet. ${open??'It has no text.'}`,true,to);
 redirect(`/inbox?${new URLSearchParams({client:saved.clientId,tab:'website',ok:'Saved. Publish it from here, or send it to the website as a draft.'})}#draft-${saved.id}`);
 }
 finish(fd,open?`Saved. ${open}`:saved.article.trim()?'Saved.':'Saved with your topics, because it has no text yet.',false,to);
}
/** The text from before the AI wrote it again, and back again when pressed a second time. What is typed now is the one that is kept. */
export async function swapEarlierText(fd:FormData){
 let row=await entry(fd);const to={article:row.id},was=row.data.earlier as ReturnType<typeof earlierText>|undefined;
 if(!was||!canEdit(row))finish(fd,was?locked(row):'No earlier text is saved.',true,to);
 if(str(fd,'article'))try{row=await saveForm(fd,row);}catch(e){finish(fd,e instanceof BoxProblem?e.message:'It could not be saved. Try again.',true,to);}
 const [done]=await db.update(editorialEntries).set({title:was.title,article:was.article,status:'review',error:null,data:{...row.data,duplicateReview:undefined,readyAt:undefined,seoTitle:was.seoTitle,metaDescription:was.metaDescription,slug:was.slug,earlier:earlierText(row)},updatedAt:new Date()}).where(same(row)).returning({id:editorialEntries.id});
 finish(fd,done?'The earlier text is back. The other one is kept, so you can change your mind.':MOVED,!done,to);
}

/** One article at a set time: the AI writes a topic, or a text somebody has read goes to the website as a draft. */
export async function planEditorial(fd:FormData){
 const row=await entry(fd),to={article:row.id},send=str(fd,'intent')==='delivery';let wrong='',at=new Date(),tz=DEFAULT_ZONE;
 await requirePermission('run_automation');
 if(!canEdit(row))finish(fd,locked(row),true,to);
 try{
 tz=await zoneOf(row.clientId);at=scheduledInstant(str(fd,'day'),str(fd,'time'),tz);if(at<=new Date())throw new Error('Choose a date and time that is still to come.');
 let where:{provider:EditorialEntry['provider'];blogId:string|null}={provider:null,blogId:null};const data={...row.data};
 if(send){
 if(!row.article.trim())throw new Error('It has no text yet.');
 if(str(fd,'reviewed')!=='on')throw new Error('Tick that you have read the article, its facts and links.');
 const open=openFactsText(row);if(open)throw new Error(open);
 const broken=(await articleProblems([row])).get(row.id);if(broken)throw new Error(`This breaks the client's rules. ${broken[0].text} Change the article, or approve it anyway in Approvals.`);
 where=await destination(fd,row.clientId);
 const c=await db.query.clients.findFirst({where:eq(clients.id,row.clientId)});if(!c)throw new Error('Client not found.');
 const {review}=await checkArticle(c,row);data.duplicateReview=review;await db.update(editorialEntries).set({data}).where(same(row));assertArticleClear(review);
 }
 // A draft only, also when this article came from an automation that may publish.
 const [done]=await db.update(editorialEntries).set({status:send?'scheduled':'planned',...(send?{}:{weekStart:monday(str(fd,'day'))}),scheduledAt:at,...where,error:null,data:{...data,timezone:tz,autoDeliver:false,autoPublish:false},updatedAt:new Date()}).where(same(row)).returning({id:editorialEntries.id});
 if(!done)throw new Error(MOVED);
 }catch(e){wrong=e instanceof Error?e.message==='EXISTING_ARTICLE_OVERLAP'?editorialError(e):e.message:'It could not be planned. Try again.';}
 if(wrong)finish(fd,wrong,true,to);
 finish(fd,send?`It goes to the website as a draft on ${whenText(at,tz)}. Somebody publishes it there.`:`The AI writes it on ${whenText(at,tz)}. Then it waits here for you to read.`,false,{part:'planned'});
}
export async function cancelEditorial(fd:FormData){
 const row=await entry(fd);await requirePermission('run_automation');
 const [done]=await db.update(editorialEntries).set({status:row.article.trim()?'review':'topic',scheduledAt:null,error:null,updatedAt:new Date()}).where(and(same(row),inArray(editorialEntries.status,['planned','scheduled']))).returning({id:editorialEntries.id});
 finish(fd,done?'Plan cancelled. Nothing was written or sent.':'It has started already. Reload the page to see the result.',!done,{article:row.id});
}
/** Out of the way, not gone: it waits under “Put away”. An idea goes back to where the dismissed ideas are. */
export async function archiveEditorial(fd:FormData){
 const ideaId=str(fd,'ideaId');
 if(ideaId){const c=await context(fd);await db.update(contentIdeas).set({status:'dismissed'}).where(and(eq(contentIdeas.id,z.uuid().parse(ideaId)),eq(contentIdeas.clientId,c.id),inArray(contentIdeas.status,['new','approved'])));finish(fd,'Put away. It is under Dismissed in Search ideas.');}
 const row=await entry(fd);if(!canEdit(row))finish(fd,locked(row),true,{article:row.id});
 const [done]=await db.update(editorialEntries).set({status:'archived',updatedAt:new Date()}).where(same(row)).returning({id:editorialEntries.id});
 finish(fd,done?'Put away. You can bring it back at the bottom of this page.':MOVED,!done);
}
export async function bringBackEditorial(fd:FormData){
 const row=await entry(fd);
 const [done]=await db.update(editorialEntries).set({status:row.article.trim()?'review':'topic',error:null,updatedAt:new Date()}).where(and(same(row),eq(editorialEntries.status,'archived'))).returning({id:editorialEntries.id});
 finish(fd,done?'Brought back.':'It is on the list already.',!done,{article:row.id});
}
/** The facts the AI missed go to the questions for the client, each once. */
export async function askTheClient(fd:FormData){
 const row=await entry(fd),wanted=Array.isArray(row.data.factsNeeded)?row.data.factsNeeded.map(String):[];let added=0;
 for(const w of wanted)try{await addQuestion(row.clientId,`${w.replace(/[?.\s]+$/,'')}? (For the article “${row.title}”)`,null);added++;}catch{/* asked already */}
 await db.update(editorialEntries).set({data:{...row.data,factsAsked:true}}).where(same(row));
 finish(fd,`${added?`${count(added,'question')} added`:'They stand there already'}. Send them from Client questions, then write the answers into the article.`,false,{article:row.id});
}
/** Days on which the automation found no topic: read, and out of the way. They hold nothing to bring back. */
export async function hideMissedDays(fd:FormData){
 const c=await context(fd);
 await db.update(editorialEntries).set({status:'archived',updatedAt:new Date()}).where(and(eq(editorialEntries.clientId,c.id),eq(editorialEntries.status,'error'),eq(editorialEntries.article,''),eq(editorialEntries.brief,''),sql`${editorialEntries.data}->>'source' = 'automation'`));
 finish(fd,'Hidden.');
}
/** Somebody published it by hand and says where it is. */
export async function articleIsOnWebsite(fd:FormData){
 const row=await entry(fd),c=await context(fd),url=str(fd,'url');if(!canEdit(row))finish(fd,locked(row),true,{article:row.id});
 if(!z.url({protocol:/^https?$/}).safeParse(url).success)finish(fd,'Paste the full address of the article, starting with https://.',true,{article:row.id});
 if(!onWebsite(url,c.website))finish(fd,`This address is not on ${c.website}. Paste the one the article has there.`,true,{article:row.id});
 const [done]=await db.update(editorialEntries).set({status:'delivered',error:null,scheduledAt:null,data:{...row.data,remote:{url,provider:row.provider,published:true,byHand:true,at:new Date().toISOString()}},updatedAt:new Date()}).where(same(row)).returning({id:editorialEntries.id});
 finish(fd,done?'Good. It is listed under “On the website” now.':MOVED,!done,{part:'sent'});
}
/** Somebody looked on the website whether an article arrived. */
export async function resolveEditorial(fd:FormData){
 const row=await entry(fd);await requirePermission('run_automation');const found=str(fd,'resolution')==='found',typed=str(fd,'remoteUrl');
 if(row.status!=='needs_review')finish(fd,'This is settled already.',true,{article:row.id});
 if(typed&&!z.url({protocol:/^https$/}).safeParse(typed).success)finish(fd,'Paste the full address of the draft, starting with https://, or leave the box empty.',true,{part:'unsure'});
 const remote=found?{remote:{...(typed?{url:typed}:{}),provider:row.provider,at:new Date().toISOString(),reconciled:true}}:{};
 const [done]=await db.update(editorialEntries).set({status:found?'delivered':'review',error:null,scheduledAt:null,data:{...row.data,...remote,reconciledAt:new Date().toISOString()},updatedAt:new Date()}).where(same(row)).returning({id:editorialEntries.id});
 if(!done)finish(fd,MOVED,true);
 if(found)finish(fd,'Good. It is listed as sent.',false,{part:'sent'});
 finish(fd,'Then it can be sent again. It is back with the articles to read.',false,{article:row.id});
}
export async function saveEditorialAutomation(fd:FormData){
 await requirePermission('run_automation');const c=await context(fd);let wrong='',next:Date|null=null,tz=DEFAULT_ZONE;
 // Switched off: what was set stays as it is, for the day it is switched on again.
 if(str(fd,'enabled')!=='on'){
 await db.update(editorialAutomations).set({enabled:false,updatedAt:new Date()}).where(eq(editorialAutomations.clientId,c.id));
 finish(fd,'Saved. No article is written by itself now. What you planned one by one stays planned.',false,{part:'every-week'});
 }
 try{
 const days=[...new Set(fd.getAll('days').map(Number))];if(!days.length||days.some(d=>!Number.isInteger(d)||d<0||d>6))throw new Error('Tick at least one day.');
 const time=str(fd,'time');tz=zone(str(fd,'timezone'));scheduledInstant('2026-11-18',time,tz);
 const previous=await db.query.editorialAutomations.findFirst({where:eq(editorialAutomations.clientId,c.id)}),deliver=str(fd,'deliver')==='on';
 let where:{provider:EditorialEntry['provider'];blogId:string|null}={provider:previous?.provider??null,blogId:previous?.blogId??null};
 if(deliver){where=await destination(fd,c.id);if(str(fd,'consent')!=='on')throw new Error('Tick that the Hub may send finished articles to the website by itself.');}
 const config={enabled:true,days,time,timezone:tz,deliver,...where,focus:str(fd,'focus').slice(0,2500),enabledAt:previous?.enabled?previous.enabledAt:new Date(),updatedAt:new Date()};
 await db.insert(editorialAutomations).values({clientId:c.id,...config}).onConflictDoUpdate({target:editorialAutomations.clientId,set:config});
 next=nextRun(config,new Date());
 }catch(e){wrong=e instanceof Error?e.message:'It could not be saved. Try again.';}
 if(wrong)finish(fd,wrong,true,{part:'every-week'});
 finish(fd,next?`Saved. The next article is written on ${whenText(next,tz)}.`:'Saved.',false,{part:'every-week'});
}
export async function refreshPublishedInventory(fd:FormData){
 const c=await context(fd),all=await publishedInventory(c,true),wrong=all.sources.find(s=>!s.complete)?.error;
 finish(fd,all.complete?`${count(all.articles.length,'published article')} read on the website.`:wrong??'This client has no website address, so there is nothing to read.',!all.complete,{part:'sent'});
}
/** The website has such an article already: what the topic asks for becomes a note for that page instead. */
export async function existingArticleRefresh(fd:FormData){
 const row=await entry(fd),c=await context(fd),url=str(fd,'existingUrl'),source=(await publishedInventory(c)).articles.find(a=>a.url===url);
 if(!source)finish(fd,'This article is no longer on the website. Press “Read the website again” under “On the website”.',true,{article:row.id});
 // Pressed twice, it is still one note.
 const open=await db.query.contentIdeas.findFirst({where:and(eq(contentIdeas.clientId,c.id),eq(contentIdeas.type,'refresh'),inArray(contentIdeas.status,['new','approved']),sql`${contentIdeas.data}->>'source' = 'published-article-review'`,sql`${contentIdeas.data}->>'page' = ${source.url}`,isNull(sql`${contentIdeas.data}->>'article'`))});
 const id=open?.id??(await db.insert(contentIdeas).values({clientId:c.id,type:'refresh',title:source.title,brief:`Refresh this existing published article, preserving its search intent and URL. Proposed improvements: ${row.brief}\n\nExisting published content:\n${source.body.slice(0,16000)}`,keywords:row.keywords,data:{channel:'seo',kind:'refresh',page:source.url,existingArticleId:source.id,source:'published-article-review'},status:'new'}).returning({id:contentIdeas.id}))[0].id;
 // A topic has done its job then. A written article stays, because its text may still be useful.
 if(!row.article.trim()&&canEdit(row))await db.update(editorialEntries).set({status:'archived',updatedAt:new Date()}).where(same(row));
 revalidatePath('/seo/content-refresh');redirect(`/seo/content-refresh?client=${c.id}&brief=${id}#${pageAnchor(source.url)}`);
}
