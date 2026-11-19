import 'server-only';
import {and,eq} from 'drizzle-orm';
import {db,siteConnections,siteContentSnapshots,type Client} from './db';
import {open} from './secret-box';
import {wordpressClient,normalizeSite} from './integrations/wordpress';
import {shopifyClient} from './integrations/shopify';
import {plainText,type PublishedArticle} from './content-overlap';
export type Inventory={articles:PublishedArticle[];complete:boolean;sources:{provider:string;count:number;complete:boolean;checkedAt:string;error:string|null}[]};
export async function publishedInventory(c:Client,force=false):Promise<Inventory>{
 const connections=await db.select().from(siteConnections).where(eq(siteConnections.clientId,c.id));
 const targets=connections.length?connections.map(conn=>({provider:conn.provider,siteUrl:conn.siteUrl,load:()=>conn.provider==='shopify'?shopifyClient({shop:conn.siteUrl,clientId:conn.username,secret:open('site-connection',conn.secret)}).publishedArticles():wordpressClient({siteUrl:conn.siteUrl,username:conn.username??'',appPassword:open('site-connection',conn.secret)}).publishedArticles()})):c.website?[{provider:'public_wordpress',siteUrl:c.website,load:()=>wordpressClient({siteUrl:normalizeSite(c.website!),username:'',appPassword:''}).publishedArticles()}]:[];
 const results=await Promise.all(targets.map(async target=>{
 const previous=await db.query.siteContentSnapshots.findFirst({where:and(eq(siteContentSnapshots.clientId,c.id),eq(siteContentSnapshots.provider,target.provider))});
 if(!force&&previous?.siteUrl===target.siteUrl&&Date.now()-previous.checkedAt.getTime()<10*60000)return previous;
 let articles:PublishedArticle[]=previous?.siteUrl===target.siteUrl?previous.articles:[],complete=false,error:string|null=null;
 try{
 const raw=await target.load();if(raw.length>5000)throw new Error('Inventory too large.');
 articles=raw.map(a=>({...a,title:plainText(a.title),body:plainText(a.body)})).filter(a=>{try{const u=new URL(a.url);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}});
 if(articles.length!==raw.length||JSON.stringify(articles).length>15000000)throw new Error('Inventory incomplete or too large.');
 complete=true;
 }catch{error=target.provider==='public_wordpress'?'Public WordPress articles could not be read. Connect this client’s WordPress or Shopify website to enable the published-content check.':'Could not read all published articles. Check the website connection and read-content permissions, then refresh. You can keep writing; review the finished draft before publishing.';}
 const value={clientId:c.id,provider:target.provider,siteUrl:target.siteUrl,articles,complete,error,checkedAt:new Date()};
 await db.insert(siteContentSnapshots).values(value).onConflictDoUpdate({target:[siteContentSnapshots.clientId,siteContentSnapshots.provider],set:value});return value;
 }));
 const seen=new Set<string>();const articles=results.flatMap(r=>r.articles).filter(a=>{if(seen.has(a.url))return false;seen.add(a.url);return true;});
 return {articles,complete:results.length>0&&results.every(r=>r.complete),sources:results.map(r=>({provider:r.provider,count:r.articles.length,complete:r.complete,checkedAt:r.checkedAt.toISOString(),error:r.error}))};
}
