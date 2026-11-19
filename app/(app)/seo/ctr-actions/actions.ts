'use server';
import {and,eq} from 'drizzle-orm';import {z} from 'zod';import {redirect} from 'next/navigation';import {revalidatePath} from 'next/cache';
import {db,clients,contentIdeas,ctrAutomations} from '@/lib/db';import {requirePermission} from '@/lib/auth';import {writeCtrVariants} from '@/lib/ctr-rewriter';import {selectedRange,rangeQuery} from '@/lib/date-range';import {editorialError,zone,scheduledInstant} from '@/lib/editorial-policy';
const field=(fd:FormData,k:string)=>String(fd.get(k)??'').trim();
async function client(fd:FormData){await requirePermission('edit_content');const id=z.uuid().parse(field(fd,'clientId'));const c=await db.query.clients.findFirst({where:eq(clients.id,id)});if(!c)throw new Error('Client not found.');return c;}
const ctrError=(e:unknown)=>{const m=editorialError(e);return m.startsWith('Topic discovery')?'The title and description options could not be created. Nothing was saved. Retry, or check the AI connection in Settings → AI.':m;};
function finish(fd:FormData,text:string,error=false):never{const p=rangeQuery(Object.fromEntries([...fd].map(([k,v])=>[k,String(v)])));p.set('client',field(fd,'clientId'));p.set(error?'error':'ok',text);revalidatePath('/seo/ctr-rewriter');redirect('/seo/ctr-rewriter?'+p);}
export async function generateCtrRewrite(fd:FormData){const c=await client(fd);try{
 const title=z.string().min(5).max(200).parse(field(fd,'currentTitle')),description=z.string().max(1000).parse(field(fd,'currentDescription')),brief=z.string().min(20).max(10000).parse(field(fd,'brief')),keywords=z.string().max(1000).parse(field(fd,'keywords'));
 const {current}=selectedRange(Object.fromEntries([...fd].map(([k,v])=>[k,String(v)])),30);
 const result=await writeCtrVariants(c,{page:field(fd,'page'),title,description,keywords,brief},current);
 await db.insert(contentIdeas).values({clientId:c.id,type:'ctr_rewrite',title,brief,keywords:keywords.split(',').map(k=>k.trim()).filter(Boolean).slice(0,12),status:'new',data:{channel:'seo',kind:'ctr_rewrite',page:result.page,currentTitle:title,currentDescription:description,evidence:result.evidence,variants:result.variants,generatedAt:new Date().toISOString()}});
 }catch(e){finish(fd,e instanceof Error&&/client’s website|HTTPS page URL/.test(e.message)?e.message:e instanceof Error&&e.message==='CTR_AI_FORMAT'?'The AI returned incomplete snippet options. Please retry.':e instanceof Error&&e.name==='ZodError'?'Add the current title and at least 20 characters describing the page. Check field lengths.':ctrError(e),true);}finish(fd,'Three title and description options are ready for review.');}
export async function selectCtrRewrite(fd:FormData){const c=await client(fd);try{
 const id=z.uuid().parse(field(fd,'id')),index=z.coerce.number().int().min(0).max(2).parse(field(fd,'variant'));
 const row=await db.query.contentIdeas.findFirst({where:and(eq(contentIdeas.id,id),eq(contentIdeas.clientId,c.id),eq(contentIdeas.type,'ctr_rewrite'))});if(!row)throw new Error('Rewrite not found for this client.');
 const title=z.string().min(5).max(70).parse(field(fd,'title')),description=z.string().min(30).max(175).parse(field(fd,'description'));
 await db.update(contentIdeas).set({status:'approved',data:{...row.data,selected:{title,description,index,reviewedAt:new Date().toISOString()}}}).where(and(eq(contentIdeas.id,id),eq(contentIdeas.clientId,c.id),eq(contentIdeas.type,'ctr_rewrite')));
 }catch{finish(fd,'Could not save the selection. Check the text lengths and client.',true);}finish(fd,'Selected version saved. Copy it into your website’s SEO settings.');}
export async function markCtrApplied(fd:FormData){const c=await client(fd);const id=z.uuid().parse(field(fd,'id'));const row=await db.query.contentIdeas.findFirst({where:and(eq(contentIdeas.id,id),eq(contentIdeas.clientId,c.id),eq(contentIdeas.type,'ctr_rewrite'))});if(!row?.data.selected)finish(fd,'Select and save a version first.',true);await db.update(contentIdeas).set({status:'done',data:{...row.data,appliedAt:new Date().toISOString()}}).where(and(eq(contentIdeas.id,id),eq(contentIdeas.clientId,c.id),eq(contentIdeas.type,'ctr_rewrite')));finish(fd,'Marked as applied on your website.');}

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
