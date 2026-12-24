import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
import ts from 'typescript';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
function load(file, mocks = {}) {
  const exports = {};
  const js = ts.transpileModule(fs.readFileSync(root + file, 'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  vm.runInNewContext(js, {exports,require:id => { if (id in mocks) return mocks[id]; throw Error('Unexpected import '+id); },URL,URLSearchParams,Date,Map,Promise});
  return exports;
}
const dates=load('lib/dates.ts',{'date-fns':require('date-fns')});
const dateRange=load('lib/date-range.ts',{'date-fns':require('date-fns'),'./dates':dates});
const {scopedHref, clientSwitchHref} = load('lib/client-scope.ts',{'./date-range':dateRange});
const A='b11a0d23-b727-4065-9205-2b43731c8ddd', B='4fea2b22-6f9f-4cf8-8425-f3a9fdbdffae';
test('navigation carries the selected client through sections and preserves filters',()=>{
  for (const route of ['/dashboard','/clients','/seo','/ads','/social','/content','/reports','/alerts']) assert.equal(new URL(scopedHref(route+'?range=30#results', B),'https://hub.local').searchParams.get('client'),B);
  assert.equal(scopedHref('/ads?client='+A,B),'/ads?client='+A);
  assert.equal(scopedHref('/api/google/connect',B),'/api/google/connect');
  assert.equal(scopedHref('https://example.com',B),'https://example.com');
});
test('all clients remains explicit and client detail links select their own client',()=>{
  assert.equal(scopedHref('/social',null),'/social?client=');
  assert.equal(scopedHref('/clients/'+B+'?client='+A,A),'/clients/'+B+'?client='+B);
});
test('switching clients discards old record editors and notifications',()=>{
  assert.equal(clientSwitchHref('/social','client='+A+'&edit=old&ok=saved&error=bad&view=open',B),'/social?view=open&client='+B);
  assert.equal(clientSwitchHref('/reports/report-a','',B),'/reports?client='+B);
  assert.equal(clientSwitchHref('/content/piece-a','kind=video',B),'/content?client='+B);
  assert.equal(clientSwitchHref('/clients/'+A+'/edit','',B),'/clients/'+B+'?client='+B);
  assert.equal(clientSwitchHref('/clients/'+A,'',null),'/clients?client=');
});
test('explicit all-client URL overrides a previous cookie; invalid selections never fall back to all clients',async()=>{
  const db = {query:{clients:{findFirst:async({where}) => where === A ? {id:A} : undefined}}};
  const {selectedClientId} = load('lib/queries.ts',{
    react:{cache:fn=>fn},'drizzle-orm':{asc:x=>x,eq:(_,id)=>id},'next/navigation':{notFound:()=>{throw Error('NOT_FOUND')}},'next/headers':{cookies:async()=>({get:()=>({value:A})})},'./db':{db,clients:{id:'id'}},
  });
  assert.equal(await selectedClientId({client:''}),null);
  assert.equal(await selectedClientId({}),A);
  await assert.rejects(selectedClientId({client:B}),/NOT_FOUND/);
  await assert.rejects(selectedClientId({client:'invalid'}),/NOT_FOUND/);
});
test('account discovery coalesces requests, refreshes explicitly, and retries rejected requests',async()=>{
  const {memoAssets} = load('lib/asset-memo.ts'); let requests=0;
  const read=async()=>({accounts:++requests});
  const [a,b]=await Promise.all([memoAssets('one',read),memoAssets('one',read)]);
  assert.equal(a,b);assert.equal(requests,1);
  await memoAssets('one',read,true); assert.equal(requests,2);
  await memoAssets('new-credentials',read);assert.equal(requests,3);
  await assert.rejects(memoAssets('retry',async()=>{throw Error('offline')}));
  await memoAssets('retry',read);assert.equal(requests,4);
});

test('deleted remembered client cannot lock the app; explicit invalid client links still fail closed',async()=>{
  const db={query:{clients:{findFirst:async({where})=>where===A?{id:A}:undefined}}};
  const {selectedClientId}=load('lib/queries.ts',{
    react:{cache:fn=>fn},'drizzle-orm':{asc:x=>x,eq:(_,id)=>id},'next/navigation':{notFound:()=>{throw Error('NOT_FOUND')}},'next/headers':{cookies:async()=>({get:()=>({value:B})})},'./db':{db,clients:{id:'id'}},
  });
  assert.equal(await selectedClientId(),null);
  assert.equal(await selectedClientId({}),null);
  assert.equal(await selectedClientId({client:A}),A);
  assert.equal(await selectedClientId({client:''}),null);
  await assert.rejects(selectedClientId({client:B}),/NOT_FOUND/);
});
