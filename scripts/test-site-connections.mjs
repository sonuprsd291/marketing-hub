import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import ts from 'typescript';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const load=(file,mocks={},fetch)=>{const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:id=>id in mocks?mocks[id]:id==='../store-profit-math'?require('../lib/store-profit-math.ts'):require(id),Date,Map,Set,Buffer,URL,URLSearchParams,AbortSignal,fetch,process:{env:{}}});return exports;};
test('website addresses reject insecure URLs, credentials, ports and non-Shopify hosts',()=>{
 const wp=load('lib/integrations/wordpress.ts',{'../safe-fetch':{assertPublicUrl:async u=>new URL(u)},'./http':{}});const sh=load('lib/integrations/shopify.ts',{'./http':{}});
 assert.equal(wp.normalizeSite('https://example.com/blog/'),'https://example.com/blog');
 for(const bad of ['http://example.com','https://u:p@example.com','https://example.com:444','https://127.0.0.1','https://localhost'])assert.throws(()=>wp.normalizeSite(bad));
 assert.equal(sh.normalizeShop('https://brand.myshopify.com/'),'brand.myshopify.com');for(const bad of ['brand.com','brand.myshopify.com.evil.com','user@brand.myshopify.com','brand.myshopify.com/path'])assert.throws(()=>sh.normalizeShop(bad));
});
test('WooCommerce requests a valid status filter, follows pages, excludes failed orders and accounts for partial refunds',async()=>{
 let pages=0;const wp=load('lib/integrations/wordpress.ts',{'../safe-fetch':{assertPublicUrl:async u=>new URL(u)},'./http':{}},async(url,options)=>{
  pages++;assert.ok(url.includes('status=any'));assert.equal(options.redirect,'error');assert.ok(options.headers.Authorization.startsWith('Basic '));
  return {ok:true,headers:{get:()=> '2'},json:async()=>pages===1?[{date_created:'2026-11-14T12:00:00',status:'completed',total:'100',refunds:[{total:'-20'}]},{date_created:'2026-11-14T13:00:00',status:'failed',total:'500'}]:[{date_created:'2026-11-15T12:00:00',status:'processing',total:'50'}]};
 });const rows=await wp.wordpressClient({siteUrl:'https://example.com',username:'editor',appPassword:'test'}).dailyOrders('2026-11-14','2026-11-15');assert.equal(pages,2);assert.equal(rows[0].orders,1);assert.equal(rows[0].revenue,80);assert.equal(rows[1].revenue,50);
});
test('WordPress content is sent as an unpublished draft by default',async()=>{
 let request;const wp=load('lib/integrations/wordpress.ts',{'../safe-fetch':{assertPublicUrl:async u=>new URL(u)},'./http':{jsonFetch:async(_s,url,options)=>{request={url,...options};return{id:1,status:options.json.status};}}});
 const result=await wp.wordpressClient({siteUrl:'https://example.com',username:'editor',appPassword:'test'}).createPost({title:'Article',html:'<p>Draft</p>'});assert.equal(result.status,'draft');assert.equal(request.json.status,'draft');assert.equal(request.redirect,'error');
});
test('changing a connected site cannot reuse its saved secret at a different destination',async()=>{
 let called=false;const api=load('lib/site-connections.ts',{'./article-seo':load('lib/article-seo.ts'),'server-only':{},'./editorial-duplicates':{},'./editorial-policy':{},'drizzle-orm':{and:()=>true,eq:()=>true},'./db':{siteConnections:{},db:{select:()=>({from:()=>({where:async()=>[{siteUrl:'https://old.example.com',username:'editor',secret:'encrypted'}]})})}},'./site-health-rules':load('lib/site-health-rules.ts'),'./secret-box':{open:()=>{called=true;return'secret';}},'./integrations/shopify':{normalizeShop:s=>s},'./integrations/http':{},'./integrations/wordpress':{normalizeSite:s=>s},'./dates':{},'./jobs/sync':{}});
 await assert.rejects(api.saveConnection({clientId:'client',provider:'wordpress',siteUrl:'https://new.example.com',username:'editor',secret:null,syncOrders:true}),/credentials again/);assert.equal(called,false);
});
test('Shopify client-credentials tokens are reused across paginated order reads and dates use the store timezone',async()=>{
 let authCalls=0,page=0;const api=load('lib/integrations/shopify.ts',{'./http':{jsonFetch:async(service,_url,options)=>{
   assert.equal(options.redirect,'error');
   if(service==='shopify-oauth'){authCalls++;return{access_token:'mock-access',expires_in:3600};}
   assert.equal(options.headers['X-Shopify-Access-Token'],'mock-access');
   assert.ok(options.json.variables.q.includes("created_at:>='2026-11-13T18:30:00.000Z'"));assert.ok(options.json.variables.q.includes("created_at:<'2026-11-15T18:30:00.000Z'"));
   page++;return{data:{orders:{pageInfo:{hasNextPage:page===1,endCursor:page===1?'next':null},nodes:[{createdAt:page===1?'2026-11-14T18:00:00Z':'2026-11-14T19:00:00Z',currentTotalPriceSet:{shopMoney:{amount:page===1?'100':'200'}}}]}}};
 }}});
 const rows=await api.shopifyClient({shop:'brand.myshopify.com',clientId:'app',secret:'secret'}).dailyOrders('2026-11-14','2026-11-15','Asia/Kolkata');assert.equal(authCalls,1);assert.equal(page,2);assert.equal(rows[0].date,'2026-11-14');assert.equal(rows[1].date,'2026-11-15');assert.equal(rows[1].revenue,200);
});

test('the public view of a connection never carries the saved key, only how it is stored',()=>{
  const api=load('lib/site-connections.ts',{'./article-seo':{},'server-only':{},'./editorial-duplicates':{},'./editorial-policy':{},'drizzle-orm':{},'./db':{},'./site-health-rules':load('lib/site-health-rules.ts'),'./secret-box':{sealedWith:s=>s.startsWith('v1:')?'v1':{keyId:'k'}},'./integrations/shopify':{},'./integrations/http':{},'./integrations/wordpress':{},'./dates':{},'./jobs/sync':{}});
  const conn={provider:'wordpress',siteUrl:'https://a.example',username:'dbs-hub',secret:'v1:iv:tag:SEALED-BODY',syncOrders:true,status:'ok',lastError:null,data:{keySetAt:'2026-12-01T00:00:00Z'},updatedAt:new Date()};
  const view=api.publicView(conn);
  assert.equal(view.encryption,'legacy');
  assert.equal(api.publicView({...conn,secret:'v2:k:iv:tag:SEALED-BODY'}).encryption,'separate key');
  assert.ok(!('secret' in view));
  assert.ok(!JSON.stringify(view).includes('SEALED-BODY'));
});
