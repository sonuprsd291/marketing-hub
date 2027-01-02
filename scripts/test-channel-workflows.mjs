import {adviceStub} from './fixtures/advice-stub.mjs';
import * as ideaRules from '../lib/idea-queue-rules.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import fs from 'node:fs';import vm from 'node:vm';import ts from 'typescript';
const require=createRequire(import.meta.url);
const navigation=require('../lib/channel-navigation.ts');
const {CHANNELS,channelPage,ideaChannel,exportCsv,menuItems,activeMenuHref}=navigation;
test('growth navigation has every requested subsection and unambiguous active pages',()=>{
 assert.deepEqual(CHANNELS.map(c=>c.label),['SEO','Ads','Social']);
 for(const c of CHANNELS)for(const item of c.items){const path=c.root+(item.slug?'/'+item.slug:'');assert.equal(channelPage(path).channel.key,c.key);assert.equal(channelPage(path).slug,item.slug);}
 assert.deepEqual(menuItems(CHANNELS[0]).map(i=>i.menu??i.label),["Overview","To do","Keywords","Site setup","Pages","Go live"]);assert.deepEqual(menuItems(CHANNELS[1]).map(i=>i.label),["Overview","Accounts & tracking","Ad standards","Write ads","Meta Ads","Google Ads","Shopping (Merchant Center)","Ad changes","Ad rules"]);assert.deepEqual(menuItems(CHANNELS[2]).map(i=>i.label),["Overview","Content calendar","Create posts","Content Hub","Creators","LinkedIn"]);assert.equal(activeMenuHref("/seo",CHANNELS[0].items,"/seo/insights"),"/seo/services");assert.equal(activeMenuHref("/seo",CHANNELS[0].items,"/seo/indexing"),"/seo/indexing");assert.equal(activeMenuHref("/seo",CHANNELS[0].items,"/seo/changes"),"/seo/indexing");assert.ok(!CHANNELS[0].items.some(i=>i.slug==="gmb"),"Google Business Profile lives under Local");assert.ok(CHANNELS[0].items.some(i=>i.slug==="changes"));
 assert.equal(activeMenuHref('/seo',CHANNELS[0].items,'/seo/article-drafting'),'/seo/briefs');assert.equal(activeMenuHref('/seo',CHANNELS[0].items,'/seo'),'/seo');assert.equal(activeMenuHref('/seo',CHANNELS[0].items,'/seo/ctr-rewriter'),'/seo/briefs');assert.equal(activeMenuHref('/seo',CHANNELS[0].items,'/seo/schema'),'/seo/briefs');assert.equal(activeMenuHref('/seo',CHANNELS[0].items,'/seo/steps'),'/seo');assert.equal(activeMenuHref('/seo',CHANNELS[0].items,'/seo/ai-search'),'/seo/site-check');assert.equal(activeMenuHref('/seo',CHANNELS[0].items,'/seo/performance'),'/seo/indexing');assert.equal(activeMenuHref('/seo',CHANNELS[0].items,'/seo/sheet'),'/seo/services');assert.equal(activeMenuHref('/seo',CHANNELS[0].items,'/seo/page-improve'),'/seo/queue');assert.equal(activeMenuHref('/seo',CHANNELS[0].items,'/ads'),null);assert.ok(CHANNELS[0].items.some(i=>i.slug==='ctr-rewriter'&&i.label==='Titles & descriptions'));assert.equal(CHANNELS[1].items.length,11);assert.equal(CHANNELS[2].items.length,7);
 assert.equal(channelPage('/seo/unknown'),null);
});
test('legacy briefs retain their channels; tagged AI work is separated by channel',()=>{
 assert.equal(ideaChannel({type:'blog',data:{}}),'seo');assert.equal(ideaChannel({type:'ad_copy',data:{}}),'paid');
 assert.equal(ideaChannel({type:'channel_task',data:{channel:'social'}}),'social');assert.equal(ideaChannel({type:'unknown',data:{channel:'invented'}}),null);
});
test('CSV exports quote fields and neutralize spreadsheet formulas',()=>{
 const csv=exportCsv([['=HYPERLINK("bad")','+formula','ordinary, text',-12]]);
 assert.ok(csv.includes('"\'=HYPERLINK(""bad"")"'));assert.ok(csv.includes('"\'+formula"'));assert.ok(csv.includes('"ordinary, text"'));assert.ok(csv.endsWith('"-12"'));
});
const A='3a369b17-4ae1-49aa-8f9a-bf4b0b99cc26',B='b11a0d23-b727-4065-9205-2b43731c8ddd',ID='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
function load(file,mocks){mocks={...adviceStub(),...mocks};const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:id=>{if(id in mocks)return mocks[id];throw Error('Unexpected import '+id)},URL,URLSearchParams,Date,FormData});return exports;}
function harness({idea,ai='A complete draft with verified facts.',auth=true}={}){
 const inserted=[],updated=[],copyPlatforms=[];let authCalls=0;
 const client={id:A,name:'Test brand',facebookPageId:'page',instagramAccountId:'ig'};
 const matches=(record,conditions)=>conditions.every(condition=>record[condition.field]===condition.value);
 const db={query:{clients:{findFirst:async()=>client},contentIdeas:{findFirst:async({where})=>idea&&matches(idea,Array.isArray(where)?where:[where])?idea:undefined}},insert:()=>({values:async row=>{inserted.push(row)}}),update:()=>({set:row=>({where:async()=>{updated.push(row)}})})};
 const api=load('app/(app)/channels/actions.ts',{'@/lib/refresh-candidates':{refreshCandidates:async()=>({items:[],error:null})},'@/lib/page-reader':{readPageMarkdown:async()=>({title:'',text:''})},'@/lib/content-drafts':{buildGmbDraft:async()=>({}),buildRefreshDraft:async()=>({})},'@/lib/page-analysis':{analysePage:async()=>({}),savedPageAnalysis:async()=>null,withAnalysis:i=>i},'@/lib/editorial-policy':{editorialError:e=>String(e)},'@/lib/review-rules':{isGoogleReviewUrl:()=>true},
 '@/lib/editorial-policy':{CONTENT_STANDARD:'standard'},'@/lib/seo-write':{internalLinkPlan:async()=>({choices:[],urls:[],keep:t=>t})},'drizzle-orm':{eq:(field,value)=>({field,value}),and:(...conditions)=>conditions},zod:require('zod'),'next/navigation':{redirect:url=>{throw Error('REDIRECT '+url)}},'next/cache':{revalidatePath:()=>{}},'@/lib/seo-publish':{applySeoToSite:async()=>({}),undoSeoApply:async()=>{}},'@/lib/seo-tools':{seoToolLink:()=>null},'@/lib/idea-queue-rules':ideaRules,'@/lib/db':{db,clients:{id:'id'},contentIdeas:{id:'id',clientId:'clientId'},socialPosts:{}},'@/lib/auth':{requirePermission:async()=>{authCalls++;if(!auth)throw Error('LOGIN_REQUIRED');return {role:"owner"}}},'@/lib/ai':{aiComplete:async()=>ai,aiJson:async()=>({content:ai,visualBrief:'A product-focused creative direction.'}),brandContext:()=>''},'@/lib/date-range':require('../lib/date-range.ts'),'@/lib/channel-navigation':navigation,'@/lib/jobs/content':{generateAdCopy:async(_client,input)=>{copyPlatforms.push(input.platform)}},'@/lib/settings':{setSetting:async()=>{}},'@/lib/social-approve':{withoutWork:r=>r??{}},'@/lib/form-text':require('../lib/form-text.ts')
 });
 const form=(values={})=>{const fd=new FormData();for(const[k,v]of Object.entries({clientId:A,channel:'seo',returnTo:'/seo/tasks',...values}))fd.set(k,v);return fd;};
 return {api,form,inserted,updated,copyPlatforms,authCalls:()=>authCalls};
}
const redirected=fn=>assert.rejects(fn,/REDIRECT/);
test('work item actions reject IDs belonging to another client or channel',async()=>{
 const h=harness({idea:{id:ID,clientId:B,type:'channel_task',data:{channel:'seo'}}});
 await redirected(()=>h.api.updateChannelWork(h.form({id:ID,status:'done'})));assert.equal(h.updated.length,0);
 const other=harness({idea:{id:ID,clientId:A,type:'channel_task',data:{channel:'paid'}}});await redirected(()=>other.api.updateChannelWork(other.form({id:ID,status:'done'})));assert.equal(other.updated.length,0);
});
test('accepting an opportunity creates approved work; completion keeps assignment metadata',async()=>{
 const h=harness({idea:{id:ID,clientId:A,type:'channel_opportunity',data:{channel:'seo',period:{start:'2026-11-01',end:'2026-11-07'}}}});
 await redirected(()=>h.api.updateChannelWork(h.form({id:ID,status:'approved'})));assert.equal(h.updated[0].status,'approved');
 await redirected(()=>h.api.updateChannelWork(h.form({id:ID,status:'done',owner:'Editor',due:'2026-12-01'})));assert.equal(h.updated[1].data.owner,'Editor');assert.equal(h.updated[1].data.due,'2026-12-01');assert.equal(h.updated[1].data.channel,'seo');
});
test('work finished a second time is measured afresh; saving finished work again keeps its results',async()=>{
 const old={outcome:{verdict:'improved'},outcome28:{verdict:'improved'},paidOutcome:{verdict:'improved'}},first='2026-11-01T09:00:00.000Z';
 const save=async(status,data)=>{const h=harness({idea:{id:ID,clientId:A,type:'channel_task',status,data:{channel:'paid',owner:'Editor',...old,...data}}});await redirected(()=>h.api.updateChannelWork(h.form({id:ID,channel:'paid',returnTo:'/ads/tasks',status:'done'})));return h.updated[0].data;};
 const again=await save('approved',{});assert.deepEqual(Object.keys(again).sort(),['channel','doneAt','owner']);assert.ok(again.doneAt>first);
 const same=await save('done',{doneAt:first});assert.deepEqual({...same},{channel:'paid',owner:'Editor',...old,doneAt:first});
});
test('article generation saves editable text as a draft and never calls publishing',async()=>{
 const h=harness();await redirected(()=>h.api.draftChannelArticle(h.form({returnTo:'/seo/article-drafting',kind:'article',title:'A useful article',brief:'Verified facts and a concrete editorial brief.',keywords:'care, routine'})));
 assert.equal(h.inserted.length,1);assert.equal(h.inserted[0].status,'new');assert.equal(h.inserted[0].data.article,'A complete draft with verified facts.');assert.equal(h.inserted[0].data.channel,'seo');
});
test('ad copy supports both requested platforms and authentication precedes mutations',async()=>{
 const h=harness();await redirected(()=>h.api.generateChannelAdCopy(h.form({channel:'paid',returnTo:'/ads/ad-copy',platform:'both',offer:'A real offer',audience:'Existing customers'})));assert.deepEqual(h.copyPlatforms,['google','meta']);assert.ok(h.authCalls()>0);
 const denied=harness({auth:false});await assert.rejects(()=>denied.api.createChannelTask(denied.form({manual:'on',title:'x'})),/LOGIN_REQUIRED/);assert.equal(denied.inserted.length,0);
});
test('creating a social draft never schedules or publishes the opportunity automatically',async()=>{
 const h=harness({idea:{id:ID,clientId:A,title:'Idea',brief:'Draft caption',type:'channel_opportunity',data:{channel:'social'}}});await redirected(()=>h.api.channelIdeaToSocial(h.form({id:ID,channel:'social',returnTo:'/social/opportunities'})));assert.equal(h.inserted[0].status,'draft');assert.deepEqual(Array.from(h.inserted[0].platforms),['facebook','instagram']);assert.equal(h.inserted[0].scheduledAt,undefined);
});

test('article website drafts preserve headings and lists while escaping raw HTML',()=>{
 const {articleToHtml}=require('../lib/article-html.ts');
 const html=articleToHtml('## A safe heading\n\n- first item\n- second item\n\n<script>alert(1)</script>');
 assert.ok(html.includes('<h2>A safe heading</h2>'));assert.ok(html.replace(/>\s+</g,'><').includes('<ul><li>first item</li><li>second item</li></ul>'));assert.ok(!html.includes('<script>'));assert.ok(html.includes('&lt;script&gt;'));
});
