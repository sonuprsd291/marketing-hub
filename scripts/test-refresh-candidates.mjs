import {adviceStub} from './fixtures/advice-stub.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import ts from 'typescript';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const load=(file,mocks={})=>{mocks={...adviceStub(),...mocks};const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:id=>id in mocks?mocks[id]:require(id),URL,URLSearchParams,Date,FormData,Promise,Set,Map,Error,String,Number,JSON,Math,Array,Object,RegExp,console});return exports;};
const client={id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',website:'https://brand.example',gscSiteUrl:'sc-domain:brand.example'};
const pages=[{page:'https://brand.example/losing',clicks:10,prevClicks:50,impressions:900,ctr:1.1,position:6},{page:'https://brand.example/fine',clicks:90,prevClicks:80,impressions:900,ctr:10,position:2},{page:'https://other.example/x',clicks:1,prevClicks:60,impressions:900,ctr:0.1,position:5}];
/** Google's figures as read for the chosen dates. */
const DATES={current:{start:'2026-10-01',end:'2026-10-28'},previous:{start:'2026-09-01',end:'2026-09-28'},until:null},found=(pages,o={})=>({seoForRange:async()=>({data:{pages,dates:DATES,...o}})});
const mocks=(frozen=[])=>({'server-only':{},'./seo-safe':{frozenPages:async()=>new Map(frozen.map(k=>[k,{}]))},'./seo-safe-rules':require('../lib/seo-safe-rules.ts'),'./seo-queue-rules':require('../lib/seo-queue-rules.ts'),'./target-keywords':{targetKeywords:async()=>[]},'./target-keywords-math':require('../lib/target-keywords-math.ts'),'./refresh-rules':require('../lib/refresh-rules.ts'),'./refresh-list-rules':require('../lib/refresh-list-rules.ts'),'./format':require('../lib/format.ts'),'./seo-insights-math':require('../lib/seo-insights-math.ts'),'./range-details':found(pages),'./integrations/google':{gscQuery:async()=>[{keys:['https://brand.example/losing','best honey'],clicks:2,impressions:120,ctr:.02,position:11.2},{keys:['https://brand.example/losing','honey gift'],clicks:5,impressions:60,ctr:.08,position:4}]},'./opportunity-rules':require('../lib/opportunity-rules.ts'),'./ctr-benchmark':require('../lib/ctr-benchmark.ts'),'./seo-anomaly-db':{clientImpressionAnomaly:async()=>({spike:false})},'./ctr-rewriter':{clientPage:(c,v)=>{if(new URL(v).hostname!=='brand.example')throw new Error('other');return v;}}});
test('refresh candidates explain why from evidence, skip healthy and other-site pages, and suggest additions',async()=>{
 const api=load('lib/refresh-candidates.ts',mocks());
 const r=await api.refreshCandidates(client,{start:'2026-10-01',end:'2026-10-28'},{start:'2026-09-01',end:'2026-09-28'});
 assert.equal(r.items.length,1);const i=r.items[0];assert.equal(i.page,'https://brand.example/losing');
 assert.ok(i.reasons.some(x=>x.includes('fell from 50 to 10')));assert.ok(i.reasons.includes('Clicked 1.1% of the times it was shown, at average position 6.0. About 5% can be expected there.'),i.reasons.join('|'));assert.ok(i.ctrFix);
 assert.ok(i.suggestions.some(x=>x.includes('best honey')&&x.includes('11.2')));assert.ok(i.suggestions.includes('Write a new Google title and description that answer the searches above.'));assert.ok(![...i.reasons,...i.suggestions].some(x=>/CTR/.test(x)),'plain words');
 assert.equal(r.noData,false);assert.equal(r.judged,3);assert.deepEqual(r.dates,DATES,'the days the figures are for');
});
test('dismissed and just-changed pages are left out and counted, so an empty list is never read as “all fine”',async()=>{
 const many=Array.from({length:14},(_,n)=>({page:`https://brand.example/p${n}`,clicks:10,prevClicks:60-n,impressions:900,ctr:1.1,position:6})),dates=[{start:'2026-10-01',end:'2026-10-28'},{start:'2026-09-01',end:'2026-09-28'}];
 const api=load('lib/refresh-candidates.ts',{...mocks(['brand.example/p0']),'./range-details':found(many)}),paths=r=>r.items.map(i=>i.page.split('/').pop());
 const all=await api.refreshCandidates(client,...dates);assert.deepEqual([all.items.length,all.total,all.dismissed,all.resting],[10,13,0,1],'the ten most valuable of thirteen; one waits for its result');
 const gone=new Set(all.items.map(i=>i.page)),next=await api.refreshCandidates(client,...dates,10,gone);
 assert.deepEqual([paths(next),next.total,next.dismissed],[['p11','p12','p13'],3,10],'the next pages move up when the first ten are dismissed');
});
test('the main reason of each page: new text helps, a new title helps, or the whole site fell',async()=>{
 const list=[{page:'https://brand.example/fell',clicks:10,prevClicks:50,impressions:900,ctr:9,position:2},{page:'https://brand.example/up',clicks:3,prevClicks:3,impressions:400,ctr:5,position:12},{page:'https://brand.example/near',clicks:30,prevClicks:30,impressions:400,ctr:7.5,position:5},{page:'https://brand.example/title',clicks:2,prevClicks:2,impressions:900,ctr:.2,position:2},{page:'https://brand.example/calm',clicks:300,prevClicks:300,impressions:3000,ctr:10,position:2}];
 const r=await load('lib/refresh-candidates.ts',{...mocks(),'./range-details':found(list)}).refreshCandidates(client,{start:'2026-10-01',end:'2026-10-28'},{start:'2026-09-01',end:'2026-09-28'});
 assert.deepEqual(Object.fromEntries(r.items.map(i=>[i.page.split('/').pop(),i.why])),{fell:'fell',up:'push',near:'top',title:'ctr'});
});
test('no page at all in Search Console is told apart from every page being fine',async()=>{
 const list=async pages=>load('lib/refresh-candidates.ts',{...mocks(),'./range-details':found(pages)}).refreshCandidates(client,{start:'2026-10-01',end:'2026-10-28'},{start:'2026-09-01',end:'2026-09-28'});
 const none=await list([]),fine=await list(pages.slice(1,2));assert.deepEqual([none.items.length,none.noData,fine.items.length,fine.noData],[0,true,0,false]);
 const rare=await list([{page:'https://brand.example/rare',clicks:0,prevClicks:3,impressions:9,ctr:0,position:5}]);assert.deepEqual([rare.items.length,rare.noData,rare.judged,fine.judged],[0,false,0,1],'nothing found, because there is too little to judge');
});
test('a page changed in the last four weeks stays out of the refresh list',async()=>{
 const api=load('lib/refresh-candidates.ts',mocks(['brand.example/losing']));
 const r=await api.refreshCandidates(client,{start:'2026-10-01',end:'2026-10-28'},{start:'2026-09-01',end:'2026-09-28'});
 assert.equal(r.items.length,0);
});
test('refresh candidates need Search Console',async()=>{
 const api=load('lib/refresh-candidates.ts',mocks());const r=await api.refreshCandidates({...client,gscSiteUrl:null},{start:'a',end:'b'},{start:'c',end:'d'});assert.equal(r.items.length,0);assert.ok(r.error);
});
test('a click drop the whole site shares is noted, weighs little and is not called stale',async()=>{
 const wide=[{page:'https://brand.example/losing',clicks:30,prevClicks:50,impressions:500,ctr:6,position:2},{page:'https://brand.example/a',clicks:120,prevClicks:200,impressions:900,ctr:13,position:2},{page:'https://brand.example/b',clicks:60,prevClicks:100,impressions:700,ctr:9,position:2}];
 const api=load('lib/refresh-candidates.ts',{...mocks(),'./range-details':found(wide)});
 const r=await api.refreshCandidates({...client,name:'Brand'},{start:'2026-10-01',end:'2026-10-28'},{start:'2026-09-01',end:'2026-09-28'});
 const i=r.items.find(x=>x.page==='https://brand.example/losing');
 assert.ok(i.reasons[0].includes('the rest of the site fell 40% too'));
 assert.ok(i.suggestions.some(x=>/same weeks last year/.test(x)));assert.ok(!i.suggestions.some(x=>/outdated/.test(x)));
});
test('a page gets main-keyword priority from its own searches, not only its tracked page',async()=>{
 const api=load('lib/refresh-candidates.ts',{...mocks(),'./range-details':found(pages,{targets:[{keyword:'best honey',main:true,page:'https://brand.example/elsewhere'}]})});
 const r=await api.refreshCandidates(client,{start:'2026-10-01',end:'2026-10-28'},{start:'2026-09-01',end:'2026-09-28'});
 assert.equal(r.items[0].reasons[0],'Ranks for main keyword “best honey”.');
});
