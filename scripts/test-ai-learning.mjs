import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const L=require('../lib/ai-learning-rules.ts');
const {classifyFeature}=require('../lib/ai-usage-shared.ts');
const {AI_FEATURE_IDS}=require('../lib/ai-features-rules.ts');

const row=(o)=>({feature:'social_post',outcome:'edited',aiText:'Big sale now!!!',finalText:'Our monsoon offer is live.',note:null,createdAt:new Date(),...o});

test('approved vs edited ignores whitespace and case',()=>{
  assert.equal(L.outcomeOf('Hello  world','hello world'),'approved');
  assert.equal(L.outcomeOf('Hello world','Hello there'),'edited');
});

test('lessons rebuild after 3 new decisions, or after one once they are a month old',()=>{
  const now=new Date('2026-12-22');
  assert.equal(L.needsRebuild(undefined,0,now),false);
  assert.equal(L.needsRebuild(undefined,1,now),true,'first decision with no lessons yet');
  assert.equal(L.needsRebuild({rules:['x'],at:'2026-12-20T00:00:00Z',from:3},1,now),false,'fresh lessons wait for more');
  assert.equal(L.needsRebuild({rules:['x'],at:'2026-12-20T00:00:00Z',from:3},3,now),true);
  assert.equal(L.needsRebuild({rules:['x'],at:'2026-10-01T00:00:00Z',from:3},1,now),true,'old lessons refresh');
});

test('prompts get learned rules when there are some, else the latest edits and rejections',()=>{
  const lessons={rules:['Lead with the monsoon offer','No exclamation marks'],at:'2026-12-20',from:5};
  assert.match(L.lessonsBlock(lessons,[]),/taught us[\s\S]*- Lead with the monsoon offer\n- No exclamation marks/);
  const raw=L.lessonsBlock(undefined,[row({}),row({outcome:'rejected',aiText:'Buy now',note:'Too pushy'}),row({outcome:'approved'})]);
  assert.match(raw,/We wrote "Big sale now!!!" → team changed it to "Our monsoon offer is live."/);
  assert.match(raw,/Rejected: "Buy now" \(reason: Too pushy\)/);
  assert.equal(L.lessonsBlock(undefined,[row({outcome:'approved'})]),'','approvals alone add no tokens');
  assert.equal(L.lessonsBlock(undefined,[]),'');
});

test('the lessons block stays short whatever was stored',()=>{
  const long='x'.repeat(2000);
  assert.ok(L.lessonsBlock({rules:Array(20).fill(long),at:'',from:1},[]).length<1400);
  assert.ok(L.lessonsBlock(undefined,[row({aiText:long,finalText:long}),row({aiText:long,finalText:long}),row({aiText:long,finalText:long}),row({aiText:long})]).length<1000);
});

test('the lessons prompt shows before/after, rejections and current rules',()=>{
  const p=L.lessonsPrompt('social_post',[row({}),row({outcome:'rejected',aiText:'Buy now',note:'Too pushy'}),row({outcome:'approved',aiText:'Fine post'})],{rules:['Old rule'],at:'',from:1});
  assert.match(p,/Draft type: Social posts/);
  assert.match(p,/- Old rule/);
  assert.match(p,/EDITED\. Before: "Big sale now!!!" After: "Our monsoon offer is live\."/);
  assert.match(p,/REJECTED: "Buy now" Reason: Too pushy/);
  assert.match(p,/APPROVED as written: "Fine post"/);
});

test('learned rules are checked: strings only, capped, no contact details',()=>{
  assert.deepEqual(L.parseLessons(null),[]);
  assert.deepEqual(L.parseLessons({rules:'no'}),[]);
  const r=L.parseLessons({rules:['Use Hindi-English mix in hooks',7,'ok','Call Ravi on +91 98765 43210','Email a@b.com for quotes',...Array(12).fill('Keep posts under 120 words')]});
  assert.equal(r[0],'Use Hindi-English mix in hooks');
  assert.ok(!r.some((x)=>/98765|@/.test(x)),'contact details are dropped');
  assert.ok(!r.includes('ok'),'too short');
  assert.equal(r.length,8);
});

test('token savers: compact profile, stable cache keys, Claude cache billing',()=>{
  const lines=Array.from({length:15},(_, i)=>`Field ${i}: ${'detail '.repeat(60)}`);
  const c=L.compactLines(lines);
  assert.equal(c.length,8);
  assert.ok(c.every((l)=>l.length<=160));
  assert.equal(L.cacheKeyText('Sys  prompt','User\n\ntext',400,true),L.cacheKeyText('Sys prompt','User text',400,true),'whitespace does not split the cache');
  assert.notEqual(L.cacheKeyText('a','b',400,true),L.cacheKeyText('a','b',400,false),'light and full answers are kept apart');
  assert.equal(L.billedInputTokens(1000,10000,0),2000,'cache reads bill at a tenth');
  assert.equal(L.billedInputTokens(1000,0,4000),6000,'cache writes bill at 1.25x');
});

test('learning can be switched off and lessons calls are labelled in usage',()=>{
  assert.ok(AI_FEATURE_IDS.includes('learning'));
  assert.equal(classifyFeature(L.LESSONS_SYSTEM,'x'),'AI lessons');
});

import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const dependencyRequire=createRequire(import.meta.url);
function load(file,mocks,extras={}){const exports={};const code=ts.transpileModule(fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true,target:ts.ScriptTarget.ES2022}}).outputText;vm.runInNewContext(code,{exports,require:id=>id in mocks?mocks[id]:dependencyRequire(id),Buffer,console,AbortSignal,process:{env:{}},...extras});return exports;}

test('small tasks use the light model, repeat requests come from the saved answer, and usage is labelled',async()=>{
  const bodies=[],recorded=[],store=new Map();
  const provider={id:'o',label:'OpenAI',preset:'openai',tier:'paid',priority:1,enabled:true,apiKey:'k',baseUrl:'https://api.example',model:'big-model',lightModel:'small-model',priceIn:5,priceOut:15};
  const api=load('lib/ai.ts',{
    './ai-anthropic':{callClaude:async()=>{throw new Error('not used');},listClaudeModels:async()=>[]},
    './ai-usage':{recordUsage:async(p,u)=>recorded.push({model:p.model,priceIn:p.priceIn,feature:u.feature}),overCap:async()=>false,cacheKey:(s,u,m,l)=>L.cacheKeyText(s,u,m,l),cacheGet:async k=>store.get(k)??null,cachePut:async(k,v)=>store.set(k,v)},
    './ai-usage-shared':{classifyFeature:()=>'Other',clientFromPrompt:()=>null,estimateTokens:s=>Math.ceil(s.length/4)},
    './website-type':{websiteTypeLabel:()=>null},'./business-profile':{profileContext:()=>Array.from({length:12},(_,i)=>`Line ${i}: ${'x'.repeat(300)}`)},
    './settings':{getSetting:async()=>null,setSetting:async()=>{}},
    './service-config':{getAiProviders:async()=>({enabled:true,providers:[provider]}),providerReady:()=>true},
  },{fetch:async(_url,init)=>{bodies.push(JSON.parse(init.body));return{ok:true,json:async()=>({choices:[{message:{content:'{"why":"ok"}'}}]})};}});
  await api.aiComplete('Sys','User',{light:true,cacheHours:24,feature:'Alert explainer'});
  assert.equal(bodies[0].model,'small-model');
  assert.deepEqual(recorded[0],{model:'small-model',priceIn:undefined,feature:'Alert explainer'},'priced from the light model, not the main one');
  assert.equal(await api.aiComplete('Sys','User',{light:true,cacheHours:24,feature:'Alert explainer'}),'{"why":"ok"}');
  assert.equal(bodies.length,1,'the second identical request is free');
  await api.aiComplete('Sys','User',{});
  assert.equal(bodies[1].model,'big-model','normal tasks keep the main model and skip the cache');
  const full=api.brandContext({name:'Acme'}),compact=api.brandContext({name:'Acme'},{compact:true});
  assert.ok(compact.length<full.length/2,'compact context is far shorter');
  assert.equal(compact.split('\n').length,9);
});
