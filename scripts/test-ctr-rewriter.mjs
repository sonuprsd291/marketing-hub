import {adviceStub} from './fixtures/advice-stub.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import ts from 'typescript';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const helpers=require('../lib/ctr-helpers.ts');
const load=(file,mocks={})=>{mocks={...adviceStub(),...mocks};mocks={'./ctr-helpers':helpers,'@/lib/ctr-helpers':helpers,...mocks};const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:id=>id in mocks?mocks[id]:require(id),URL,URLSearchParams,Date,FormData});return exports;};
const client={id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',website:'https://brand.example',gscSiteUrl:'sc-domain:brand.example',name:'Brand'};
const variants=Array.from({length:3},(_,i)=>({title:`Useful page title option ${i+1}`,description:'A useful and factual description of this page for the intended audience, based on the supplied information.',angle:'Intent match',reason:'Matches the supplied page query without inventing claims.'}));
const keywordVariants=variants.map((v,i)=>({...v,title:`Page keyword guide ${i+1}`,description:v.description+' Page keyword.'}));
test('CTR page scope accepts the selected brand and rejects other clients or unsafe URLs',()=>{
 const api=load('lib/ctr-rewriter.ts',{'server-only':{},'./ai-learning':{learnedContext:async()=>''},'./integrations/google':{},'./ai':{}});assert.equal(api.clientPage(client,'https://www.brand.example/page#section'),'https://www.brand.example/page');
 for(const url of ['https://other.example/page','http://brand.example/page','https://user:pass@brand.example/page','https://brand.example:444/page'])assert.throws(()=>api.clientPage(client,url));
});
test('CTR evidence uses exact page filters and selected dates for both page metrics and queries',async()=>{
 const calls=[];const api=load('lib/ctr-rewriter.ts',{'server-only':{},'./ai-learning':{learnedContext:async()=>''},'./integrations/google':{gscQuery:async(site,body)=>{calls.push({site,body});return[{keys:[body.dimensions[0]==='page'?'https://brand.example/page':'target query'],clicks:4,impressions:1000,ctr:.004,position:6}];}},'./ai':{}});
 const data=await api.ctrEvidence(client,'https://brand.example/page',{start:'2026-10-01',end:'2026-10-31'});assert.equal(calls.length,2);for(const c of calls){assert.equal(c.body.startDate,'2026-10-01');assert.equal(c.body.endDate,'2026-10-31');assert.equal(c.body.dimensionFilterGroups[0].filters[0].expression,'https://brand.example/page');assert.equal(c.body.dimensionFilterGroups[0].filters[0].operator,'equals');}assert.equal(data.pageMetrics.ctr,.4);assert.equal(data.queries[0].query,'target query');
});
test('manual CTR rewrites use supplied facts without invented search metrics and validate all three pairs',async()=>{
 let input;const api=load('lib/ctr-rewriter.ts',{'server-only':{},'./ai-learning':{learnedContext:async()=>''},'./integrations/google':{},'./ai':{brandContext:()=> 'Brand: Brand',aiJson:async(_system,user)=>{input=JSON.parse(user);return{variants:keywordVariants};}}});
 const result=await api.writeCtrVariants({...client,gscSiteUrl:null},{page:'https://brand.example/page',title:'Existing title',description:'Current description',brief:'Verified facts about this specific page.',keywords:'page keyword',targetKeyword:'page keyword'},{start:'2026-10-01',end:'2026-10-31'});assert.equal(result.variants.length,3);assert.equal(input.evidence.pageMetrics,null);assert.ok(input.evidence.notice.includes('not connected'));assert.equal(input.brief,'Verified facts about this specific page.');assert.equal(input.targetKeyword,'page keyword');assert.equal(result.targetKeyword,'page keyword');
});
test('CTR variant selection is role-guarded and client-scoped',async()=>{
 let writes=0,auth=0;const api=load('app/(app)/seo/ctr-actions/actions.ts',{'drizzle-orm':{and:(...x)=>x,eq:(a,b)=>[a,b]},'next/navigation':{redirect:url=>{throw Error('REDIRECT '+url);}},'next/cache':{revalidatePath:()=>{}},'@/lib/db':{clients:{id:'clientId'},contentIdeas:{id:'id',clientId:'clientId',type:'type'},db:{query:{clients:{findFirst:async()=>client},contentIdeas:{findFirst:async({where})=>{assert.ok(JSON.stringify(where).includes(client.id));return null;}}},update:()=>{writes++;}}},'@/lib/auth':{requirePermission:async p=>{auth++;assert.equal(p,'edit_content');}},'@/lib/ctr-rewriter':{},'@/lib/date-range':{rangeQuery:()=>new URLSearchParams()},'@/lib/editorial-policy':{}});
 const fd=new FormData();fd.set('clientId',client.id);fd.set('id','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');fd.set('variant','0');fd.set('title','A useful title');fd.set('description','A sufficiently long edited meta description for this page.');await assert.rejects(api.selectCtrRewrite(fd),/REDIRECT.*error=/);assert.equal(auth,1);assert.equal(writes,0);
});

test('every option must contain the exact target keyword: retried with feedback, then refused',async()=>{
 const calls=[];const api=load('lib/ctr-rewriter.ts',{'server-only':{},'./ai-learning':{learnedContext:async()=>''},'./integrations/google':{},'./ai':{brandContext:()=>'Brand: Brand',aiJson:async(_s,user)=>{calls.push(JSON.parse(user));return{variants};}}});
 await assert.rejects(()=>api.writeCtrVariants({...client,gscSiteUrl:null},{page:'https://brand.example/page',title:'Existing title',description:'',brief:'Verified facts about this specific page.',keywords:'',targetKeyword:'bottled water'},{start:'2026-10-01',end:'2026-10-31'}),/CTR_KEYWORD_MISSING/);
 assert.equal(calls.length,3);assert.equal(calls[0].previousAttemptProblem,undefined);assert.match(calls[1].previousAttemptProblem,/bottled water/);
});
test('a retry that fixes the keyword succeeds',async()=>{
 let n=0;const api=load('lib/ctr-rewriter.ts',{'server-only':{},'./ai-learning':{learnedContext:async()=>''},'./integrations/google':{},'./ai':{brandContext:()=>'Brand: Brand',aiJson:async()=>({variants:n++?variants.map((v,i)=>({...v,title:`Bottled water guide ${i+1}`,description:v.description+' Bottled water.'})):variants})}});
 const r=await api.writeCtrVariants({...client,gscSiteUrl:null},{page:'https://brand.example/page',title:'Existing title',description:'',brief:'Verified facts about this specific page.',keywords:'',targetKeyword:'Bottled  Water'},{start:'2026-10-01',end:'2026-10-31'});
 assert.equal(n,2);assert.equal(r.targetKeyword,'Bottled Water');
});
const actionHarness=(row,sets=[],deletes=[])=>load('app/(app)/seo/ctr-actions/actions.ts',{'drizzle-orm':{and:(...x)=>x,eq:(a,b)=>[a,b]},'next/navigation':{redirect:url=>{throw Error('REDIRECT '+url);}},'next/cache':{revalidatePath:()=>{}},'@/lib/db':{clients:{id:'clientId'},contentIdeas:{id:'id',clientId:'clientId',type:'type'},db:{query:{clients:{findFirst:async()=>client},contentIdeas:{findFirst:async()=>row}},update:()=>({set:v=>{sets.push(v);return{where:async()=>{}};}}),delete:()=>({where:()=>({returning:async()=>{deletes.push(1);return[{id:'x'}];}})})}},'@/lib/auth':{requirePermission:async()=>({})},'@/lib/ctr-rewriter':{},'@/lib/date-range':{rangeQuery:()=>new URLSearchParams()},'@/lib/editorial-policy':{}});
const ids=()=>{const fd=new FormData();fd.set('clientId',client.id);fd.set('id','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');return fd;};
test('saving a version without the target keyword in both fields is refused',async()=>{
 const sets=[];const api=actionHarness({data:{targetKeyword:'bottled water'}},sets);const fd=ids();fd.set('variant','0');fd.set('title','Bottled water for hotels');fd.set('description','A sufficiently long description that forgot the phrase.');
 await assert.rejects(api.selectCtrRewrite(fd),/REDIRECT.*error=Both\+the\+title/);assert.equal(sets.length,0);
 fd.set('description','A sufficiently long description about bottled water for hotels.');await assert.rejects(api.selectCtrRewrite(fd),/REDIRECT.*ok=/);assert.equal(sets.length,1);
});
test('marking done records when, reopening clears results, and delete is client-scoped',async()=>{
 const sets=[],deletes=[];const row={data:{selected:{title:'T title',description:'D'},outcome:{verdict:'improved'},outcome28:{},doneAt:'2026-11-01T00:00:00Z',appliedAt:'2026-11-01T00:00:00Z'}};const api=actionHarness(row,sets,deletes);
 await assert.rejects(api.markCtrApplied(ids()),/REDIRECT.*ok=/);assert.equal(sets[0].status,'done');assert.ok(sets[0].data.doneAt&&sets[0].data.appliedAt);
 await assert.rejects(api.reopenCtrRewrite(ids()),/REDIRECT.*ok=/);assert.equal(sets[1].status,'approved');for(const k of ['doneAt','appliedAt','outcome','outcome28'])assert.equal(k in sets[1].data,false);assert.ok(sets[1].data.selected);
 await assert.rejects(api.deleteCtrRewrite(ids()),/REDIRECT.*ok=/);assert.equal(deletes.length,1);
});
