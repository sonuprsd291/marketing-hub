import 'server-only';
import {and,eq,gte,inArray} from 'drizzle-orm';
import {db,contentIdeas,seoChanges,pageStats} from './db';
import {pageKey,titleChangeBlock,TITLE_COOLDOWN_DAYS} from './ctr-helpers';

/** Pages whose title/description work is finished (rewrite marked done, or a title & meta task completed). They stay out of new suggestions. */
export async function completedCtrPages(clientId:string){
 const rows=await db.select({data:contentIdeas.data}).from(contentIdeas).where(and(eq(contentIdeas.clientId,clientId),eq(contentIdeas.status,'done'),inArray(contentIdeas.type,['ctr_rewrite','ctr_fix'])));
 return new Set(rows.map(r=>pageKey(String(r.data.page??''))).filter(Boolean));
}

/** What protects a page's title right now: changed by any tool in the cooldown window, and its recent Search Console clicks. */
export async function titleGuard(clientId:string,now=new Date()){
 const since=new Date(now.getTime()-TITLE_COOLDOWN_DAYS*86400000);
 const [changes,stats]=await Promise.all([
  db.select({url:seoChanges.url}).from(seoChanges).where(and(eq(seoChanges.clientId,clientId),inArray(seoChanges.field,['title','meta']),inArray(seoChanges.status,['approved','queued','live','verified']),gte(seoChanges.createdAt,since))),
  db.select({page:pageStats.page,clicks:pageStats.clicks}).from(pageStats).where(eq(pageStats.clientId,clientId)),
 ]);
 const recent=new Set(changes.map(c=>pageKey(c.url)));
 const clicks=new Map(stats.map(s=>[pageKey(s.page),s.clicks]));
 return {recent,block:(kind:string,url:string)=>titleChangeBlock(kind,{recentlyChanged:recent.has(pageKey(url)),clicks:clicks.get(pageKey(url))??0})};
}
