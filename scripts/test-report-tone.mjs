import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {toneSignals,toneBrief,clientFallback,teamFallback}=require('../lib/report-tone-rules.ts');
const {renderReportHtml,summaryHtml}=require('../lib/report-html.ts');
const {emptyTotals}=require('../lib/metrics.ts');

const t=(o)=>({...emptyTotals(),...o});
const period={start:'2026-11-23',end:'2026-11-29'},previous={start:'2026-11-16',end:'2026-11-22'};
const base=(o)=>({type:'weekly',client:{name:'Acme',currency:'INR',website:null,businessType:'lead_gen'},period,previous,seoPeriod:period,social:{published:0},alerts:[],...o});
const labels=(a)=>a.map((s)=>s.label);

test('a big drop in a key metric is major and is always in the client brief',()=>{
  const s=toneSignals(base({googleAds:{cur:t({spend:1000,leads:10,clicks:100,impressions:1000}),prev:t({spend:1000,leads:20,clicks:100,impressions:1000}),campaigns:[]}}));
  assert.ok(labels(s.major).includes('Google Ads leads'));
  assert.ok(labels(s.major).includes('Google Ads cost per lead'),'cost per lead doubled');
  assert.match(toneBrief(s),/MENTION EACH OF THESE ONCE[^\n]*Google Ads leads −50\.0%/);
});

test('small dips and dips on minor metrics stay out of the text',()=>{
  const s=toneSignals(base({seo:{cur:t({clicks:95,impressions:5000}),prev:t({clicks:100,impressions:8000}),topKeywords:[]}}));
  assert.deepEqual(labels(s.major),[]);
  assert.deepEqual(labels(s.minor).sort(),['Organic search clicks','Organic search impressions']);
  assert.match(toneBrief(s),/LEAVE THESE OUT OF THE TEXT[^\n]*Organic search clicks −5\.0%/);
});

test('a big swing on a tiny base is noise, not a major drop',()=>{
  const s=toneSignals(base({googleAds:{cur:t({spend:500,leads:1}),prev:t({spend:500,leads:2}),campaigns:[]}}));
  assert.deepEqual(labels(s.major).filter((l)=>l.endsWith('leads')),[]);
});

test('spend up while leads fell is flagged as major',()=>{
  const s=toneSignals(base({meta:{cur:t({spend:1300,leads:8}),prev:t({spend:1000,leads:12}),campaigns:[]}}));
  assert.ok(labels(s.major).includes('Meta Ads: spend up while leads fell'));
});

test('cost per lead going down is a win, not a drop',()=>{
  const s=toneSignals(base({meta:{cur:t({spend:1000,leads:20}),prev:t({spend:1000,leads:10}),campaigns:[]}}));
  assert.deepEqual(labels(s.wins).sort(),['Meta Ads cost per lead','Meta Ads leads']);
  assert.equal(s.major.length+s.minor.length,0);
});

test('a channel with no data in either period is never a drop',()=>{
  const s=toneSignals(base({meta:{cur:t({}),prev:t({spend:1000,leads:12}),campaigns:[]}}));
  assert.equal(s.major.length+s.minor.length+s.wins.length,0);
});

test('multi-business reports name the business on every signal',()=>{
  const s=toneSignals(base({businesses:[{name:'Shop A',data:base({seo:{cur:t({clicks:50}),prev:t({clicks:100}),topKeywords:[]}})}]}));
  assert.deepEqual(labels(s.major),['Shop A: Organic search clicks']);
});

test('the no-AI client summary leads with wins and lists big drops only as what we are improving',()=>{
  const s=toneSignals(base({seo:{cur:t({clicks:150,impressions:7900}),prev:t({clicks:100,impressions:8000}),topKeywords:[]},googleAds:{cur:t({spend:1000,leads:10}),prev:t({spend:1000,leads:20}),campaigns:[]}}));
  const md=clientFallback(s,['Organic search: 150 clicks.'],'week');
  assert.ok(md.indexOf('### Wins')<md.indexOf("### What we're improving"));
  assert.match(md,/Organic search clicks \+50\.0%/);
  assert.match(md,/Google Ads leads: we're working on this next week/);
  assert.doesNotMatch(md,/impressions −/,'the small impressions dip is not called out');
});

test('the team brief lists every drop, big and small',()=>{
  const s=toneSignals(base({seo:{cur:t({clicks:95,impressions:7000}),prev:t({clicks:100,impressions:8000}),topKeywords:[]},googleAds:{cur:t({spend:1000,leads:10}),prev:t({spend:1000,leads:20}),campaigns:[]}}));
  const md=teamFallback(s);
  for (const l of ['Google Ads leads −50.0%','Organic search clicks −5.0%','Organic search impressions −12.5%']) assert.ok(md.includes(l),l);
  assert.match(teamFallback({wins:[],minor:[],major:[]}),/Nothing got worse/);
});

test('the client HTML is built from the client summary only, never the team brief',()=>{
  const html=renderReportHtml({agency:'DBS',footer:null,data:base({}),summary:"### Wins\n- Leads up\n\n### What we're improving\n- Cost per lead",clientName:'Acme'});
  assert.doesNotMatch(html,/Team view|What went wrong|Client risk/);
  assert.match(summaryHtml("### What we're improving\n- x"),/#0d9488/,'its own calm colour, not the amber warning');
});
