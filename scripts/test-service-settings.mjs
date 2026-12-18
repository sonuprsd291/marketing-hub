import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { createRequire } from 'node:module';
const dependencyRequire = createRequire(import.meta.url);
function load(file, mocks, extras = {}) {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(new URL('../'+file, import.meta.url),'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, {exports, require: id => id in mocks ? mocks[id] : dependencyRequire(id), Buffer, console, AbortSignal, process: {env: {AUTH_SECRET: 'test-secret-at-least-thirty-two-characters',AI_API_KEY:'env-key'}}, ...extras});
  return exports;
}
function configHarness() {
  const values = new Map();
  const api = load('lib/service-config.ts', {'server-only':{},'./secret-box':load('lib/secret-box.ts',{'server-only':{}}),'./settings':{getSetting:async k=>values.get(k),setSetting:async(k,v)=>values.set(k,v)}});
  return {values,api};
}
test('AI and email settings encrypt secrets and round-trip independently', async()=>{
  const {values,api}=configHarness();
  const ai={enabled:true,apiKey:'saved-private-ai-key',baseUrl:'https://example.com/v1',model:'test-model'};
  const email={enabled:true,host:'smtp.example.com',port:587,user:'test@example.com',password:'saved-private-smtp-password',from:'Test <test@example.com>'};
  await api.saveAiConfig(ai); await api.saveEmailConfig(email);
  assert.equal(JSON.stringify(await api.getAiConfig()),JSON.stringify(ai));
  assert.equal(JSON.stringify(await api.getEmailConfig()),JSON.stringify(email));
  assert.ok(![...values.values()].join('').includes(ai.apiKey));
  assert.ok(![...values.values()].join('').includes(email.password));
  assert.ok(api.aiReady(ai)); assert.ok(api.emailReady(email));
  assert.equal(api.aiReady({...ai,enabled:false}),false);
  assert.equal(api.emailReady({...email,password:''}),false);
});
test('AI generation uses saved model, endpoint and API key immediately',async()=>{
  let config={enabled:true,apiKey:'first',baseUrl:'https://example.com/v1',model:'first-model'};
  const requests=[];
  const api=load('lib/ai.ts',{'./ai-anthropic':{callClaude:async()=>{throw new Error('not used');},listClaudeModels:async()=>[]},'./ai-usage':{recordUsage:async()=>{},overCap:async()=>false},'./ai-usage-shared':{classifyFeature:()=>'Other',clientFromPrompt:()=>null,estimateTokens:s=>Math.ceil(s.length/4)},'./website-type':{websiteTypeLabel:()=>null},'./business-profile':{profileContext:()=>[]},'./settings':{getSetting:async()=>null,setSetting:async()=>{}},'./service-config':{getAiProviders:async()=>({enabled:config.enabled,providers:[{id:'p',label:'P',tier:'free',priority:1,...config}]}),providerReady:c=>c.enabled&&!!c.apiKey}}, {fetch:async(url,options)=>{requests.push({url,options});return{ok:true,json:async()=>({choices:[{message:{content:'OK'}}]})};}});
  await api.aiComplete('system','test');
  config={...config,apiKey:'second',model:'second-model'};
  await api.aiComplete('system','test');
  assert.equal(requests[1].options.headers.Authorization,'Bearer second');
  assert.equal(JSON.parse(requests[1].options.body).model,'second-model');
  assert.equal(requests[1].url,'https://example.com/v1/chat/completions');
});
test('SMTP changes replace transport configuration and verification sends no email',async()=>{
  let config={enabled:true,host:'smtp.first.test',port:587,user:'first',password:'first-password',from:'first@example.com'};
  const transports=[],messages=[];let verified=0;
  const api=load('lib/email.ts',{
    './service-config':{getEmailConfig:async()=>config,emailReady:c=>c.enabled&&!!c.password},
    nodemailer:{createTransport:options=>{transports.push(options);return{sendMail:async m=>messages.push(m),verify:async()=>verified++,close:()=>{}};}}
  });
  await api.sendEmail({to:'test@example.com',subject:'Test',html:'Test'});
  config={...config,host:'smtp.second.test',port:465,password:'second-password'};
  await api.verifyEmailConnection();
  assert.equal(transports[1].host,'smtp.second.test');
  assert.equal(transports[1].secure,true);
  assert.equal(transports[1].auth.pass,'second-password');
  assert.equal(verified,1);assert.equal(messages.length,1);
});
test('long editorial requests can extend the timeout without changing the default for other AI work',async()=>{
 const timeouts=[];const api=load('lib/ai.ts',{'./ai-anthropic':{callClaude:async()=>{throw new Error('not used');},listClaudeModels:async()=>[]},'./ai-usage':{recordUsage:async()=>{},overCap:async()=>false},'./ai-usage-shared':{classifyFeature:()=>'Other',clientFromPrompt:()=>null,estimateTokens:s=>Math.ceil(s.length/4)},'./website-type':{websiteTypeLabel:()=>null},'./business-profile':{profileContext:()=>[]},'./settings':{getSetting:async()=>null,setSetting:async()=>{}},'./service-config':{getAiProviders:async()=>({enabled:true,providers:[{id:'t',label:'T',tier:'free',priority:1,enabled:true,apiKey:'test',baseUrl:'http://127.0.0.1:11434/v1',model:'local'}]}),providerReady:()=>true}},{AbortSignal:{timeout:ms=>{timeouts.push(ms);return {}; }},fetch:async()=>({ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:'{"topics":[]}'}}]})})});
 await api.aiComplete('system','short');await api.aiJson('system','editorial',1400,{timeoutMs:180000});assert.deepEqual(timeouts,[60000,180000]);
});
test('truncated AI JSON is reported explicitly rather than parsed as an incomplete response',async()=>{
 const api=load('lib/ai.ts',{'./ai-anthropic':{callClaude:async()=>{throw new Error('not used');},listClaudeModels:async()=>[]},'./ai-usage':{recordUsage:async()=>{},overCap:async()=>false},'./ai-usage-shared':{classifyFeature:()=>'Other',clientFromPrompt:()=>null,estimateTokens:s=>Math.ceil(s.length/4)},'./website-type':{websiteTypeLabel:()=>null},'./business-profile':{profileContext:()=>[]},'./settings':{getSetting:async()=>null,setSetting:async()=>{}},'./service-config':{getAiProviders:async()=>({enabled:true,providers:[{id:'t',label:'T',tier:'free',priority:1,enabled:true,apiKey:'test',baseUrl:'https://ai.example/v1',model:'model'}]}),providerReady:()=>true}},{fetch:async()=>({ok:true,json:async()=>({choices:[{finish_reason:'length',message:{content:'{"topics":['}}]})})});
 await assert.rejects(api.aiJson('system','test'),/AI_OUTPUT_TRUNCATED/);
});
test('editorial structured output sends its JSON schema to constrain local model response fields',async()=>{
 let body;const schema={type:'object',properties:{topics:{type:'array',items:{type:'string'}}},required:['topics']};
 const api=load('lib/ai.ts',{'./ai-anthropic':{callClaude:async()=>{throw new Error('not used');},listClaudeModels:async()=>[]},'./ai-usage':{recordUsage:async()=>{},overCap:async()=>false},'./ai-usage-shared':{classifyFeature:()=>'Other',clientFromPrompt:()=>null,estimateTokens:s=>Math.ceil(s.length/4)},'./website-type':{websiteTypeLabel:()=>null},'./business-profile':{profileContext:()=>[]},'./settings':{getSetting:async()=>null,setSetting:async()=>{}},'./service-config':{getAiProviders:async()=>({enabled:true,providers:[{id:'t',label:'T',tier:'free',priority:1,enabled:true,apiKey:'test',baseUrl:'http://127.0.0.1:11434/v1',model:'local'}]}),providerReady:()=>true}},{fetch:async(_url,opts)=>{body=JSON.parse(opts.body);return{ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:'{"topics":["Test"]}'}}]})};}});
 await api.aiJson('system','editorial',1400,{timeoutMs:180000,jsonSchema:schema});assert.equal(body.response_format.type,'json_schema');assert.deepEqual(body.response_format.json_schema.schema,schema);
});

test('AI falls back from a failing free provider to the paid one, never contacts paid first',async()=>{
  const calls=[];
  const providers=[{id:'paid',label:'OpenAI',tier:'paid',priority:1,enabled:true,apiKey:'k3',baseUrl:'https://paid.example/v1',model:'paid-model'},{id:'g',label:'Gemini',tier:'free',priority:1,enabled:true,apiKey:'k1',baseUrl:'https://free1.example/v1',model:'g-model'},{id:'q',label:'Groq',tier:'free',priority:2,enabled:true,apiKey:'k2',baseUrl:'https://free2.example/v1',model:'q-model'}];
  const sorted=[providers[1],providers[2],providers[0]];
  const api=load('lib/ai.ts',{'./ai-anthropic':{callClaude:async()=>{throw new Error('not used');},listClaudeModels:async()=>[]},'./ai-usage':{recordUsage:async()=>{},overCap:async()=>false},'./ai-usage-shared':{classifyFeature:()=>'Other',clientFromPrompt:()=>null,estimateTokens:s=>Math.ceil(s.length/4)},'./website-type':{websiteTypeLabel:()=>null},'./business-profile':{profileContext:()=>[]},'./settings':{getSetting:async()=>null,setSetting:async()=>{}},'./service-config':{getAiProviders:async()=>({enabled:true,providers:sorted}),providerReady:c=>c.enabled&&!!c.apiKey}},{fetch:async(url)=>{calls.push(String(url));if(url.startsWith('https://free1')||url.startsWith('https://free2'))return{ok:false,status:429,text:async()=>'rate limit'};return{ok:true,json:async()=>({choices:[{message:{content:'FROM-PAID'}}]})};}});
  assert.equal(await api.aiComplete('s','u'),'FROM-PAID');
  assert.deepEqual(calls.map(u=>new URL(u).hostname),['free1.example','free2.example','paid.example']);
  calls.length=0;assert.equal(await api.aiComplete('s','u'),'FROM-PAID');
  assert.deepEqual(calls.map(u=>new URL(u).hostname),['paid.example'],'rate-limited providers are skipped for a minute');
});
test('AI reports the last error when every provider fails and needs no key for a local provider',async()=>{
  const api=load('lib/ai.ts',{'./ai-anthropic':{callClaude:async()=>{throw new Error('not used');},listClaudeModels:async()=>[]},'./ai-usage':{recordUsage:async()=>{},overCap:async()=>false},'./ai-usage-shared':{classifyFeature:()=>'Other',clientFromPrompt:()=>null,estimateTokens:s=>Math.ceil(s.length/4)},'./website-type':{websiteTypeLabel:()=>null},'./business-profile':{profileContext:()=>[]},'./settings':{getSetting:async()=>null,setSetting:async()=>{}},'./service-config':{getAiProviders:async()=>({enabled:true,providers:[{id:'l',label:'L',tier:'free',priority:1,enabled:true,apiKey:'',baseUrl:'http://127.0.0.1:11434/v1',model:'m'}]}),providerReady:c=>c.enabled&&!!c.baseUrl}},{fetch:async(_u,o)=>{assert.equal(o.headers.Authorization,undefined);return{ok:false,status:500,text:async()=>'boom'};}});
  await assert.rejects(()=>api.aiComplete('s','u'),/AI request failed: 500/);
});
test('AI records tokens per request and skips a paid provider over its monthly cap', async()=>{
  const recorded=[];
  const providers=[{id:'free',label:'Free',tier:'free',priority:1,enabled:true,apiKey:'k',baseUrl:'https://free.test/v1',model:'m'},{id:'paid',label:'Paid',tier:'paid',priority:2,enabled:true,apiKey:'k',baseUrl:'https://paid.test/v1',model:'m',monthlyCapUsd:5}];
  const calls=[];
  const mk=(freeDown)=>load('lib/ai.ts',{'./ai-anthropic':{callClaude:async()=>{throw new Error('not used');},listClaudeModels:async()=>[]},'./ai-usage':{recordUsage:async(p,u)=>recorded.push({p:p.id,...u}),overCap:async p=>p.id==='paid'},'./ai-usage-shared':{classifyFeature:()=>'Articles',clientFromPrompt:()=>'Acme',estimateTokens:s=>Math.ceil(s.length/4)},'./website-type':{websiteTypeLabel:()=>null},'./business-profile':{profileContext:()=>[]},'./settings':{getSetting:async()=>null,setSetting:async()=>{}},'./service-config':{getAiProviders:async()=>({enabled:true,providers}),providerReady:()=>true}},{fetch:async(url)=>{calls.push(url);if(freeDown&&url.startsWith('https://free'))return{ok:false,status:429,text:async()=>'rate limited'};return{ok:true,json:async()=>({choices:[{message:{content:'Hello'}}],usage:{prompt_tokens:120,completion_tokens:30}})};}});
  assert.equal(await mk(false).aiComplete('system','Brand: Acme'),'Hello');
  assert.deepEqual(recorded[0],{p:'free',feature:'Articles',client:'Acme',promptTokens:120,completionTokens:30,estimated:false});
  calls.length=0;
  await assert.rejects(mk(true).aiComplete('system','x'),/rate limited/);
  assert.ok(!calls.some(u=>u.startsWith('https://paid')),'a capped paid provider is never called');
});
test('a Claude provider is called through the Anthropic client, not the OpenAI-compatible endpoint',async()=>{
  const calls=[],fetched=[];
  const api=load('lib/ai.ts',{'./ai-anthropic':{callClaude:async(p,s,u,o)=>{calls.push({p,s,u,o});return{text:'OK',usage:{promptTokens:1,completionTokens:1,estimated:false}};},listClaudeModels:async()=>['claude-opus-5-5']},'./ai-usage':{recordUsage:async()=>{},overCap:async()=>false},'./ai-usage-shared':{classifyFeature:()=>'Other',clientFromPrompt:()=>null,estimateTokens:s=>Math.ceil(s.length/4)},'./website-type':{websiteTypeLabel:()=>null},'./business-profile':{profileContext:()=>[]},'./settings':{getSetting:async()=>null,setSetting:async()=>{}},'./service-config':{getAiProviders:async()=>({enabled:true,providers:[{id:'c',label:'Claude',preset:'anthropic',tier:'paid',priority:1,enabled:true,apiKey:'k',baseUrl:'https://api.anthropic.com',model:'claude-opus-5-5'}]}),providerReady:c=>c.enabled&&!!c.apiKey}}, {fetch:async(url)=>{fetched.push(url);throw new Error('fetch should not be used');}});
  assert.equal(await api.aiComplete('system','hello',{maxTokens:50}),'OK');
  assert.equal(calls.length,1);assert.equal(calls[0].p.model,'claude-opus-5-5');assert.equal(calls[0].o.maxTokens,50);
  assert.deepEqual(await api.listProviderModels({preset:'anthropic',apiKey:'k',baseUrl:'https://api.anthropic.com'}),['claude-opus-5-5']);
  assert.equal(fetched.length,0);
});
