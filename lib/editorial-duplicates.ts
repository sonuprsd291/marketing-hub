import 'server-only';
import {createHash} from 'node:crypto';
import {publishedInventory,type Inventory} from './published-content';
import {contentMatches,DUPLICATE_POLICY_VERSION,type ContentMatch} from './content-overlap';
import type {Client} from './db';
export type DuplicateReview={policyVersion?:string;checkedAt:string;complete:boolean;count:number;matches:ContentMatch[];inventoryKey:string;topicKey:string;intentChecked:boolean;notice:string|null};
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
type Topic={title:string;keywords:string[];brief:string;article?:string};
/** Related subjects are useful references, never a gate. No AI similarity classification. */
export async function assessTopics(topics:Topic[],inventory:Inventory):Promise<DuplicateReview[]>{
 const inventoryKey=hash(inventory.articles),checkedAt=new Date().toISOString();
 return topics.map(t=>({policyVersion:DUPLICATE_POLICY_VERSION,checkedAt,complete:inventory.complete,count:inventory.articles.length,matches:contentMatches(t.title,t.keywords,t.article??'',inventory.articles),inventoryKey,topicKey:hash({title:t.title,keywords:t.keywords,brief:t.brief}),intentChecked:true,notice:inventory.complete?null:'Website coverage is incomplete. You can still write; review the finished draft before publishing.'}));
}
export async function checkArticle(c:Client,topic:Topic,_previous?:DuplicateReview,force=false){
 // Always use current rules; old broad AI classifications are deliberately discarded.
 const inventory=await publishedInventory(c,force);
 return {review:(await assessTopics([topic],inventory))[0],inventory};
}
export function assertArticleClear(review:DuplicateReview){
 if(review.policyVersion===DUPLICATE_POLICY_VERSION&&review.matches.some(m=>m.level==='duplicate'))throw new Error('EXISTING_ARTICLE_OVERLAP');
}
