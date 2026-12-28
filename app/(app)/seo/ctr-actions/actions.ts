'use server';
import {and,eq} from 'drizzle-orm';import {z} from 'zod';import {redirect} from 'next/navigation';import {revalidatePath} from 'next/cache';
import {db,clients,contentIdeas,ctrAutomations} from '@/lib/db';import {requirePermission} from '@/lib/auth';import {writeCtrVariants} from '@/lib/ctr-rewriter';import {readPageSnippet} from '@/lib/ctr-automation';import {keywordIn} from '@/lib/ctr-helpers';import {adviceOf} from '@/lib/advice';import {snippetHits} from '@/lib/advice-rules';import {selectedRange,rangeQuery} from '@/lib/date-range';import {editorialError,zone,scheduledInstant} from '@/lib/editorial-policy';
const field=(fd:FormData,k:string)=>String(fd.get(k)??'').trim();
async function client(fd:FormData){await requirePermission('edit_content');const id=z.uuid().parse(field(fd,'clientId'));const c=await db.query.clients.findFirst({where:eq(clients.id,id)});if(!c)throw new Error('Client not found.');return c;}
const ctrError=(e:unknown)=>{const m=editorialError(e);return m.startsWith('Topic discovery')?'The title and description options could not be created. Nothing was saved. Retry, or check the AI connection in Settings → AI.':m;};
function finish(fd:FormData,text:string,error=false):never{const p=rangeQuery(Object.fromEntries([...fd].map(([k,v])=>[k,String(v)])));p.set('client',field(fd,'clientId'));p.set(error?'error':'ok',text);revalidatePath('/seo/ctr-rewriter');redirect('/seo/ctr-rewriter?'+p);}
export async function generateCtrRewrite(fd:FormData){const c=await client(fd);try{
 // Blank fields are filled from the live page, so only the target keyword is really required.
 let title=field(fd,'currentTitle'),description=field(fd,'currentDescription'),brief=field(fd,'brief');
 if(!title||!brief||brief.length<20||!description){
  const snap=await readPageSnippet(c,field(fd,'page')).catch(()=>null);
  if(snap){title=title||snap.title;description=description||snap.description;if(brief.length<20)brief=`${brief?brief+'\n':''}Use only these facts from the live page. Visible text excerpt: ${snap.text}`;}
 }
 if(!title)throw new Error('FIELD:The page could not be read, so add its current title.');
 if(brief.length<20)throw new Error('FIELD:The page could not be read, so describe what it offers in a sentence or two.');
 title=z.string().min(5).max(200).parse(title);description=z.string().max(1000).parse(description.slice(0,1000));brief=brief.slice(0,10000);
 const keywords=z.string().max(1000).parse(field(fd,'keywords').slice(0,1000)),targetKeyword=z.string().trim().min(2,'Choose a target keyword.').max(80).parse(field(fd,'targetKeyword'));
 if(targetKeyword.length>50)throw new Error(`FIELD:“${targetKeyword}” is ${targetKeyword.length} characters, too long to fit inside a 60-character title. Choose a shorter keyword (the page's main topic) and add this one under supporting keywords.`);
 const {current}=selectedRange(Object.fromEntries([...fd].map(([k,v])=>[k,String(v)])),30);
 const result=await writeCtrVariants(c,{page:field(fd,'page'),title,description,keywords,brief,targetKeyword},current);
 await db.insert(contentIdeas).values({clientId:c.id,type:'ctr_rewrite',title,brief,keywords:[result.targetKeyword,...keywords.split(',').map(k=>k.trim()).filter(k=>k&&!keywordIn(k,result.targetKeyword))].slice(0,12),status:'new',data:{channel:'seo',kind:'ctr_rewrite',page:result.page,currentTitle:title,currentDescription:description,evidence:result.evidence,variants:result.variants,targetKeyword:result.targetKeyword,targetElsewhere:result.targetElsewhere,avoid:result.avoid,generatedAt:new Date().toISOString()}});
 }catch(e){finish(fd,e instanceof Error&&e.message.startsWith('FIELD:')?e.message.slice(6):e instanceof Error&&/client’s website|HTTPS page URL/.test(e.message)?e.message:e instanceof Error&&e.message==='CTR_AI_FORMAT'?'The AI returned incomplete snippet options. Please retry.':e instanceof Error&&e.message==='CTR_KEYWORD_MISSING'?'The AI could not fit the exact target keyword into every title and description. Nothing was saved. Retry, or choose a shorter keyword.':e instanceof Error&&e.message==='CTR_BREAKS_RULES'?'Every option the AI wrote broke this client\'s own rules, so nothing was saved. Try again, or check “Never say or do” in the client profile.':e instanceof Error&&e.message==='CTR_KEYWORD_INVALID'?'Choose a target keyword of 2 to 80 characters.':e instanceof Error&&e.name==='ZodError'?'Choose a target keyword (2 to 80 characters) and check that the current title is at least 5 characters.':ctrError(e),true);}finish(fd,'Three title and description options are ready for review.');}
export async function selectCtrRewrite(fd:FormData){const c=await client(fd);try{
 const id=z.uuid().parse(field(fd,'id')),index=z.coerce.number().int().min(0).max(2).parse(field(fd,'variant'));
 const row=await db.query.contentIdeas.findFirst({where:and(eq(contentIdeas.id,id),eq(contentIdeas.clientId,c.id),eq(contentIdeas.type,'ctr_rewrite'))});if(!row)throw new Error('Rewrite not found for this client.');
 const title=z.string().min(5).max(70).parse(field(fd,'title')),description=z.string().min(30).max(175).parse(field(fd,'description'));
 const keyword=String(row.data.targetKeyword??'');if(keyword&&(!keywordIn(title,keyword)||!keywordIn(description,keyword)))throw new Error('KEYWORD:Both the title and the description must contain the target keyword “'+keyword+'”. Nothing was saved.');
 const hits=snippetHits(await adviceOf(c.id),{title,description,keyword,page:String(row.data.page??'')});if(hits.length)throw new Error('KEYWORD:Not saved: this version breaks the client’s own rules. '+hits.map(h=>h.text).join(' '));
 await db.update(contentIdeas).set({status:'approved',data:{...row.data,selected:{title,description,index,reviewedAt:new Date().toISOString()}}}).where(and(eq(contentIdeas.id,id),eq(contentIdeas.clientId,c.id),eq(contentIdeas.type,'ctr_rewrite')));
 }catch(e){finish(fd,e instanceof Error&&e.message.startsWith('KEYWORD:')?e.message.slice(8):'Could not save the selection. Check the text lengths and client.',true);}finish(fd,'Selected version saved. Copy it into your website’s SEO settings.');}
export async function markCtrApplied(fd:FormData){const c=await client(fd);const id=z.uuid().parse(field(fd,'id'));const row=await db.query.contentIdeas.findFirst({where:and(eq(contentIdeas.id,id),eq(contentIdeas.clientId,c.id),eq(contentIdeas.type,'ctr_rewrite'))});if(!row?.data.selected)finish(fd,'Select and save a version first.',true);const now=new Date().toISOString();await db.update(contentIdeas).set({status:'done',data:{...row.data,appliedAt:now,doneAt:now}}).where(and(eq(contentIdeas.id,id),eq(contentIdeas.clientId,c.id),eq(contentIdeas.type,'ctr_rewrite')));finish(fd,'Marked as done. Results are measured after 14 and 28 days, and this page will not be suggested again.');}
/** Puts a finished rewrite back in progress. Its measured results are cleared because the change is no longer treated as live. */
export async function reopenCtrRewrite(fd:FormData){const c=await client(fd);const id=z.uuid().parse(field(fd,'id'));const row=await db.query.contentIdeas.findFirst({where:and(eq(contentIdeas.id,id),eq(contentIdeas.clientId,c.id),eq(contentIdeas.type,'ctr_rewrite'))});if(!row)finish(fd,'Rewrite not found for this client.',true);const data={...row.data};delete data.appliedAt;delete data.doneAt;delete data.outcome;delete data.outcome28;await db.update(contentIdeas).set({status:'approved',data}).where(and(eq(contentIdeas.id,id),eq(contentIdeas.clientId,c.id),eq(contentIdeas.type,'ctr_rewrite')));finish(fd,'Reopened. The page can be suggested again once this rewrite is deleted or marked done.');}
/** Permanently deletes one saved rewrite (and its tracking). Other clients' items can never be touched. */
export async function deleteCtrRewrite(fd:FormData){await requirePermission('delete_content');const c=await client(fd);const id=z.uuid().parse(field(fd,'id'));const gone=await db.delete(contentIdeas).where(and(eq(contentIdeas.id,id),eq(contentIdeas.clientId,c.id),eq(contentIdeas.type,'ctr_rewrite'))).returning({id:contentIdeas.id});finish(fd,gone.length?'Saved rewrite deleted.':'Rewrite not found for this client.',!gone.length);}

export async function saveCtrAutomation(fd:FormData){await requirePermission('run_automation');const c=await client(fd);try{
 const enabled=field(fd,'enabled')==='on',days=[...new Set(fd.getAll('days').map(Number))];
 if(days.some(d=>!Number.isInteger(d)||d<0||d>6)||enabled&&!days.length)throw new Error('Select at least one day.');
 if(enabled&&!c.gscSiteUrl)throw new Error('Connect Search Console for this client first.');
 if(enabled&&field(fd,'consent')!=='on')throw new Error('Confirm that automation only creates suggestions for your review.');
 const timezone=zone(field(fd,'timezone')||'Asia/Kolkata'),time=field(fd,'time')||'09:00';scheduledInstant('2026-11-18',time,timezone);
 const pagesPerRun=z.coerce.number().int().min(1).max(5).parse(field(fd,'pagesPerRun')||'2');
 const previous=await db.query.ctrAutomations.findFirst({where:eq(ctrAutomations.clientId,c.id)});
 const config={enabled,days,time,timezone,pagesPerRun,enabledAt:previous?.enabled&&enabled?previous.enabledAt:new Date(),updatedAt:new Date()};
 await db.insert(ctrAutomations).values({clientId:c.id,...config}).onConflictDoUpdate({target:ctrAutomations.clientId,set:config});
 }catch(e){finish(fd,e instanceof Error&&!(e.name==='ZodError')?e.message:'Check the schedule values.',true);}finish(fd,'CTR automation saved. It creates review-only suggestions; nothing changes on your website.');}
