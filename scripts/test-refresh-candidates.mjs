import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import ts from 'typescript';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const load=(file,mocks={})=>{const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:id=>id in mocks?mocks[id]:require(id),URL,URLSearchParams,Date,FormData,Promise,Set,Map,Error,String,Number,JSON,Math,Array,Object,RegExp,console});return exports;};
const client={id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',website:'https://brand.example',gscSiteUrl:'sc-domain:brand.example'};
const pages=[{page:'https://brand.example/losing',clicks:10,prevClicks:50,impressions:500,ctr:1.2,position:6},{page:'https://brand.example/fine',clicks:90,prevClicks:80,impressions:900,ctr:10,position:2},{page:'https://other.example/x',clicks:1,prevClicks:60,impressions:900,ctr:0.1,position:5}];
const mocks=()=>({'server-only':{},'./target-keywords':{targetKeywords:async()=>[]},'./target-keywords-math':require('../lib/target-keywords-math.ts'),'./range-details':{seoForRange:async()=>({data:{pages}})},'./integrations/google':{gscQuery:async()=>[{keys:['https://brand.example/losing','best honey'],clicks:2,impressions:120,ctr:.02,position:11.2},{keys:['https://brand.example/losing','honey gift'],clicks:5,impressions:60,ctr:.08,position:4}]},'./opportunity-rules':{seoChecks:{declining:p=>p.prevClicks>=20&&p.clicks<p.prevClicks*0.7,ctr:p=>p.impressions>=100&&p.ctr<2&&p.position>=1.5&&p.position<=15},expectedCtr:()=>8},'./ctr-benchmark':{benchmarkCtr:()=>8},'./seo-anomaly-db':{clientImpressionAnomaly:async()=>({spike:false})},'./ctr-rewriter':{clientPage:(c,v)=>{if(new URL(v).hostname!=='brand.example')throw new Error('other');return v;}}});
test('refresh candidates explain why from evidence, skip healthy and other-site pages, and suggest additions',async()=>{
 const api=load('lib/refresh-candidates.ts',mocks());
 const r=await api.refreshCandidates(client,{start:'2026-10-01',end:'2026-10-28'},{start:'2026-09-01',end:'2026-09-28'});
 assert.equal(r.items.length,1);const i=r.items[0];assert.equal(i.page,'https://brand.example/losing');
 assert.ok(i.reasons.some(x=>x.includes('fell from 50 to 10')));assert.ok(i.reasons.some(x=>x.includes('CTR is')));assert.ok(i.ctrFix);
 assert.ok(i.suggestions.some(x=>x.includes('best honey')&&x.includes('11.2')));assert.ok(i.suggestions.some(x=>x.includes('CTR Rewriter')));
});
test('refresh candidates need Search Console',async()=>{
 const api=load('lib/refresh-candidates.ts',mocks());const r=await api.refreshCandidates({...client,gscSiteUrl:null},{start:'a',end:'b'},{start:'c',end:'d'});assert.equal(r.items.length,0);assert.ok(r.error);
});
