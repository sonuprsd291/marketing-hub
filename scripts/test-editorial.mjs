import {adviceStub} from './fixtures/advice-stub.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const load=(file,mocks={})=>{mocks={...adviceStub(),...mocks};const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:id=>id in mocks?mocks[id]:require(id),Date,Map,Set,URL,URLSearchParams,Intl,Error});return exports;};
const policy=load('lib/editorial-policy.ts',{'./ctr-helpers':require('../lib/ctr-helpers.ts')});
test('editorial weeks and scheduled dates respect client timezone and reject invalid or nonexistent local dates',()=>{
 assert.equal(policy.localDay(new Date('2026-11-17T20:00Z'),'Asia/Kolkata'),'2026-11-18');
 assert.equal(policy.monday('2026-11-22'),'2026-11-16');
 assert.equal(policy.scheduledInstant('2026-11-18','09:00','Asia/Kolkata').toISOString(),'2026-11-18T03:30:00.000Z');
 assert.throws(()=>policy.scheduledInstant('2026-02-30','09:00','Asia/Kolkata'));
 assert.throws(()=>policy.scheduledInstant('2026-03-08','02:30','America/New_York'),/does not exist/);
 assert.throws(()=>policy.zone('not/a/zone'));
});
test('recurrence runs only selected days after start time and never replays dates before enablement',()=>{
 const config={timezone:'Asia/Kolkata',time:'09:00',days:[3],enabledAt:new Date('2026-11-17T00:00Z')};
 assert.equal(policy.automationDue(new Date('2026-11-18T03:29Z'),config),null);
 assert.equal(policy.automationDue(new Date('2026-11-18T03:45Z'),config),'2026-11-18');
 assert.equal(policy.automationDue(new Date('2026-11-19T03:45Z'),config),null);
 assert.equal(policy.automationDue(new Date('2026-11-18T03:45Z'),{...config,enabledAt:new Date('2026-11-18T03:40Z')}),null);
});
test('AI link allowlist is client-specific; safe HTML preserves links and escapes scripts and attributes',()=>{
 const urls=policy.internalUrls(['https://brand.example/products','https://www.brand.example/blog','https://other.example','http://brand.example','https://user:secret@brand.example/x','https://brand.example:444/x'],'https://brand.example');
 assert.deepEqual(Array.from(urls),['https://brand.example/products','https://www.brand.example/blog']);
 const md=policy.restrictLinks('[Products](https://brand.example/products) [Invented](https://brand.example/invented) [Unsafe](javascript:alert)',urls);
 assert.match(md,/\[Products\]/);assert.doesNotMatch(md,/invented\)|javascript:/);
 const html=load('lib/article-html.ts').articleToHtml(md+'\n\n<script>alert(1)</script>\n[bad](https://u:p@evil.example)');
 assert.match(html,/<a href="https:\/\/brand.example\/products"/);assert.match(html,/&lt;script&gt;/);assert.doesNotMatch(html,/href="https:\/\/u:p/);
});
const fields=(name,keys)=>Object.fromEntries(keys.map(key=>[key,{name,key}]));
const clients=fields('clients',['id','active']);
const entries=fields('entries',['id','clientId','status','updatedAt','scheduledAt']);
const configs=fields('configs',['enabled','clientId']);
const sites=fields('sites',['clientId','provider']);
/** The website never answered; `refusal` is a clear no. */
class Unconfirmed extends Error{}
function harness({failAI=false,failDelivery=false,refusal='',enabled=false,autoDeliver=false,drafts=[],covered=false}={}){
 const prompts=[];
 const store={clients:[{id:'client-a',name:'Brand A',website:'https://brand.example',active:true,gscSiteUrl:'sc-domain:brand.example'}],entries:[],configs:[],sites:[{clientId:'client-a',provider:'wordpress',data:{}}]};
 if(enabled)store.configs.push({clientId:'client-a',enabled:true,days:[3],time:'09:00',timezone:'Asia/Kolkata',enabledAt:new Date('2026-11-17'),deliver:autoDeliver,provider:'wordpress',focus:'Useful product guides'});
 const name=t=>Object.values(t)[0].name;
 const get=(field,row)=>row[field.name]?.[field.key]??row[({clients:'client',configs:'config',entries:'entry'})[field.name]]?.[field.key]??row[field.key];
 const eq=(field,v)=>row=>get(field,row)===(v&&typeof v==='object'&&'key' in v?get(v,row):v);
 const and=(...checks)=>row=>checks.filter(Boolean).every(f=>f(row));
 const ops={eq,and,inArray:(f,v)=>r=>v.includes(get(f,r)),lt:(f,v)=>r=>get(f,r)<v,lte:(f,v)=>r=>get(f,r)<=v};
 let serial=0,aiCalls=0,deliveries=0;
 const wrap=(rows)=>({where(fn){return wrap(rows.filter(fn));},orderBy(){return wrap(rows);},limit(n){return wrap(rows.slice(0,n));},then(resolve,reject){return Promise.resolve(rows).then(resolve,reject);}});
 const db={
 query:{editorialEntries:{findFirst:async({where})=>store.entries.find(where)},clients:{findFirst:async({where})=>store.clients.find(where)},siteConnections:{findFirst:async({where})=>store.sites.find(where)}},
 select(shape){return {from(table){const tableName=name(table);let rows=store[tableName];return {...wrap(rows),innerJoin(other,on){const joined=rows.flatMap(r=>store[name(other)].map(o=>({[tableName]:r,[name(other)]:o}))).filter(on);return wrap(joined.map(r=>({...r,...Object.fromEntries(Object.entries(shape).map(([key,t])=>[key,r[name(t)]]))})));}};}};},
 insert(table){return{values(values){const list=Array.isArray(values)?values:[values];return{onConflictDoNothing(){return this;},async returning(){const added=[];for(const v of list){if(v.occurrence&&store[name(table)].some(r=>r.occurrence===v.occurrence))continue;const row={id:`item-${++serial}`,article:'',data:{},status:'topic',updatedAt:new Date(),...v};store[name(table)].push(row);added.push({...row});}return added;}};}};},
 update(table){return{set(values){return{where(predicate){let done=false;let result;const run=()=>{if(!done){done=true;result=store[name(table)].filter(predicate).map(row=>{Object.assign(row,values);return {...row};});}return result;};return {returning:async()=>run(),then(resolve,reject){return Promise.resolve(run()).then(resolve,reject);}};}};}};},
 delete(table){return{where:async predicate=>{store[name(table)]=store[name(table)].filter(r=>!predicate(r));}};},
 transaction:async fn=>fn(db),
 };
 const article=('Useful keyword product guidance with 12 verified facts and a 3 week lead time. ').repeat(130)+'\n\n## Practical guidance\n[Products](https://brand.example/products) [Wrong](https://other.example/page)';
 const service=load('lib/editorial.ts',{'server-only':{},'./ai-learning':{learnedContext:async()=>''},'./target-keywords':{targetKeywords:async()=>[]},'./target-keywords-math':require('../lib/target-keywords-math.ts'),'./settings':{getSetting:async()=>null},'./seo-autopilot-policy':{autopilotKey:(id)=>'k'+id,parseAutopilot:()=>({modes:{articles:{approve:false,live:false}}})},'./sitemap':{fetchSitemapUrls:async()=>[],rankLinkCandidates:(u)=>u,tokens:(s)=>String(s).split(/[^a-z0-9]+/i).filter(Boolean)},'./integrations/google':{gscQuery:async()=>[]},'./cannibalization':{findCoverage:()=>covered?{page:'https://brand.example/old',query:'keyword',position:8,impressions:40,source:'search'}:null,coveredQueries:()=>[]},'./ctr-automation':{runCtrAutomation:async()=>({generated:0,errors:[]})},'./content-overlap':{contentMatches:()=>[]},'./article-view-rules':require('../lib/article-view-rules.ts'),'./format':require('../lib/format.ts'),'./onpage/live-rules':require('../lib/onpage/live-rules.ts'),'./published-content':{publishedInventory:async()=>({articles:[],complete:true,sources:[]})},'./editorial-duplicates':{assessTopics:async ts=>ts.map(()=>({complete:true,intentChecked:true,matches:[]})),checkArticle:async()=>({review:{complete:true,intentChecked:true,matches:[]},inventory:{articles:[]}}),assertArticleClear:()=>{}},'drizzle-orm':ops,'./db':{db,clients,editorialEntries:entries,editorialAutomations:configs,siteConnections:sites},'./ai':{brandContext:c=>c.name,aiJson:async(system,input)=>{aiCalls++;prompts.push(JSON.parse(input));if(failAI)throw new Error('Model offline');if(system.includes('strategist'))return{topics:[{title:'Useful keyword guide',keywords:['keyword'],brief:'A useful, factual guide to the products.',reason:'Matches a supplied Search Console query.',query:'keyword'}]};return {title:'Useful keyword guide',seoTitle:'Useful keyword guide for your business',metaDescription:'A practical guide to choosing products with clear, factual information and useful tips for your everyday business needs and goals.',slug:'keyword-guide',article:drafts.length?drafts.shift():article};}},'./range-details':{seoForRange:async()=>({data:{keywords:[{query:'keyword',clicks:12,impressions:500,position:9}],pages:[{page:'https://brand.example/products',clicks:10,impressions:200}]},error:null})},'./article-html':load('lib/article-html.ts'),'./site-connections':{Unconfirmed,sendArticle:async(client,provider,payload)=>{deliveries++;assert.equal(client,'client-a');assert.equal(provider,'wordpress');assert.equal(payload.publish,false);assert.match(payload.html,/<a href="https:\/\/brand.example\/products"/);if(failDelivery)throw new Unconfirmed('No answer after POST');if(refusal)throw new Error(refusal);return{id:'remote-1',url:'https://brand.example/wp-admin/post.php?post=1',status:'draft'};}},'./editorial-policy':policy});
 return {store,service,prompts,counts:()=>({aiCalls,deliveries})};
}
test('generation is atomically claimed, retains source evidence and removes invented links',async()=>{
 const h=harness();const [entry]=await h.service.discoverEditorial(h.store.clients[0],'2026-11-16','Business goal');
 assert.equal(entry.data.evidence.query.impressions,500);
 const results=await Promise.allSettled([h.service.generateEditorial(entry.id,'client-a'),h.service.generateEditorial(entry.id,'client-a')]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(h.counts().aiCalls,2);
 const saved=h.store.entries[0];assert.equal(saved.status,'review');assert.match(saved.article,/Products/);assert.doesNotMatch(saved.article,/other.example/);assert.equal(saved.data.slug,'keyword-guide');
 await assert.rejects(h.service.generateEditorial(entry.id,'client-b'),/ARTICLE_BUSY/);
});
test('a short first draft goes to the corrective pass instead of failing',async()=>{
 const full=('Useful keyword product guidance with 12 verified facts and a 3 week lead time. ').repeat(130)+'\n\n[Products](https://brand.example/products)';
 const h=harness({drafts:['Too short. '.repeat(40),full]});const [entry]=await h.service.discoverEditorial(h.store.clients[0],'2026-11-16','Business goal');
 const saved=await h.service.generateEditorial(entry.id,'client-a');
 assert.equal(h.counts().aiCalls,3);assert.ok(h.prompts[2].revise.problems.length>0);assert.match(h.prompts[2].revise.previousArticle,/Too short/);
 assert.equal(saved.status,'review');assert.ok(saved.article.length>6000);assert.equal(saved.data.quality.revised,true);
});
test('generation fails only when the second attempt is still under 1,200 characters',async()=>{
 const h=harness({drafts:['Too short. '.repeat(40),'Still short. '.repeat(50)]});const [entry]=await h.service.discoverEditorial(h.store.clients[0],'2026-11-16','Business goal');
 await assert.rejects(h.service.generateEditorial(entry.id,'client-a'),/ARTICLE_TOO_SHORT/);
 assert.equal(h.counts().aiCalls,3);const failed=h.store.entries[0];assert.equal(failed.status,'error');assert.match(failed.error,/too short, even after a second attempt/);
});
test('a cut-off draft between 1,200 and 2,500 characters is retried and saved if the retry is no better',async()=>{
 const shortDraft=('Minimum order is 500 units with a 2 week lead time. ').repeat(35);
 const h=harness({drafts:[shortDraft,'Worse. '.repeat(10)]});const [entry]=await h.service.discoverEditorial(h.store.clients[0],'2026-11-16','Business goal');
 const saved=await h.service.generateEditorial(entry.id,'client-a');
 assert.equal(h.counts().aiCalls,3);assert.equal(saved.status,'review');assert.equal(saved.data.quality.revised,false);assert.ok(saved.data.quality.problems.length>0);
});
test('a complete ~600-word answer is saved as is: length follows the search, not a template',async()=>{
 const answer=('Minimum order is 500 units with a 2 week lead time. ').repeat(60);
 const h=harness({drafts:[answer]});const [entry]=await h.service.discoverEditorial(h.store.clients[0],'2026-11-16','Business goal');
 const saved=await h.service.generateEditorial(entry.id,'client-a');
 assert.equal(h.counts().aiCalls,2);assert.equal(saved.status,'review');assert.equal(saved.data.quality.problems.length,0);
});
test('a topic an existing page already ranks for is skipped and routed to that page',async()=>{
 const h=harness({covered:true});const rows=await h.service.discoverEditorial(h.store.clients[0],'2026-11-16','Business goal');
 assert.equal(rows.length,0);assert.equal(JSON.stringify(rows.skipped),JSON.stringify([{title:'Useful keyword guide',page:'https://brand.example/old',query:'keyword',position:8}]));
 assert.equal(h.store.entries.length,0);assert.equal(h.prompts[0].count,6);
});
test('AI failure preserves saved copy and leaves explicit retry state',async()=>{
 const h=harness({failAI:true});h.store.entries.push({id:'entry',clientId:'client-a',status:'review',article:'Previous saved copy',data:{},updatedAt:new Date()});
 await assert.rejects(h.service.generateEditorial('entry','client-a'));
 assert.equal(h.store.entries[0].status,'error');assert.equal(h.store.entries[0].article,'Previous saved copy');
});
test('concurrent delivery creates one draft; ambiguous delivery pauses and never retries automatically',async()=>{
 const h=harness({failDelivery:true});const entry={id:'entry',clientId:'client-a',status:'scheduled',title:'Article',article:'[Products](https://brand.example/products)',keywords:[],data:{},provider:'wordpress',updatedAt:new Date()};h.store.entries.push(entry);
 await Promise.all([h.service.deliverEditorial({...entry}),h.service.deliverEditorial({...entry})]);
 assert.equal(h.counts().deliveries,1);assert.equal(entry.status,'needs_review');await h.service.deliverEditorial(entry);assert.equal(h.counts().deliveries,1);assert.match(entry.error,/did not confirm/);
});
test('a clear no from the website brings the article back with the reason, and it can be sent again',async()=>{
 const h=harness({refusal:'[wordpress] 401: {"code":"rest_cannot_create","message":"Sorry, you are not allowed to create posts as this user."}'});const entry={id:'entry',clientId:'client-a',status:'scheduled',title:'Article',article:'[Products](https://brand.example/products)',keywords:[],data:{},provider:'wordpress',scheduledAt:new Date(),updatedAt:new Date()};h.store.entries.push(entry);
 assert.equal(await h.service.deliverEditorial({...entry}),false);assert.equal(entry.status,'review');assert.equal(entry.scheduledAt,null);assert.match(entry.error,/^Not sent\. .*not allowed to create posts/);assert.doesNotMatch(entry.error,/rest_cannot_create|\{/);
 entry.status='scheduled';await h.service.deliverEditorial({...entry});assert.equal(h.counts().deliveries,2);
});
test('disabled automation does no AI or website work',async()=>{
 const h=harness();const result=await h.service.runEditorial(new Date('2026-11-18T04:00Z'));assert.equal(result.status,'success');assert.deepEqual(h.counts(),{aiCalls:0,deliveries:0});
});
test('recurrence reserves a single occurrence; drafting-only automation waits for review',async()=>{
 const h=harness({enabled:true});const now=new Date('2026-11-18T04:00Z');await h.service.runEditorial(now);await h.service.runEditorial(now);
 assert.equal(h.store.entries.length,1);assert.equal(h.store.entries[0].status,'review');assert.equal(h.counts().aiCalls,2);assert.equal(h.counts().deliveries,0);
});
test('explicitly enabled auto-delivery creates one website draft and records its remote link',async()=>{
 const h=harness({enabled:true,autoDeliver:true});const now=new Date('2026-11-18T04:00Z');await h.service.runEditorial(now);await h.service.runEditorial(now);
 assert.equal(h.store.entries[0].status,'delivered');assert.equal(h.counts().deliveries,1);assert.equal(h.store.entries[0].data.remote.id,'remote-1');
});
test('an article with unchecked [VERIFY]/[ADD] facts is never delivered, even with auto-delivery on',async()=>{
 const marked=('Useful keyword product guidance with 12 verified facts and a 3 week lead time. ').repeat(130)+'\n\nMinimum order is [VERIFY: 500 units] and lead time [ADD: lead time].\n\n[Products](https://brand.example/products)';
 const h=harness({enabled:true,autoDeliver:true,drafts:[marked]});const now=new Date('2026-11-18T04:00Z');await h.service.runEditorial(now);await h.service.runEditorial(now);
 assert.equal(h.counts().deliveries,0);assert.equal(h.store.entries[0].status,'review','back with the articles to read, where the facts can be filled in');assert.match(h.store.entries[0].error,/2 facts still to fill in/);
 assert.deepEqual([...policy.unfilledMarkers('a [VERIFY] b [ADD: x] c [verify: y] [Products](u)')],['[VERIFY]','[ADD: x]','[verify: y]']);
});
test('discovery diagnostics distinguish timeouts and malformed JSON without exposing provider bodies',()=>{
 assert.match(policy.editorialError({name:'TimeoutError'}),/took too long/);
 assert.match(policy.editorialError({name:'ZodError',message:'private prompt'}),/could not read/);
 assert.match(policy.editorialError({message:'AI_OUTPUT_TRUNCATED'}),/stopped before/);
 assert.doesNotMatch(policy.editorialError({message:'AI request failed: 401 token=secret'}),/secret|token=/);
});
test('saving an article preserves its body and opens the same article again',async()=>{
 const clientId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';let saved;
 const row={id,clientId,status:'review',article:'Old body',data:{},title:'Test title'};
 const actions=load('app/(app)/seo/article-actions/actions.ts',{
 '@/lib/editorial-duplicates':{},'@/lib/published-content':{},'drizzle-orm':{and:()=>true,eq:()=>true,inArray:()=>true,isNull:()=>true,sql:()=>true},
 'next/navigation':{redirect:url=>{throw new Error('NEXT_REDIRECT '+url);}},'next/cache':{revalidatePath:()=>{}},
 '@/lib/db':{clients:{id:'id'},contentIdeas:{},editorialAutomations:{},editorialEntries:{id:'id',clientId:'clientId',status:'status'},db:{query:{clients:{findFirst:async()=>({id:clientId})},editorialEntries:{findFirst:async()=>row}},update:()=>({set:value=>({where:()=>({returning:async()=>{saved=value;return [{...row,...value}];}})})})}},
 '@/lib/auth':{requirePermission:async()=>({role:'owner'})},'@/lib/editorial':{thisWeek:()=>'2026-11-16'},'@/lib/editorial-policy':policy,'@/lib/article-view-rules':require('../lib/article-view-rules.ts'),'@/lib/form-text':require('../lib/form-text.ts'),'@/lib/format':require('../lib/format.ts'),'@/lib/refresh-list-rules':require('../lib/refresh-list-rules.ts'),'@/lib/client-questions':{},
 });
 const fd=new FormData();fd.set('clientId',clientId);fd.set('id',id);fd.set('title','A useful saved article');fd.set('article','## My article\n\nThe complete edited body must be saved.');await assert.rejects(actions.saveEditorialArticle(fd),/NEXT_REDIRECT.*ok=Saved.*article=bbbbbbbb.*#article-bbbbbbbb/);
 assert.equal(saved.article,'## My article\n\nThe complete edited body must be saved.');assert.equal(saved.status,'review');
});
