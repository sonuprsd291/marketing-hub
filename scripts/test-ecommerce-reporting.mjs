import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {reportingFor,reportingDefaults,reportingSchema,businessTypeSchema,reportDue,purchaseStats}=require('../lib/client-reporting.ts');
const {emptyTotals}=require('../lib/metrics.ts');
const {renderReportHtml}=require('../lib/report-html.ts');
const load=(file,mocks)=>{const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:id=>id in mocks?mocks[id]:require(id),Date,Map,URLSearchParams,process:{env:{}},console});return exports;};
test('business presets and reporting choices survive validation; malformed settings are rejected',()=>{
  assert.ok(reportingDefaults('ecommerce').sections.includes('ecommerce'));
  assert.ok(!reportingFor({}).sections.includes('ecommerce'));
  assert.equal(businessTypeSchema.safeParse('ecommerce').success,true);
  assert.equal(businessTypeSchema.safeParse('unknown').success,false);
  assert.equal(reportingSchema.safeParse({sections:[],cadence:'both'}).success,false);
  assert.equal(reportingSchema.safeParse({sections:['ecommerce'],cadence:'daily'}).success,false);
  assert.deepEqual(reportingFor({reporting:{sections:['ecommerce'],cadence:'manual'}}),{sections:['ecommerce'],cadence:'manual'});
});
test('manual and monthly schedules do not generate weekly reports',()=>{
  const c={reporting:{sections:['ecommerce'],cadence:'manual'}};
  assert.equal(reportDue(c,'weekly'),false);assert.equal(reportDue(c,'monthly'),false);
  c.reporting.cadence='monthly';assert.equal(reportDue(c,'weekly'),false);assert.equal(reportDue(c,'monthly'),true);
});
test('ecommerce ratios use purchases and purchase revenue; missing denominators stay unavailable',()=>{
  assert.deepEqual(purchaseStats({purchases:10,purchaseRevenue:10000,sessions:500,spend:2000}),{aov:1000,purchaseRate:2,cpa:200,roas:5});
  assert.deepEqual(purchaseStats(emptyTotals()),{aov:null,purchaseRate:null,cpa:null,roas:null});
});
test('GA4 requests ecommerce purchases separately from generic key events',async()=>{
  const api=load('lib/integrations/google.ts',{'../google-scopes':load('lib/google-scopes.ts',{}),'../google-config':{getGoogleConfig:async()=>({})},'../settings':{getIntegration:async()=>({refreshToken:'refresh',accessToken:'test',expiresAt:new Date(Date.now()+60000)}),saveIntegration:async()=>{}},'./http':{jsonFetch:async(_service,_url,options)=>{
    assert.deepEqual(Array.from(options.json.metrics,m=>m.name),['sessions','totalUsers','keyEvents','totalRevenue','ecommercePurchases','purchaseRevenue']);
    return {rows:[{dimensionValues:[{value:'20261115'}],metricValues:[500,400,35,11000,10,10000].map(n=>({value:String(n)}))}]};
  }}});
  const [row]=await api.ga4Daily('123','2026-11-01','2026-11-15');assert.equal(row.purchases,10);assert.equal(row.keyEvents,35);assert.equal(row.purchaseRevenue,10000);
});
test('a report asks GA4 for one total of the period, not days to add up',async()=>{
  const sent=[];const api=load('lib/integrations/google.ts',{'../google-scopes':load('lib/google-scopes.ts',{}),'../google-config':{getGoogleConfig:async()=>({})},'../settings':{getIntegration:async()=>({refreshToken:'refresh',accessToken:'test',expiresAt:new Date(Date.now()+60000)}),saveIntegration:async()=>{}},'./http':{jsonFetch:async(_s,_u,o)=>{sent.push(o.json);return sent.length===1?{rows:[{metricValues:[348685,250000,35,11000,10,10000].map(n=>({value:String(n)}))}]}:{};}}});
  assert.deepEqual({...await api.ga4Totals('123','2026-12-01','2026-12-31')},{sessions:348685,users:250000,conversions:35,revenue:11000,purchases:10,purchaseRevenue:10000});
  assert.equal(sent[0].dimensions,undefined);
  assert.equal((await api.ga4Totals('123','2026-11-01','2026-11-30')).sessions,0);
});
test('Google purchase import filters conversion categories and aggregates purchase actions',async()=>{
  const api=load('lib/jobs/sync.ts',{'drizzle-orm':{},'../db':{},'../gsc-sync-math':{},'../gsc-store':{fillGsc:async()=>0},'../dates':{},'../integrations/meta':{},'../data-history':{recordSourceSync:async()=>{}},'../rank-tracker':{dailyRankCheck:async()=>null},'../service-config':{getBingKey:async()=>''},'../integrations/bing':{},'../site-connections':{syncStoreOrders:async()=>null},'../crm-sync':{syncSuiteLeads:async()=>null},'../store-orders':{syncOrderFacts:async()=>null},'../gbp':{syncGbp:async()=>null},'../merchant':{syncMerchant:async()=>null},'../linkedin':{syncLinkedin:async()=>null},'../integrations/google':{
    googleAdsSearch:async(_id,q)=>{assert.ok(q.includes("segments.conversion_action_category = 'PURCHASE'"));assert.ok(q.split("FROM")[0].includes("segments.conversion_action_category"));return [{segments:{date:'2026-11-15'},metrics:{conversions:2,conversionsValue:200}},{segments:{date:'2026-11-15'},metrics:{conversions:3,conversionsValue:600}}];},adsMetrics:m=>({conversions:m.conversions,revenue:m.conversionsValue})
  }});
  const rows=await api.googlePurchaseRows('123','2026-11-01','2026-11-15','daily');assert.equal(rows.get('2026-11-15').purchases,5);assert.equal(rows.get('2026-11-15').purchaseRevenue,800);
});
test('Meta purchase import does not double-count overlapping action aliases or call leads purchases',async()=>{
  const api=load('lib/integrations/meta.ts',{'../settings':{getIntegration:async()=>({accessToken:'test'})},'./http':{jsonFetch:async()=>({data:[{date_start:'2026-11-15',actions:[{action_type:'lead',value:'12'},{action_type:'omni_purchase',value:'3'},{action_type:'purchase',value:'3'}],action_values:[{action_type:'omni_purchase',value:'900'}]}]})}});
  const [row]=await api.metaDailyInsights('123','2026-11-01','2026-11-15');assert.equal(row.leads,12);assert.equal(row.purchases,3);assert.equal(row.revenue,900);
});
test('ecommerce report shows purchase KPIs without CPL and remains compatible with old report snapshots',()=>{
  const cur={...emptyTotals(),purchases:10,purchaseRevenue:10000,spend:2000,leads:90,sessions:500};
  const data={type:'weekly',client:{name:'Test D2C',currency:'INR',website:null,businessType:'ecommerce'},period:{start:'2026-11-01',end:'2026-11-07'},previous:{start:'2026-10-25',end:'2026-10-31'},seoPeriod:{start:'2026-11-01',end:'2026-11-07'},ecommerce:{cur,prev:emptyTotals(),spend:2000,previousSpend:0},meta:{cur,prev:emptyTotals(),campaigns:[]},social:{published:0},alerts:[]};
  const html=renderReportHtml({agency:'Agency',footer:null,data,summary:'',clientName:'Test D2C'});
  assert.ok(html.includes('Online store'));assert.ok(html.includes('Sales compared with spend'));assert.ok(html.includes('5.00 times'));assert.ok(!html.includes('Cost per lead'));assert.ok(!html.includes('Infinity'));assert.ok(!html.includes('NaN'));
  assert.ok(!/ROAS|CPA|GA4|attribut/i.test(html),'words a shop owner can use');assert.ok(!html.includes('₹0.00')&&!html.includes('>new<'),'no earlier data is not a 0');
  delete data.ecommerce;delete data.client.businessType;const old=renderReportHtml({agency:'Agency',footer:null,data,summary:'',clientName:'Old report'});assert.ok(old.includes('Cost per lead'));
});
test('report shows the SEO work done: fixes live, health, results, Bing, in plain words',()=>{
  const data={type:'weekly',client:{name:'Acme',currency:'INR',website:null},period:{start:'2026-11-01',end:'2026-11-07'},previous:{start:'2026-10-25',end:'2026-10-31'},seoPeriod:{start:'2026-11-01',end:'2026-11-07'},social:{published:0},alerts:[],
    seoWork:{verified:3,inProgress:1,items:[{page:'/about/',what:'SEO title',before:'About',after:'About Acme <Bottles>'},{page:'/blog/a/',what:'Page text improved',before:'2 sections rewritten',after:'New words'}],results:{pages:2,compared:2,unclear:0,clicks:14,improved:2,worse:0},health:{now:82,before:70,fixed:4,open:3},bing:{cur:{...emptyTotals(),clicks:9,impressions:300},prev:{...emptyTotals(),clicks:5,impressions:200}}}};
  const html=renderReportHtml({agency:'Agency',footer:null,data,summary:'',clientName:'Acme'});
  assert.match(html,/SEO work this period/);assert.match(html,/82\/100/);assert.match(html,/\+14/);assert.match(html,/Bing search/);
  assert.ok(html.includes('About Acme &lt;Bottles&gt;'),'escaped');assert.match(html,/and 1 more/);assert.match(html,/2 sections rewritten/);
  delete data.seoWork;assert.doesNotMatch(renderReportHtml({agency:'A',footer:null,data,summary:'',clientName:'Acme'}),/SEO work this period/);
});
