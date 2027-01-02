import 'server-only';
import {and,eq,inArray,sql} from 'drizzle-orm';
import {db,contentIdeas,seoChanges,pageStats} from './db';
import {pageKey,titleChangeBlock,TITLE_COOLDOWN_DAYS} from './ctr-helpers';
import {frozenPages} from './seo-safe';
import {freezeBlock} from './seo-safe-rules';
import {today} from './dates';

/** Pages whose title/description work is finished (rewrite marked done, or a title & meta task completed). They stay out of new suggestions. */
export async function completedCtrPages(clientId:string){
 const rows=await db.select({data:contentIdeas.data}).from(contentIdeas).where(and(eq(contentIdeas.clientId,clientId),eq(contentIdeas.status,'done'),inArray(contentIdeas.type,['ctr_rewrite','ctr_fix'])));
 return new Set(rows.map(r=>pageKey(String(r.data.page??''))).filter(Boolean));
}

/** What protects a page's title right now: changed by any tool in the cooldown window, and its recent Search Console clicks. */
export async function titleGuard(clientId:string,now=new Date()){
 const since=new Date(now.getTime()-TITLE_COOLDOWN_DAYS*86400000);
 const [changes,stats,releases]=await Promise.all([
  db.select({url:seoChanges.url}).from(seoChanges).where(and(eq(seoChanges.clientId,clientId),inArray(seoChanges.field,['title','meta']),inArray(seoChanges.status,['approved','queued','live','verified']),sql`coalesce(${seoChanges.appliedAt},${seoChanges.approvedAt},${seoChanges.createdAt}) >= ${since}`)),
  db.select({page:pageStats.page,clicks:pageStats.clicks}).from(pageStats).where(eq(pageStats.clientId,clientId)),
  frozenPages(clientId),
 ]);
 // Pages changed outside the Hub are frozen too, so they count as recently changed.
 const frozen=new Map([...releases.values()].map(r=>[pageKey(r.url),r]));
 const changed=new Set(changes.map(c=>pageKey(c.url))),recent=new Set([...changed,...frozen.keys()]);
 const clicks=new Map(stats.map(s=>[pageKey(s.page),s.clicks]));
 return {recent,block:(kind:string,url:string)=>{
  const k=pageKey(url),why=titleChangeBlock(kind,{recentlyChanged:recent.has(k),clicks:clicks.get(k)??0});
  return why&&!changed.has(k)?freezeBlock(frozen.get(k),'title','set',today())??why:why;
 }};
}
