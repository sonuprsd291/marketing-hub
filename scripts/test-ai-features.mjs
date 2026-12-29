import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {AI_FEATURES,AI_FEATURE_IDS,parseToggles,featureOn,togglesFromForm,lockedCopy}=require('../lib/ai-features-rules.ts');
const {pickAlertsToExplain,pickExamples,alertFamily,explainPrompt,parseExplanation,storeExplanation,readExplanation,DAILY_EXPLAIN_CAP}=require('../lib/alert-explain-rules.ts');
const {alertForReport}=require('../lib/alert-notes.ts');
const {classifyFeature}=require('../lib/ai-usage-shared.ts');

test('every background AI feature is on until someone switches it off',()=>{
  assert.equal(new Set(AI_FEATURE_IDS).size,AI_FEATURES.length);
  for (const id of AI_FEATURE_IDS) assert.equal(featureOn(parseToggles(null),id),true,id);
  assert.equal(featureOn(parseToggles('not json'),'alert_explainer'),true,'a broken setting never switches features off');
  const t=parseToggles(JSON.stringify({alert_explainer:false,made_up:false,seo_ideas:'no'}));
  assert.deepEqual(t,{alert_explainer:false},'unknown keys and non-booleans are ignored');
  assert.equal(featureOn(t,'alert_explainer'),false);
});

test('the settings form saves every feature, ticked or not',()=>{
  const t=togglesFromForm(['seo_ideas','nonsense']);
  assert.equal(Object.keys(t).length,AI_FEATURES.length);
  assert.equal(t.seo_ideas,true);
  assert.equal(t.alert_explainer,false);
});

test('locked cards say what AI unlocks and where to turn it on',()=>{
  assert.match(lockedCopy('alert_explainer','no_ai').title,/Unlock alert explainer with AI/);
  assert.match(lockedCopy('alert_explainer','no_ai').body,/Settings → AI/);
  assert.match(lockedCopy('alert_explainer','off').title,/is off/);
});

const alert=(o)=>({id:'a',clientId:'c',type:'meta_cpl_spike',severity:'warning',message:'Meta CPL jumped',day:'2026-12-20',resolved:false,note:null,aiExplanation:null,...o});

test('only open, unexplained warning/critical alerts without a team reason are explained, critical first, capped',()=>{
  const list=[
    alert({id:'w1',day:'2026-12-21'}),
    alert({id:'c1',severity:'critical',day:'2026-12-19'}),
    alert({id:'info',severity:'info'}),
    alert({id:'done',resolved:true}),
    alert({id:'noted',note:'Paused on purpose'}),
    alert({id:'old',aiExplanation:'{}'}),
    alert({id:'w0',day:'2026-12-20'}),
  ];
  assert.deepEqual(pickAlertsToExplain(list).map((a)=>a.id),['c1','w1','w0']);
  assert.equal(pickAlertsToExplain(list,1).length,1);
  // Two texts change every day and there is room for two: the alert that waited longest still gets its turn, after new and critical ones.
  const at=(d)=>new Date(`2026-12-${d}T02:00:00Z`),daily=[alert({id:'d1',day:'2026-12-22',aiExplainedAt:at(22)}),alert({id:'d2',day:'2026-12-22',aiExplainedAt:at(22)}),alert({id:'waiting',day:'2026-12-10',aiExplainedAt:at(11)})];
  assert.equal(pickAlertsToExplain(daily,2)[0].id,'waiting');
  assert.deepEqual(pickAlertsToExplain([...daily,alert({id:'new',day:'2026-12-21'}),alert({id:'crit',severity:'critical',aiExplainedAt:at(22)})],3).map((a)=>a.id),['crit','new','waiting']);
  assert.ok(DAILY_EXPLAIN_CAP>0&&DAILY_EXPLAIN_CAP<=50,'the daily job has a sensible cost cap');
});

test('past team reasons on the same kind of alert teach the AI, same type first',()=>{
  assert.equal(alertFamily('meta_cpl_spike'),'meta_cpl');
  assert.equal(alertFamily('meta_cpl_high'),'meta_cpl');
  assert.equal(alertFamily('auto_undo:ab12cd34'),'auto_undo');
  const past=[{type:'meta_cpl_high',message:'x',note:'Diwali auction'},{type:'google_stopped',message:'y',note:'Billing'},{type:'meta_cpl_spike',message:'z',note:'New creative learning'}];
  assert.deepEqual(pickExamples({type:'meta_cpl_spike'},past).map((p)=>p.note),['New creative learning','Diwali auction']);
  const prompt=explainPrompt(alert({}),'Brand: Acme',['2026-12-18 Meta Ads: Raise budget 10%'],pickExamples({type:'meta_cpl_spike'},past));
  assert.match(prompt,/Brand: Acme/);
  assert.match(prompt,/Raise budget 10%/);
  assert.match(prompt,/→ Diwali auction/);
  assert.match(explainPrompt(alert({}),'Brand: Acme',[],[]),/none recorded[\s\S]*none yet/);
});

test('AI answers are checked before they are shown',()=>{
  assert.equal(parseExplanation(null),null);
  assert.equal(parseExplanation({why:'short',next:'Check the ad set'}),null,'too short to be useful');
  const e=parseExplanation({why:'  Budget was raised   10% two days ago, so the auction reset. ',next:'Hold the budget for three days.',confidence:'certain'});
  assert.equal(e.why,'Budget was raised 10% two days ago, so the auction reset.');
  assert.equal(e.confidence,'low','unknown confidence becomes low');
  assert.ok(parseExplanation({why:'x'.repeat(900),next:'Do one thing now.'}).why.length<=400);
  assert.deepEqual(readExplanation(storeExplanation(e)),e);
  assert.equal(readExplanation('{bad'),null);
  assert.equal(readExplanation(null),null);
});

test('reports use only the team reason, never the AI explanation',()=>{
  const a={message:'Meta CPL jumped',severity:'warning',note:null,aiExplanation:storeExplanation({why:'Auction got costlier after the budget change.',next:'Hold budget.',confidence:'medium'})};
  assert.equal(alertForReport(a),'Meta CPL jumped');
  assert.match(alertForReport({...a,note:'Paused on purpose'}),/EXPLAINED BY OUR TEAM: Paused on purpose/);
});

test('AI usage is labelled per feature',()=>{
  const {EXPLAIN_SYSTEM}=require('../lib/alert-explain-rules.ts');
  assert.equal(classifyFeature(EXPLAIN_SYSTEM,'x'),'Alert explainer');
});
