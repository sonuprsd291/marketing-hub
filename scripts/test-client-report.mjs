import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {renderReportHtml}=require('../lib/report-html.ts');
const {emptyTotals}=require('../lib/metrics.ts');
const {leadOf,siblingsOf}=require('../lib/client-groups.ts');

const period={start:'2026-11-23',end:'2026-11-29'},previous={start:'2026-11-16',end:'2026-11-22'};
const totals=(o)=>({...emptyTotals(),...o});
const business=(name,leads)=>({type:'weekly',client:{name,currency:'INR',website:`https://${name.toLowerCase().replace(/\s+/g,'')}.com`,businessType:'lead_gen'},period,previous,seoPeriod:period,
  googleAds:{cur:totals({spend:1000,clicks:200,impressions:5000,leads}),prev:totals({spend:900,clicks:180,impressions:4800,leads:leads-2}),campaigns:[]},social:{published:1},alerts:[]});

test('a client with several businesses gets one report with a section per business',()=>{
  const data={type:'weekly',client:{name:'Gable Top Pak',currency:'INR',website:null,businessType:'lead_gen'},period,previous,seoPeriod:period,social:{published:3},alerts:[],
    businesses:[{id:'1',name:'Gable Top Pak',website:'https://gabletoppak.com',data:business('Gable Top Pak',12)},{id:'2',name:'Not A Pet Bottle',website:'https://www.notapetbottle.com/',data:business('Not A Pet Bottle',7)}]};
  const html=renderReportHtml({agency:'DBS',footer:null,data,summary:'### Summary\nBoth businesses grew.',clientName:'Gable Top Pak'});
  assert.match(html,/Gable Top Pak — Weekly Report/);
  assert.match(html,/2 businesses · Gable Top Pak · Not A Pet Bottle/);
  assert.equal((html.match(/>Business</g)||[]).length,2,'one heading per business');
  assert.match(html,/www\.notapetbottle\.com/);
  assert.equal((html.match(/Google Ads<\/h2>/g)||[]).length,2,'each business has its own channel table');
  assert.ok(html.indexOf('Both businesses grew.')<html.indexOf('>Business<'),'the shared summary comes before the business sections');
});

test('a single-business report renders exactly as before',()=>{
  const html=renderReportHtml({agency:'DBS',footer:null,data:business('Lass Natural',5),summary:'',clientName:'Lass Natural'});
  assert.doesNotMatch(html,/>Business</);
  assert.equal((html.match(/Google Ads<\/h2>/g)||[]).length,1);
});

test('the lead business carries the client report: the one named after the client, else the first A–Z',()=>{
  const b=(name,clientGroup=null)=>({name,clientGroup});
  const nss=[b('NSS Laptop Parts','NSS Laptop Service Center'),b('NSS Laptop Service Center')];
  assert.equal(leadOf(nss).name,'NSS Laptop Service Center');
  assert.equal(leadOf([b('Zed','Holding Co'),b('Alpha','Holding Co')]).name,'Alpha');
  const all=[...nss,b('Lass Natural'),b('Kevala Niru','Gable Top Pak'),b('Gable Top Pak')];
  assert.deepEqual(siblingsOf(all,b('NSS Laptop Parts','NSS Laptop Service Center')).map(x=>x.name),['NSS Laptop Parts','NSS Laptop Service Center']);
  assert.deepEqual(siblingsOf(all,b('Lass Natural')).map(x=>x.name),['Lass Natural']);
});
