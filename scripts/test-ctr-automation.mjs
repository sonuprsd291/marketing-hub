import {adviceStub} from './fixtures/advice-stub.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import ts from 'typescript';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const load=(file,mocks={})=>{mocks={...adviceStub(),...mocks};const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:id=>id in mocks?mocks[id]:require(id),URL,URLSearchParams,Date,FormData,fetch:(...a)=>globalThis.__fetch(...a),AbortSignal,Promise,Set,Map,Error,String,Number,JSON,Math,Array,Object,RegExp,console,setTimeout});return exports;};
const client={id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',website:'https://brand.example',gscSiteUrl:'sc-domain:brand.example',name:'Brand'};
const mocks={'server-only':{},'./onpage/verify':require('../lib/onpage/verify.ts'),'./target-keywords':{targetKeywords:async()=>[]},'./target-keywords-math':require('../lib/target-keywords-math.ts'),'./onpage/changes':{proposeChange:async()=>({})},'./autopilot-advance':{advanceChanges:async()=>({})},'drizzle-orm':{},'./db':{},'./editorial-policy':{},'./range-details':{},'./opportunity-rules':{},'./seo-anomaly-db':{clientImpressionAnomaly:async()=>({spike:false})},'./safe-fetch':{safeFetch:(...a)=>globalThis.__fetch(...a)},'./ctr-done':{completedCtrPages:async()=>new Set(),titleGuard:async()=>({recent:new Set(),block:()=>null})},'./seo-insights-math':{brandTerms:()=>[],isBranded:()=>false},'./ctr-helpers':require('../lib/ctr-helpers.ts'),'./ctr-rewriter':{pageKeywordOptions:async()=>[],clientPage:(c,v)=>{const u=new URL(v);if(u.hostname!=='brand.example')throw new Error('other');return u.toString();},ctrEvidence:async()=>({}),writeCtrVariants:async()=>({})}};
const page='<html><head><title>Fresh Honey Jars &amp; Gifts</title><meta name="description" content="Raw honey jars."></head><body><script>x=1</script><h1>Honey</h1><p>'+'Locally sourced raw honey in glass jars for gifting and daily use. '.repeat(4)+'</p></body></html>';
test('automation reads the live page title, description and visible text only from the client site',async()=>{
 globalThis.__fetch=async url=>({ok:true,url:String(url),text:async()=>page});
 const api=load('lib/ctr-automation.ts',mocks);const r=await api.readPageSnippet(client,'https://brand.example/honey');
 assert.equal(r.title,'Fresh Honey Jars & Gifts');assert.equal(r.description,'Raw honey jars.');assert.ok(r.text.includes('Locally sourced raw honey')&&!r.text.includes('x=1'));
 await assert.rejects(()=>api.readPageSnippet(client,'https://other.example/honey'));
});
test('automation rejects unreadable pages and cross-site redirects',async()=>{
 const api=load('lib/ctr-automation.ts',mocks);
 globalThis.__fetch=async url=>({ok:false,url:String(url),text:async()=>''});await assert.rejects(()=>api.readPageSnippet(client,'https://brand.example/a'),/PAGE_UNREADABLE/);
 globalThis.__fetch=async()=>({ok:true,url:'https://evil.example/x',text:async()=>page});await assert.rejects(()=>api.readPageSnippet(client,'https://brand.example/a'));
});
test('automation never re-suggests pages whose rewrite is already done, or whose title any tool changed recently',async()=>{
 const pages=['https://brand.example/done','https://brand.example/recent','https://brand.example/open'].map(p=>({page:p,impressions:900,ctr:.5,position:8}));
 const api=load('lib/ctr-automation.ts',{...mocks,'drizzle-orm':{and:()=>0,eq:()=>0,gte:()=>0,lt:()=>0},'./db':{db:{select:()=>({from:()=>({where:async()=>[]})})},clients:{},contentIdeas:{},ctrAutomations:{},ctrAutoRuns:{}},'./editorial-policy':{localDay:()=>'2026-11-25',shiftDay:d=>d},'./range-details':{seoForRange:async()=>({data:{pages}})},'./opportunity-rules':{seoChecks:{ctr:()=>true}},'./ctr-done':{completedCtrPages:async()=>new Set(['brand.example/done']),titleGuard:async()=>({recent:new Set(['brand.example/recent']),block:()=>null})}});
 const r=await api.ctrCandidates(client,new Date('2026-11-25T00:00:00Z'));
 assert.deepEqual(r.pages,['https://brand.example/open']);
});
