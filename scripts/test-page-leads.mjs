import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {landingPage,isEnquiryEvent,hasPages,pageLeads,pageLeadsLine,withReadDays,MAX_ROWS}=require('../lib/page-leads-rules.ts');
const {renderReportHtml}=require('../lib/report-html.ts');

const site='https://www.example.com';
const lead=(page,n,search=true,won=0)=>({page,search,n,won});
const clicks=(cur,prev=cur)=>{const f=(o)=>Object.entries(o).map(([p,c])=>({page:site+p,clicks:c}));return {cur:f(cur),prev:f(prev)}};

test('one spelling per page, and nothing personal in it',()=>{
  for(const s of ['/Paper-Cups/','/paper-cups?utm_source=x&email=a@b.com','https://example.com/paper-cups#form','https://www.example.com//paper-cups/index.html']) assert.equal(landingPage(s,site),'/paper-cups');
  assert.equal(landingPage('/',site),'/');
  assert.equal(landingPage('/index.php',site),'/');
  assert.equal(landingPage('https://offers.example.com/cups/',site),'offers.example.com/cups','another host keeps its name');
  assert.equal(landingPage('/100%-paper',site),'/100%-paper','a bad escape does not break the report');
  for(const s of [null,'','(not set)','(other)','contact form','/thanks/a@b.com','/thanks/a%40b.com']) assert.equal(landingPage(s,site),null);
});

test('shopping steps and browsing are not enquiries',()=>{
  for(const e of ['generate_lead','form_submit','whatsapp_click','phone_call','contact']) assert.ok(isEnquiryEvent(e),e);
  for(const e of ['purchase','add_to_cart','page_view','scroll','session_start','form_start']) assert.ok(!isEnquiryEvent(e),e);
});

test('counts per page across spellings and channels, with the rest reported as having no page',()=>{
  const r=pageLeads({source:'crm',website:site,cur:[lead('/cups/',3,true,1),lead('/cups?gclid=1',2,false),lead('/',1),lead(null,4,false)],prev:[lead('/cups',2)],clicks:clicks({'/cups/':40,'/':10})});
  assert.deepEqual(r.rows[0],{page:'/cups',clicks:40,leads:5,prevLeads:2,search:3,won:1,worked:false});
  assert.deepEqual([r.total,r.prevTotal,r.search,r.noPage],[10,2,4,4]);
  assert.equal(r.rows.reduce((n,x)=>n+x.leads,0)+r.noPage,r.total,'every enquiry is counted once');
});

test('no page known in either period means no section',()=>{
  assert.equal(pageLeads({source:'crm',website:site,cur:[lead(null,9)],prev:[],clicks:clicks({'/cups':500})}),null);
  assert.equal(hasPages([lead(null,9),lead('(not set)',2)]),false);
  assert.equal(hasPages([lead('/cups',1)]),true);
});

test('pages we worked on are listed even with no enquiries',()=>{
  const r=pageLeads({source:'crm',website:site,cur:[lead('/cups',5)],prev:[],clicks:null,worked:[`${site}/bowls/`,`${site}/cups`]});
  assert.deepEqual(r.rows.map(x=>[x.page,x.leads,x.worked,x.clicks]),[['/cups',5,true,null],['/bowls',0,true,null]]);
  assert.match(pageLeadsLine(r),/Pages we worked on with none yet: \/bowls\./);
});

test('without data for the period before nothing is compared, and no clicks are shown when Google had none for any page',()=>{
  const r=pageLeads({source:'ga4',website:site,cur:[lead('/cups',5),lead('/lids',1)],prev:[],clicks:{cur:[],prev:[]},worked:[`${site}/cups`]});
  assert.deepEqual(r.rows.map(x=>x.clicks),[null,null]);
  assert.equal(pageLeadsLine(r,false),'Goal completions by landing page: /cups 5 (a page we worked on); /lids 1. Total 6, 6 of them from search.');
  assert.equal(pageLeadsLine(r),'Goal completions by landing page: /cups 5 (previous 0, a page we worked on); /lids 1 (previous 0). Total 6 (previous 0), 6 of them from search.');
});

test('a quiet page needs enough clicks, both periods empty, and tracking that can be trusted',()=>{
  const c=clicks({'/lids':80,'/bowls':30,'/cups':90,'/old':90,'/blog/how-cups-are-made':400,'/privacy-policy':300});
  const base={source:'crm',website:site,cur:[lead('/cups',6)],prev:[lead('/old',1)],clicks:c};
  assert.deepEqual(pageLeads(base).quiet,[{page:'/lids',clicks:80}],'too few clicks, an earlier enquiry, an article and a policy page are left out');
  assert.deepEqual(pageLeads({...base,cur:[lead('/cups',6),lead(null,20)]}).quiet,[],'most enquiries have no page');
  assert.deepEqual(pageLeads({...base,cur:[lead('/cups',2)]}).quiet,[],'too few enquiries to judge');
  assert.deepEqual(pageLeads({...base,clicks:null}).quiet,[]);
});

test('enquiries for days the CRM was not read are missing, not none',()=>{
  const r={cur:{start:'2026-11-01',end:'2026-11-30'},prev:{start:'2026-10-02',end:'2026-10-31'}},to=(day)=>({from:null,to:day});
  const counted=(cur,prev)=>pageLeads({source:'crm',website:site,cur:cur?[lead('/a',cur)]:[],prev:prev?[lead('/a',prev)]:[],clicks:clicks({'/b':120})});
  const read=(d,suite,other=[])=>{const x=withReadDays(d,r,[suite,...other].filter(Boolean),suite);return [x.known,x.missing,x.quiet.length];};
  assert.deepEqual(read(counted(6,4),to('2026-11-30')),[undefined,undefined,1]);
  assert.deepEqual(read(counted(0,6),to('2026-12-01')),[undefined,undefined,1],'read, and there were none');
  assert.deepEqual(read(counted(6,4),to('2026-11-20')),[undefined,'Enquiries after 20 Nov 2026 can be missing',0],'a page is not called quiet on days nobody read');
  assert.deepEqual(read(counted(0,6),to('2026-10-31'))[0],{now:false,before:true},'not one day of the period was read');
  assert.deepEqual(read(counted(6,0),{from:'2026-11-01',to:'2026-12-01'})[0],{now:true,before:false});
  assert.deepEqual(read(counted(0,6),undefined),[{now:false,before:true},undefined,1],'the CRM is not connected any more');
  assert.deepEqual(read(counted(6,4),to('2026-12-01'),[to('2026-11-25')])[1],'Enquiries after 25 Nov 2026 can be missing','IndiaMART is part of the total');
  const week=(from,end)=>({from:null,to:'2026-12-01',gap:{from,to:end}});
  assert.deepEqual(read(counted(6,4),to('2026-12-01'),[week('2026-11-10','2026-11-20')]).slice(1),['Some enquiries can be missing',0],'IndiaMART missed some days in between');
  assert.deepEqual(read(counted(6,4),to('2026-12-01'),[week('2026-10-10','2026-10-20')]).slice(1),[undefined,1],'not in this period');
  const never=(d,...other)=>{const x=withReadDays(d,r,[null,...other],undefined);return [x.known,x.missing,x.quiet.length];};
  assert.deepEqual(never(counted(6,4)),[undefined,'Some enquiries can be missing',0],'linked and never read: these are from the address it had before');
  assert.deepEqual(never(counted(0,6),to('2026-11-25')),[{now:false,before:true},'Some enquiries can be missing',0],'IndiaMART was read, the Business Suite was not');
  assert.equal(pageLeadsLine(withReadDays(counted(6,4),r,[null],undefined)),'Enquiries by landing page: /a 6. Total 6, 6 of them from search. Some enquiries can be missing: unknown, not 0.');
  assert.equal(pageLeadsLine(withReadDays(counted(6,4),r,[to('2026-11-20')],to('2026-11-20'))),'Enquiries by landing page: /a 6. Total 6, 6 of them from search. Enquiries after 20 Nov 2026 can be missing: unknown, not 0.','and nothing is compared');
});

test('long lists are cut and say so',()=>{
  const r=pageLeads({source:'ga4',website:site,cur:Array.from({length:MAX_ROWS+3},(_,i)=>lead(`/p${i}`,i+1)),prev:[],clicks:null});
  assert.equal(r.rows.length,MAX_ROWS); assert.equal(r.more,3); assert.equal(r.rows[0].leads,MAX_ROWS+3);
});

const period={start:'2026-11-01',end:'2026-11-30'};
const render=(pageLeadsData)=>renderReportHtml({agency:'DBS',footer:null,summary:'',clientName:'Acme',data:{type:'monthly',client:{name:'Acme',currency:'INR',website:site},period,previous:period,seoPeriod:period,social:{published:0},alerts:[],...(pageLeadsData?{pageLeads:pageLeadsData}:{})}});
test('the report shows the table, escapes page names and skips what is not known',()=>{
  const html=render(pageLeads({source:'crm',website:site,cur:[lead('/<b>x',6,true,2),lead(null,1)],prev:[],clicks:clicks({'/lids':120}),worked:[`${site}/lids`]}));
  assert.match(html,/Enquiries by page/); assert.match(html,/&lt;b&gt;x/); assert.doesNotMatch(html,/<b>x/);
  assert.match(html,/we worked on this/); assert.match(html,/>Won</); assert.match(html,/1 of 7 came without a page/);
  assert.match(html,/Visited from Google, no enquiries yet/);
  const ga=render(pageLeads({source:'ga4',website:site,cur:[lead('/cups',6)],prev:[],clicks:null}));
  assert.match(ga,/Goal completions by page/); assert.doesNotMatch(ga,/Google clicks|>Won</);
  assert.doesNotMatch(render(null),/by page/,'older reports look the same');
});
