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

import fs from 'node:fs';import vm from 'node:vm';import ts from 'typescript';import {createRequire} from 'node:module';import * as rules from '../lib/page-analysis-rules.ts';import * as advicePage from '../lib/page-advice-rules.ts';
const require=createRequire(import.meta.url);
const load=(file,mocks)=>{const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:id=>id in mocks?mocks[id]:require(id),URL,Date,Promise,Set,Map,Error,String,Number,JSON,Math,Array,Object,RegExp,AbortSignal,console});return exports;};
const item={page:'https://brand.example/',clicks:4,prevClicks:9,impressions:300,ctr:1.3,position:7.5,score:0,reasons:['r'],suggestions:['Existing suggestion'],queries:[{query:'gable top cartons',clicks:4,impressions:100,position:2,ctr:4},{query:'gable top container market',clicks:0,impressions:162,position:15.9,ctr:0}],ctrFix:false};
const mocks=(over={})=>{const saved={};return {saved,m:{'server-only':{},'node:crypto':require('node:crypto'),'./ctr-rewriter':{clientPage:(c,v)=>{if(new URL(v).hostname!=='brand.example')throw new Error('other site');return v;}},'./safe-fetch':{safeFetch:async()=>({ok:true,status:200,url:'https://brand.example/',text:async()=>html})},'./ai':{brandContext:()=>'Brand',aiJson:async()=>({summary:'Thin page.',intent:'Buyers want sizes.',gaps:['No sizes'],actions:['Add a sizes section'],keep:['Clear H1']})},'./settings':{getSetting:async k=>saved[k]??null,setSetting:async(k,v)=>{saved[k]=v;}},'./page-analysis-rules':rules,'./page-advice-rules':advicePage,'./phrase-owners':{phraseOwners:async()=>({owners:[{phrase:'gable top container market',page:'https://brand.example/market/'}],mapped:true})},'./page-dates':{pageDates:async()=>({changed:'2026-12-24',lastVisit:new Date('2026-12-04T05:00:00Z')})},...over}};};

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

test('the AI is not told that a page Google never showed is at position 0', async () => {
  const asked=[],{m}=mocks({'./ai':{brandContext:()=>'',aiJson:async(_,text)=>{asked.push(text);return {};}}}),api=load('lib/page-analysis.ts',m),on={start:'2026-11-01',end:'2026-11-28'};
  await api.analysePage({id:'c1'},on,{...item,clicks:0,impressions:0,ctr:0,position:0,queries:[]});
  await api.analysePage({id:'c1'},on,item);
  assert.match(asked[0],/2026-11-28: 0 clicks \(was 9\), 0 impressions\.\n/);
  assert.match(asked[1],/2026-11-28: 4 clicks \(was 9\), 300 impressions, CTR 1\.3%, position 7\.5\.\n/);
});

test('no word-count, H2-count, link-count or FAQPage schema findings (not ranking factors)', () => {
  const o = outlinePage(html, 'https://brand.example/');
  const f = pageFindings(o, [], 'service');
  assert.ok(o.words < 150 && o.internalLinks < 3);
  assert.ok(!f.some((x) => /words of main content|H2 subheading|internal link|FAQPage/.test(`${x.text} ${x.fix}`)), JSON.stringify(f));
});

test('a search the keyword map gives to another page is linked, not covered; stale numbers are flagged', async () => {
  const {m}=mocks();const a=await load('lib/page-analysis.ts',m).analysePage({id:'c1'},{start:'a',end:'b'},item);
  const q=a.coverage.find(x=>x.query==='gable top container market');assert.equal(q.owner,'https://brand.example/market/');assert.equal(q.linked,false);
  assert.ok(a.findings.some(f=>f.area==='links'&&/belongs to \/market\//.test(f.text))&&!a.findings.some(f=>/not answered/.test(f.text)));
  assert.deepEqual({...a.behind},{changed:'2026-12-24',visit:'2026-12-04'});
});
test('only the ticked edits go into the draft', async () => {
  const {m}=mocks();const api=load('lib/page-analysis.ts',m),a=await api.analysePage({id:'c1'},{start:'a',end:'b'},item);
  assert.deepEqual([...api.withAnalysis(item,a,['Add a sizes section','not on the list']).suggestions],['Add a sizes section','Keep as is: Clear H1']);
  assert.deepEqual([...api.withAnalysis(item,null,[]).suggestions],[]);
});
const { checkAdvice, ownerLookup, readBehind } = advicePage;
test('searches in every script are checked', () => {
  const o = outlinePage('<main><h1>Water box</h1><h2>वाटर बॉक्स क्या है?</h2><p>वाटर बॉक्स एक कार्टन है।</p></main>', 'https://b.example/');
  const [yes, no] = queryCoverage(o, [{ query: 'वाटर बॉक्स', clicks: 0, impressions: 87, position: 6.7 }, { query: 'वाटर बोतल', clicks: 0, impressions: 40, position: 8 }]);
  assert.equal(yes.status, 'strong'); assert.equal(no.status, 'missing');
  const cov = queryCoverage(o, [{ query: 'वाटर बोतल', clicks: 0, impressions: 87, position: 6.7, excluded: true }]);
  assert.equal(cov.length, 1); assert.ok(pageFindings(o, cov).some((f) => f.text.includes('वाटर बोतल') && /leave it out/.test(f.text)));
});
test('advice leaves out what the page already has and follows the keyword map', () => {
  const o = outlinePage(`<main><table><tr><th>Water</th></tr><tr><td><a href="/a/">Kevala</a></td></tr><tr><td><a href="/b/">AlKind</a></td></tr></table><p><a href="/shop/">Shop</a> page text</p></main>`, 'https://b.example/x/');
  assert.deepEqual(o.tableRows, { rows: 2, linked: 2 });
  const owners = [{ phrase: 'boxed water', page: 'https://b.example/boxed-aqua/' }, { phrase: 'water box', page: 'https://b.example/x/' }], page = 'https://b.example/x/';
  const edits = (l, on = o) => checkAdvice(l, on, owners, page, true);
  assert.deepEqual(edits(['Turn the product names in the size and price table into links to each product page in the shop.', 'Link to /shop/ in the intro.']), []);
  const to = 'Link “boxed water” to /boxed-aqua/ instead of covering it here: your keyword map gives it to that page.';
  assert.deepEqual(edits(['Add an FAQ on boxed water.']), [to]);
  assert.deepEqual(edits(["Add short FAQs for 'boxed water' and 'drinking water box'. Use a plain definition."]), ["Add short FAQs for 'drinking water box'. Use a plain definition.", to]);
  assert.deepEqual(edits(["Add a section on 'water box' sizes.", 'Say why boxed water costs more than tap water.']), ["Add a section on 'water box' sizes.", 'Say why boxed water costs more than tap water.']);
  assert.deepEqual(edits(['Add an FAQ on boxed water.'], outlinePage('<main><p><a href="/boxed-aqua/">boxed water</a></p></main>', page)), []);
  assert.deepEqual(checkAdvice(["No FAQ on 'boxed water'.", 'No sizes listed.'], o, owners, page, false), ['No sizes listed.']);
  assert.equal(ownerLookup(owners, page)('Water boxed'), 'https://b.example/boxed-aqua/'); assert.equal(ownerLookup(owners, page)('water box'), null);
});
test('numbers older than the page are flagged only when Google has not been back', () => {
  assert.deepEqual(readBehind('2026-12-24', '2026-12-04T10:00:00Z'), { changed: '2026-12-24', visit: '2026-12-04' });
  assert.equal(readBehind('2026-12-24', '2026-12-26T10:00:00Z'), null); assert.equal(readBehind(null, '2026-12-04'), null);
});

test('each search gets one edit: a finding is dropped only when all its searches are already covered',()=>{
  const list=advicePage.editList(["Link “boxed water” to /boxed-aqua/.","Add an FAQ for 'drinking water box'."],["“Boxed water” belongs to /boxed-aqua/, and this page doesn't link there.","2 searches are not answered: “drinking water box”, “वाटर बॉक्स”.","The page has no H1. It's worth adding."]);
  assert.deepEqual(list.slice(2),["2 searches are not answered: “drinking water box”, “वाटर बॉक्स”.","The page has no H1. It's worth adding."]);
});
test("advice from the numbers is dropped once the page is read and turns out to follow it",async()=>{
  const {alreadyDone}=await import("../lib/page-analysis-rules.ts"),q=(o)=>[{query:"Tree pruning",position:12,impressions:900,inTitle:false,inH1:false,inHeadings:false,inBody:true,status:"partial",...o}];
  const cover="Cover “tree pruning” in a heading or the opening lines, only if the page really offers it (position 12.0, 900 impressions).",more="Strengthen the opening and headings around “tree pruning”, where the page already ranks (position 5.0).";
  assert.equal(alreadyDone(cover,q({})),false);assert.equal(alreadyDone(cover,q({inH1:true})),true);assert.equal(alreadyDone(cover,[]),false);
  assert.equal(alreadyDone(more,q({inH1:true})),false);assert.equal(alreadyDone(more,q({status:"strong"})),true);assert.equal(alreadyDone("Add internal links to this page.",q({status:"strong"})),false);
});
