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
  const api = load('lib/service-config.ts', {'server-only':{},'./settings':{getSetting:async k=>values.get(k),setSetting:async(k,v)=>values.set(k,v)}});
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
  const api=load('lib/ai.ts',{'./service-config':{getAiConfig:async()=>config,aiReady:c=>c.enabled&&!!c.apiKey}}, {fetch:async(url,options)=>{requests.push({url,options});return{ok:true,json:async()=>({choices:[{message:{content:'OK'}}]})};}});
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
