import test from 'node:test';
import assert from 'node:assert/strict';
import { outlinePage, queryCoverage, pageFindings, pageScore, mentions } from '../lib/page-analysis-rules.ts';

const html = `<html><head><title>Gable Top Cartons | Brand</title><meta name="description" content="Gable top cartons for milk and juice."><script type="application/ld+json">{"@type":"Organization"}</script></head>
<body><header><nav><a href="/menu">Menu</a></nav></header><main><h1>Gable top cartons</h1><p>We make gable top cartons for dairy and juice brands in India.</p>
<h2>Sizes</h2><p>From 200 ml to 2 litre packs.</p><a href="/products">Products</a><a href="https://other.example/x">Ext</a><img src="a.jpg"><img src="b.jpg" alt="carton"></main><footer>Footer text</footer></body></html>`;

test('outline reads main content only, links, images and schema', () => {
  const o = outlinePage(html, 'https://brand.example/');
  assert.equal(o.title, 'Gable Top Cartons | Brand');
  assert.deepEqual(o.h1, ['Gable top cartons']);
  assert.equal(o.headings.length, 2);
  assert.equal(o.internalLinks, 1);
  assert.equal(o.externalLinks, 1);
  assert.equal(o.imagesNoAlt, 1);
  assert.deepEqual(o.schemaTypes, ['Organization']);
  assert.ok(!o.text.includes('Footer text') && !o.text.includes('Menu'));
});

test('query coverage marks covered, mentioned and missing searches', () => {
  const o = outlinePage(html, 'https://brand.example/');
  const c = queryCoverage(o, [{ query: 'gable top cartons', clicks: 5, impressions: 100, position: 2 }, { query: 'juice brands', clicks: 0, impressions: 20, position: 9 }, { query: 'gable top container market', clicks: 0, impressions: 162, position: 15.9 }]);
  assert.deepEqual(c.map((x) => x.status), ['strong', 'partial', 'missing']);
  assert.ok(mentions('Gable top carton sizes', 'gable top cartons'));
});

test('findings name the fix, put serious issues first and lower the score', () => {
  const o = outlinePage(html, 'https://brand.example/');
  const c = queryCoverage(o, [{ query: 'gable top container market', clicks: 0, impressions: 162, position: 15.9 }, { query: 'what is a gable top carton', clicks: 0, impressions: 30, position: 12 }]);
  const f = pageFindings(o, c, 'home');
  assert.ok(f.every((x) => x.fix));
  assert.ok(f.some((x) => x.text.includes('gable top container market')));
  assert.ok(f.some((x) => x.text.includes('no FAQ')));
  assert.ok(!f.some((x) => x.area === 'links'), 'link counts are not a finding');
  const rank = { high: 0, medium: 1, low: 2 };
  assert.ok(f.every((x, i) => i === 0 || rank[f[i - 1].severity] <= rank[x.severity]), 'serious issues first');
  assert.ok(pageScore(f) < 100 && pageScore([]) === 100);
});

test('noindex and missing title are high severity', () => {
  const o = outlinePage('<html><head><meta name="robots" content="noindex"></head><body><main><p>x</p></main></body></html>', 'https://brand.example/a');
  const f = pageFindings(o, []);
  assert.ok(f.filter((x) => x.severity === 'high').length >= 2);
});

import fs from 'node:fs';import vm from 'node:vm';import ts from 'typescript';import {createRequire} from 'node:module';import * as rules from '../lib/page-analysis-rules.ts';
const require=createRequire(import.meta.url);
const load=(file,mocks)=>{const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:id=>id in mocks?mocks[id]:require(id),URL,Date,Promise,Set,Map,Error,String,Number,JSON,Math,Array,Object,RegExp,AbortSignal,console});return exports;};
const item={page:'https://brand.example/',clicks:4,prevClicks:9,impressions:300,ctr:1.3,position:7.5,score:0,reasons:['r'],suggestions:['Existing suggestion'],queries:[{query:'gable top cartons',clicks:4,impressions:100,position:2,ctr:4},{query:'gable top container market',clicks:0,impressions:162,position:15.9,ctr:0}],ctrFix:false};
const mocks=(over={})=>{const saved={};return {saved,m:{'server-only':{},'node:crypto':require('node:crypto'),'./ctr-rewriter':{clientPage:(c,v)=>{if(new URL(v).hostname!=='brand.example')throw new Error('other site');return v;}},'./safe-fetch':{safeFetch:async()=>({ok:true,status:200,url:'https://brand.example/',text:async()=>html})},'./ai':{brandContext:()=>'Brand',aiJson:async()=>({summary:'Thin page.',intent:'Buyers want sizes.',gaps:['No sizes'],actions:['Add a sizes section'],keep:['Clear H1']})},'./settings':{getSetting:async k=>saved[k]??null,setSetting:async(k,v)=>{saved[k]=v;}},'./page-analysis-rules':rules,...over}};};

test('analysis reads the live page, saves it, and feeds the draft', async () => {
  const {saved,m}=mocks();const api=load('lib/page-analysis.ts',m);
  const a=await api.analysePage({id:'c1'},{start:'2026-11-01',end:'2026-11-28'},item);
  assert.equal(a.facts.h1,'Gable top cartons');
  assert.ok(a.coverage.find(q=>q.query==='gable top container market').status==='missing');
  assert.deepEqual(a.ai.actions,['Add a sizes section']);
  assert.equal(Object.keys(saved).length,1);
  assert.equal((await api.savedPageAnalysis('c1',item.page)).score,a.score);
  const merged=api.withAnalysis(item,a);
  assert.ok(merged.suggestions.includes('Existing suggestion')&&merged.suggestions.includes('Add a sizes section')&&merged.suggestions.includes('Keep as is: Clear H1'));
});

test('analysis still saves the checks when AI fails, and explains an unreachable page in plain English', async () => {
  const {m}=mocks({'./ai':{brandContext:()=>'',aiJson:async()=>{throw new Error('AI request failed: 500');}}});
  const a=await load('lib/page-analysis.ts',m).analysePage({id:'c1'},{start:'a',end:'b'},item);
  assert.equal(a.ai,null);assert.ok(a.aiError&&a.findings.length);
  const down=mocks({'./safe-fetch':{safeFetch:async()=>{throw new Error('getaddrinfo ENOTFOUND brand.example');}}});
  await assert.rejects(load('lib/page-analysis.ts',down.m).analysePage({id:'c1'},{start:'a',end:'b'},item),e=>/could not be reached/.test(e.message)&&!/ENOTFOUND/.test(e.message));
  await assert.rejects(load('lib/page-analysis.ts',m).analysePage({id:'c1'},{start:'a',end:'b'},{...item,page:'https://evil.example/'}),/other site/);
});

test('no word-count, H2-count, link-count or FAQPage schema findings (not ranking factors)', () => {
  const o = outlinePage(html, 'https://brand.example/');
  const f = pageFindings(o, [], 'service');
  assert.ok(o.words < 150 && o.internalLinks < 3);
  assert.ok(!f.some((x) => /words of main content|H2 subheading|internal link|FAQPage/.test(`${x.text} ${x.fix}`)), JSON.stringify(f));
});
