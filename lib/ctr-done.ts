import 'server-only';
import {and,eq,inArray} from 'drizzle-orm';
import {db,contentIdeas} from './db';
import {pageKey} from './ctr-helpers';

/** Pages whose title/description work is finished (rewrite marked done, or a title & meta task completed). They stay out of new suggestions. */
export async function completedCtrPages(clientId:string){
 const rows=await db.select({data:contentIdeas.data}).from(contentIdeas).where(and(eq(contentIdeas.clientId,clientId),eq(contentIdeas.status,'done'),inArray(contentIdeas.type,['ctr_rewrite','ctr_fix'])));
 return new Set(rows.map(r=>pageKey(String(r.data.page??''))).filter(Boolean));
}
