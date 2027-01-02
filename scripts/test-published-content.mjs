import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import ts from 'typescript';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const load=(file,mocks={},extras={})=>{const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:id=>id in mocks?mocks[id]:id==='../store-profit-math'?require('../lib/store-profit-math.ts'):require(id),Date,Map,Set,URL,Buffer,AbortSignal,process:{env:{}},...extras});return exports;};
const overlap=load('lib/content-overlap.ts');
const article={id:'one',title:'Choosing PLA water bottles for hotels',url:'https://brand.example/blog/pla-hotels',body:('PLA water packaging guidance for hotels. ').repeat(100),keywords:['PLA'],publishedAt:'2026-10-01'};
test('title normalization and substantial matching article text flag duplicates',()=>{
 assert.equal(overlap.contentMatches('Choosing PLA Water Bottles for Hotels',[], '',[article])[0].level,'duplicate');
 assert.equal(overlap.contentMatches('A completely different title',[],article.body,[article])[0].reason,'Mostly the same text');
 assert.equal(overlap.contentMatches('How to service a laptop battery',[], '',[article]).length,0);
 assert.equal(overlap.plainText('<script>bad()</script><h2>Water &amp; hotels</h2>'),'Water & hotels');
});
test('published WordPress inventory follows all pages, requests public posts and supports unauthenticated public reads',async()=>{
 let calls=0;const wp=load('lib/integrations/wordpress.ts',{'../safe-fetch':{assertPublicUrl:async u=>new URL(u)},'./http':{}},{fetch:async(url,opts)=>{calls++;assert.match(url,/status=publish/);assert.match(url,/per_page=100/);assert.equal(opts.headers.Authorization,undefined);return{ok:true,headers:{get:()=> '2'},json:async()=>[{id:calls,link:`https://brand.example/${calls}`,title:{rendered:'Title'},content:{rendered:'<p>Body</p>'},date_gmt:'2026-10-01T00:00:00'}]};}});
 const rows=await wp.wordpressClient({siteUrl:'https://brand.example',username:'',appPassword:''}).publishedArticles();assert.equal(calls,2);assert.equal(rows.length,2);
});
test('WordPress inventory rejects ambiguous pagination instead of calling a partial list complete',async()=>{
 const wp=load('lib/integrations/wordpress.ts',{'../safe-fetch':{assertPublicUrl:async u=>new URL(u)},'./http':{}},{fetch:async()=>({ok:true,headers:{get:()=>null},json:async()=>Array.from({length:100},(_,id)=>({id}))})});await assert.rejects(wp.wordpressClient({siteUrl:'https://brand.example',username:'',appPassword:''}).publishedArticles(),/pagination metadata/);
});
test('Shopify reads paginated article bodies but excludes unpublished and future articles',async()=>{
 let pages=0;const shop=load('lib/integrations/shopify.ts',{'./http':{jsonFetch:async(_s,_u,opts)=>{const q=opts.json.query;if(q.includes('primaryDomain'))return{data:{shop:{primaryDomain:{url:'https://brand.example'}}}};pages++;return{data:{articles:{nodes:[{id:'live'+pages,title:'Published',body:'<p>Full body</p>',handle:'published-'+pages,blog:{handle:'news'},tags:['PLA'],isPublished:true,publishedAt:'2026-10-01'},{id:'draft',isPublished:false},{id:'future',isPublished:true,publishedAt:'2099-01-01'}],pageInfo:{hasNextPage:pages===1,endCursor:'next'}}}};}}});
 const rows=await shop.shopifyClient({shop:'brand.myshopify.com',secret:'token'}).publishedArticles();assert.equal(pages,2);assert.equal(rows.length,2);assert.equal(rows[0].url,'https://brand.example/blogs/news/published-1');assert.equal(rows[0].body,'<p>Full body</p>');
});
function reviews(response,inventory={articles:[article],complete:true,sources:[]}){return load('lib/editorial-duplicates.ts',{'server-only':{},'./ai':{aiJson:async()=>{if(response instanceof Error)throw response;return response;}},'./published-content':{publishedInventory:async()=>inventory},'./content-overlap':overlap});}
const topic={title:'Buying sustainable packaged drinking water',keywords:['packaged water'],brief:'Answer a buyer question.'};
test('related industry topics and high title similarity never block a new article',async()=>{
 const api=reviews(new Error('AI must not be needed'));
 const [r]=await api.assessTopics([{title:'Choosing PLA water bottles for luxury hotels',keywords:['PLA water bottles'],brief:'A new audience angle'}],{articles:[article],complete:true,sources:[]});
 assert.ok(r.matches.every(m=>m.level!=='duplicate'));assert.doesNotThrow(()=>api.assertArticleClear(r));
 const [specific]=await api.assessTopics([{title:'White-Label PLA Water: A Procurement Checklist for Corporate Offices',keywords:['PLA water','white label'],brief:'Procurement checklist for office managers.'}],{articles:[article],complete:true,sources:[]});assert.doesNotThrow(()=>api.assertArticleClear(specific));
});
test('unavailable inventories no longer prevent drafting, while exact titles remain blocked',async()=>{
 const api=reviews(new Error('offline'));const [incomplete]=await api.assessTopics([topic],{articles:[],complete:false,sources:[]});assert.equal(incomplete.complete,false);assert.doesNotThrow(()=>api.assertArticleClear(incomplete));
 const [exact]=await api.assessTopics([{title:article.title,keywords:[],brief:''}],{articles:[article],complete:true,sources:[]});assert.throws(()=>api.assertArticleClear(exact),/EXISTING_ARTICLE_OVERLAP/);
});
test('legacy AI overlap verdicts are discarded when checking a new angle',async()=>{
 const api=reviews(null);const old={inventoryKey:'old',topicKey:'old',intentChecked:true,matches:[{level:'duplicate',url:article.url}]};const {review}=await api.checkArticle({id:'client-a'},topic,old);
 assert.equal(review.policyVersion,overlap.DUPLICATE_POLICY_VERSION);assert.doesNotThrow(()=>api.assertArticleClear(review));
});
test('quoting a small existing passage inside a substantially new article does not trigger copied-text blocking',()=>{
 const unique=Array.from({length:180},(_,i)=>`published${i}`).join(' '),fresh=Array.from({length:900},(_,i)=>`original${i}`).join(' ');
 const matches=overlap.contentMatches('An entirely new question',[],unique+' '+fresh,[{...article,body:unique}]);assert.ok(!matches.some(m=>m.level==='duplicate'));
});
test('the shared website exporter blocks overlapping legacy drafts before any website write',async()=>{
 let writes=0;const api=load('lib/site-connections.ts',{'./article-seo':load('lib/article-seo.ts'),'server-only':{},'./editorial-duplicates':{checkArticle:async()=>({review:{matches:[{url:article.url}]}}),assertArticleClear:()=>{throw Error('EXISTING_ARTICLE_OVERLAP');}},'./editorial-policy':{editorialError:()=> 'Existing published article overlap. Use a refresh brief.'},'drizzle-orm':{eq:()=>true,and:()=>true},'./db':{clients:{id:'id'},db:{query:{clients:{findFirst:async()=>({id:'client-a'})}}}},'./site-health-rules':load('lib/site-health-rules.ts'),'./secret-box':{},'./integrations/shopify':{},'./integrations/http':{},'./integrations/wordpress':{wordpressClient:()=>({createPost:async()=>{writes++;}})},'./dates':{},'./jobs/sync':{}});
 await assert.rejects(api.sendArticle('client-a','wordpress',{title:article.title,html:'copy'}),/Existing published article/);assert.equal(writes,0);
});
test('intent review includes relevant passages from deep inside a published article',()=>{
 const body=('General company introduction. ').repeat(100)+'Hotels can buy private label packaged water with their own branding. '+('Background context. ').repeat(100);
 const excerpt=overlap.topicExcerpt(body,new Set(['hotel','private','label','water']));assert.match(excerpt,/Hotels can buy private label/);assert.ok(excerpt.length<=650);
});
