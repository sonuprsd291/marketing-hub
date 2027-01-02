import {adviceStub} from './fixtures/advice-stub.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const require=createRequire(import.meta.url);
const {selectedRange,validDay,timestampBounds,dateScopedHref}=require('../lib/date-range.ts');
const {shift,today}=require('../lib/dates.ts');
const {differenceInCalendarDays}=require('date-fns');
test('inclusive custom dates compare against an equal preceding period, including leap day',()=>{
 const r=selectedRange({range:'custom',start:'2024-02-28',end:'2024-03-01'});
 assert.deepEqual(r.current,{start:'2024-02-28',end:'2024-03-01'});assert.equal(r.days,3);
 assert.deepEqual(r.previous,{start:'2024-02-25',end:'2024-02-27'});
 const bounds=timestampBounds(r.current);assert.equal(differenceInCalendarDays(bounds.end,bounds.start),3);
});
test('invalid, reversed, excessive and future ranges fail safely rather than changing query bounds',()=>{
 for(const [start,end] of [['2024-02-30','2024-03-01'],['2024-03-02','2024-03-01'],['2020-01-01','2024-03-01'],[today(),shift(today(),1)]])assert.ok(selectedRange({range:'custom',start,end}).warning);
 assert.equal(validDay('2024-02-29'),true);assert.equal(validDay('2023-02-29'),false);
 assert.ok(selectedRange({range:"custom",start:"2024-01-01' OR 1=1--",end:'2024-03-01'}).warning);
});
test('presets cover complete days; social planning supports future dates explicitly',()=>{
 for(const days of [7,30,90]){const r=selectedRange({range:String(days)});assert.equal(r.days,days);assert.equal(r.current.end,shift(today(),-1));assert.equal(r.previous.end,shift(r.current.start,-1));}
 const future=selectedRange({range:'upcoming'},7,true);assert.equal(future.current.start,today());assert.equal(future.current.end,shift(today(),6));
 assert.equal(selectedRange({range:'custom',start:today(),end:shift(today(),6)},7,true).warning,null);
});
test('dates survive navigation without overwriting an explicit period or leaking onto configuration and report snapshots',()=>{
 const query='client=abc&range=custom&start=2024-01-01&end=2024-01-31';
 for(const route of ['/dashboard','/ads','/seo','/social','/content','/reports','/alerts','/automation','/results','/profit','/clients/uuid']){const url=new URL(dateScopedHref(route,query),'https://hub.local');assert.equal(url.searchParams.get('start'),'2024-01-01');assert.equal(url.searchParams.get('end'),'2024-01-31');}
 assert.equal(dateScopedHref('/ads?range=7',query),'/ads?range=7');
 for(const route of ['/settings','/clients/new','/clients/uuid/edit','/reports/snapshot','https://example.com'])assert.equal(dateScopedHref(route,query),route);
});
function load(file,mocks){mocks={...adviceStub(),...mocks};const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:id=>{if(id in mocks)return mocks[id];throw Error('Unexpected '+id)},Map,Promise});return exports;}
test('campaign detail requests use the selected period for both platforms, without relabeling fixed snapshots',async()=>{
 const calls=[];
 const metrics={campaignId:'1',name:'test',status:'ACTIVE',spend:12,impressions:100,clicks:2,revenue:30,purchases:1};
 const api=load('lib/range-details.ts',{'server-only':{},'./target-keywords':{targetKeywords:async()=>[]},'./gsc-sync-math':require('../lib/gsc-sync-math.ts'),'./target-keywords-math':require('../lib/target-keywords-math.ts'),'./ctr-benchmark':require('../lib/ctr-benchmark.ts'),'./seo-insights-math':{brandTerms:()=>[],clientBrandTerms:()=>[],isBranded:()=>false},'./integrations/meta':{metaCampaignInsights:async(...args)=>{calls.push(args);return [{...metrics,leads:2}]}},'./integrations/google':{gscQuery:async()=>[]},'./jobs/sync':{googleAdsCampaigns:async(...args)=>{calls.push(args);return [{...metrics,conversions:3,purchaseRevenue:20}]}},'./asset-memo':{memoAssets:(_key,fn)=>fn()},'./opportunity-rules':require('../lib/opportunity-rules.ts'),'./seo-number-rules':require('../lib/seo-number-rules.ts'),'./search-dates':{searchDates:async(_,current,previous)=>({current,previous,until:null})}});
 const result=await api.campaignsForRange({metaAdAccountId:'meta-id',googleAdsCustomerId:'google-id'},{start:'2024-01-01',end:'2024-01-31'});
 assert.deepEqual(calls,[['meta-id','2024-01-01','2024-01-31'],['google-id','2024-01-01','2024-01-31']]);assert.equal(result.rows.length,2);assert.equal(result.rows[0].purchaseRevenue,30);assert.equal(result.rows[1].purchaseRevenue,20);
});
test('SEO detail and comparison requests use the exact selected periods',async()=>{
 const calls=[];
 const api=load('lib/range-details.ts',{'server-only':{},'./target-keywords':{targetKeywords:async()=>[]},'./gsc-sync-math':require('../lib/gsc-sync-math.ts'),'./target-keywords-math':require('../lib/target-keywords-math.ts'),'./ctr-benchmark':require('../lib/ctr-benchmark.ts'),'./seo-insights-math':{brandTerms:()=>[],clientBrandTerms:()=>[],isBranded:()=>false},'./integrations/meta':{},'./integrations/google':{gscQuery:async(site,query)=>{calls.push({site,...query});return [{keys:['term'],clicks:5,impressions:100,ctr:.05,position:6}]}},'./jobs/sync':{},'./asset-memo':{memoAssets:(_key,fn)=>fn()},'./opportunity-rules':require('../lib/opportunity-rules.ts'),'./seo-number-rules':require('../lib/seo-number-rules.ts'),'./search-dates':{searchDates:async(_,current,previous)=>({current,previous,until:null})}});
 const r=await api.seoForRange({gscSiteUrl:'https://example.com/'},{start:'2024-02-01',end:'2024-02-29'},{start:'2024-01-03',end:'2024-01-31'});
 assert.equal(calls.length,4);assert.equal(calls[0].startDate,'2024-02-01');assert.equal(calls[1].startDate,'2024-01-03');assert.equal(calls[2].dimensions[0],'page');assert.equal(r.data.keywords[0].prevClicks,5);
});
test('days Google has not sent yet are left out of both periods, and the page is told which days it got',async()=>{
 const calls=[],cut={current:{start:'2024-02-01',end:'2024-02-26'},previous:{start:'2024-01-03',end:'2024-01-28'},until:'2024-02-26'};
 const api=load('lib/range-details.ts',{'server-only':{},'./target-keywords':{targetKeywords:async()=>[]},'./gsc-sync-math':require('../lib/gsc-sync-math.ts'),'./target-keywords-math':require('../lib/target-keywords-math.ts'),'./ctr-benchmark':require('../lib/ctr-benchmark.ts'),'./integrations/meta':{},'./integrations/google':{gscQuery:async(_site,query)=>{calls.push(`${query.startDate} ${query.endDate}`);return []}},'./jobs/sync':{},'./asset-memo':{memoAssets:(_key,fn)=>fn()},'./opportunity-rules':require('../lib/opportunity-rules.ts'),'./seo-number-rules':require('../lib/seo-number-rules.ts'),'./search-dates':{searchDates:async()=>cut}});
 const r=await api.seoForRange({gscSiteUrl:'https://example.com/'},{start:'2024-02-01',end:'2024-02-29'},{start:'2024-01-03',end:'2024-01-31'});
 assert.deepEqual([...new Set(calls)].sort(),['2024-01-03 2024-01-28','2024-02-01 2024-02-26']);assert.equal(r.data.dates,cut);
});

test('charts distinguish a missing imported day from a recorded zero',()=>{
  const {toChart,emptyTotals}=require('../lib/metrics.ts');
  const points=toChart([{...emptyTotals(),date:'2024-01-02',source:'ga4'}],{start:'2024-01-01',end:'2024-01-03'},{purchases:t=>t.purchases});
  assert.deepEqual(points.map(p=>p.purchases),[null,0,null]);
});
test('compare with the same period last year, including leap day',()=>{
  const r=selectedRange({range:'custom',start:'2024-02-01',end:'2024-02-29',compare:'year'});
  assert.equal(r.compareKey,'year');
  assert.deepEqual(r.previous,{start:'2023-02-01',end:'2023-02-28'});
  assert.equal(r.compareLabel,'Same period last year');
  assert.equal(r.warning,null);
});
test('compare with custom past dates, and fall back safely on bad ones',()=>{
  const r=selectedRange({range:'30',compare:'custom',cstart:'2025-10-20',cend:'2025-11-18'});
  assert.equal(r.compareKey,'custom');
  assert.deepEqual(r.previous,{start:'2025-10-20',end:'2025-11-18'});
  for(const [cstart,cend] of [['2025-11-18','2025-10-20'],['2025-02-30','2025-03-01'],['2020-01-01','2024-03-01'],[today(),shift(today(),1)],["2025-01-01' OR 1=1",'2025-01-31']]){
    const bad=selectedRange({range:'30',compare:'custom',cstart,cend});
    assert.equal(bad.compareKey,'previous');
    assert.equal(bad.previous.end,shift(bad.current.start,-1));
    assert.ok(bad.warning);
  }
  assert.equal(selectedRange({range:'30',compare:'nonsense'}).compareKey,'previous');
});
test('compare choice is kept when moving between pages',()=>{
  const href=dateScopedHref('/seo/insights?client=x','?range=90&compare=custom&cstart=2025-01-01&cend=2025-03-31');
  const q=new URL(href,'https://h.local').searchParams;
  assert.equal(q.get('compare'),'custom');assert.equal(q.get('cstart'),'2025-01-01');assert.equal(q.get('range'),'90');
});
test('comparison chart points line up day by day',()=>{
  const {alignComparison}=require('../lib/date-range.ts');
  const out=alignComparison([{date:'12-01',clicks:5},{date:'12-02',clicks:7},{date:'12-03',clicks:1}],[{date:'11-01',clicks:3},{date:'11-02',clicks:null}],['clicks']);
  assert.deepEqual(out.map(p=>p.prev_clicks),[3,null,null]);
  assert.equal(out[0].prev_date,'11-01');
  assert.equal(out[2].prev_date,undefined);
});

test('today is the India date, whatever the machine time zone', () => {
 const ist = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
 assert.equal(today(), ist);
 assert.match(today(), /^\d{4}-\d{2}-\d{2}$/);
 const month = selectedRange({ range: 'month' }).current;
 assert.equal(month.start, `${ist.slice(0, 7)}-01`);
 assert.equal(month.end, ist);
});
