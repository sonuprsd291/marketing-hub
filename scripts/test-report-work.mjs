import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {outsideWork,shapeWork,workSentence,shorten,WORK_GROUPS,MAX_LOG_ITEMS}=require('../lib/report-work-rules.ts');
const {renderReportHtml}=require('../lib/report-html.ts');

const raw={
  tasks:[{day:'2026-11-03',what:'Diwali posts (Social media)',links:[{url:'https://x.com/a',label:'Post'}]},{day:'2026-11-20',what:'Rank audit (SEO)'}],
  ongoing:[{day:'2026-11-05',what:'Link building (SEO, every day)',detail:'3 guest posts',links:[{url:'https://example.com/p1',label:null}]}],
  website:[{day:'2026-11-10',what:'SEO title updated on /about',detail:'About Acme | Packaging'}],
  ads:[],
  social:[{day:'2026-11-12',what:'Instagram post',detail:'Festive offer…'}],
  reviews:[{day:'2026-11-01',what:'Replied to a 5-star review',detail:'Thank you!'}],
};
test('shapeWork drops empty groups, sorts newest first and counts in plain words',()=>{
  const w=shapeWork(raw);
  assert.equal(w.total,6);
  assert.deepEqual(w.groups.map(g=>g.key),['tasks','ongoing','website','social','reviews']);
  assert.deepEqual(w.groups[0].items.map(i=>i.day),['2026-11-20','2026-11-03']);
  assert.equal(w.brief[0].label,'2 tasks completed');
  assert.equal(w.brief[1].label,'1 day of ongoing work');
  assert.deepEqual(w.brief[0].examples,['Rank audit (SEO)','Diwali posts (Social media)']);
  assert.equal(shapeWork({tasks:[],ads:[]}),undefined);
  assert.equal(WORK_GROUPS.length,6);
});
test('the full log is capped per group but the brief keeps the real count',()=>{
  const many=Array.from({length:MAX_LOG_ITEMS+5},(_,i)=>({day:`2026-11-${String((i%28)+1).padStart(2,'0')}`,what:`Change ${i}`}));
  const w=shapeWork({website:many});
  assert.equal(w.groups[0].items.length,MAX_LOG_ITEMS);
  assert.equal(w.brief[0].n,MAX_LOG_ITEMS+5);
});
test('workSentence feeds the AI summary; shorten trims long text',()=>{
  assert.equal(workSentence(undefined),null);
  assert.match(workSentence(shapeWork(raw)),/^Work done by the agency this period: 2 tasks completed \(e\.g\. Rank audit \(SEO\); Diwali posts \(Social media\)\); 1 day of ongoing work/);
  assert.equal(shorten('  a   b  '),'a b');
  assert.equal(shorten('x'.repeat(130),20).length,20);
});
test('report shows a brief near the top and the full log at the end',()=>{
  const data={type:'monthly',client:{name:'Acme',currency:'INR',website:null},period:{start:'2026-11-01',end:'2026-11-30'},previous:{start:'2026-10-01',end:'2026-10-31'},seoPeriod:{start:'2026-11-01',end:'2026-11-30'},social:{published:0},alerts:[],work:shapeWork(raw),
    workDone:{done:1,byService:[],items:[{title:'Old style',service:'seo',day:'2026-11-02',links:[]}],ongoing:[],inProgress:0}};
  const html=renderReportHtml({agency:'DBS',footer:null,data,summary:'All good.',clientName:'Acme'});
  const brief=html.indexOf('What we did this month'),summary=html.indexOf('All good.'),log=html.indexOf('Everything we did this month'),glossary=html.indexOf('Plain-English guide');
  assert.ok(brief>0&&brief<summary,'brief sits above the summary');
  assert.ok(log>summary,'full log comes after the summary');
  assert.ok(glossary<0||log<glossary,'full log sits before the glossary');
  assert.match(html,/6 pieces of work completed/);
  assert.match(html,/Tasks completed \(2\)/);
  assert.match(html,/href="https:\/\/example\.com\/p1"/);
  assert.match(html,/3 guest posts/);
  assert.ok(!html.includes('Old style'),'old-style task table is replaced by the full log');
  const old=renderReportHtml({agency:'DBS',footer:null,data:{...data,work:undefined},summary:'',clientName:'Acme'});
  assert.ok(old.includes('Old style'),'reports stored before this change still render their task list');
});

test('work logged outside the Hub is one line per change, with every page and the reason',()=>{
  const row=(url,changedOn,note)=>({url,changedOn,note});
  const items=outsideWork([row('https://www.acme.in/cups/','2026-11-04','New size table'),row('https://acme.in/lids','2026-11-04','New size table '),row('https://acme.in/','2026-11-09',null)]);
  assert.deepEqual(items,[{day:'2026-11-04',what:'2 pages updated: /cups, /lids',detail:'New size table'},{day:'2026-11-09',what:'Page updated: /',detail:undefined}]);
  assert.match(outsideWork(Array.from({length:8},(_,i)=>row(`https://acme.in/p${i}`,'2026-11-04','x')))[0].what,/^8 pages updated: .*\/p4 and 3 more$/);
  assert.equal(shapeWork({website:items}).brief[0].label,'2 website changes');
});
