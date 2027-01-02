export type PublishedArticle={id:string;title:string;url:string;body:string;keywords:string[];publishedAt:string|null};
const entities:Record<string,string>={amp:'&',quot:'"',apos:"'",nbsp:' ',lt:'<',gt:'>'};
export function plainText(html:string){return html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,' ').replace(/<[^>]*>/g,' ').replace(/&#(x[0-9a-f]+|\d+);/gi,(_,n:string)=>{const c=n[0].toLowerCase()==='x'?parseInt(n.slice(1),16):Number(n);return c>0&&c<=0x10ffff?String.fromCodePoint(c):' ';}).replace(/&(amp|quot|apos|nbsp|lt|gt);/g,(_,n:string)=>entities[n]).replace(/\s+/g,' ').trim();}
const stop=new Set('a an the and or of to for in on with your our how what why is are best guide complete ultimate tips article'.split(' '));
export function terms(value:string){return plainText(value).toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}\s]/gu,' ').split(/\s+/).filter(w=>w.length>2&&!stop.has(w)).map(w=>w.length>5&&w.endsWith('ies')?w.slice(0,-3)+'y':w.length>4&&w.endsWith('s')?w.slice(0,-1):w);}
export const DUPLICATE_POLICY_VERSION='exact-title-or-copied-text-v2';
/** A title without its signs and capitals, to see whether two are the same. */
export const titleKey=(s:string)=>plainText(s).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu,' ').replace(/\s+/g,' ').trim();
function similarity(a:Set<string>,b:Set<string>){const common=[...a].filter(w=>b.has(w)).length;return common/Math.max(1,a.size+b.size-common);}
function shingles(text:string){const words=plainText(text).toLowerCase().split(/\s+/);return new Set(words.slice(0,-4).map((_,i)=>words.slice(i,i+5).join(' ')));}
export type ContentMatch={title:string;url:string;level:'duplicate'|'overlap';reason:string;score:number};
export function contentMatches(title:string,_keywords:string[],article:string,published:PublishedArticle[]):ContentMatch[]{
 const titleTerms=new Set(terms(title)),body=article.split(/\s+/).length>=100?shingles(article):null;
 return published.flatMap<ContentMatch>(p=>{
 const pt=new Set(terms(p.title)),score=similarity(titleTerms,pt);
 const exact=titleKey(title).length>0&&titleKey(title)===titleKey(p.title);
 let copied=0;if(body&&p.body.split(/\s+/).length>=100){const other=shingles(p.body);copied=[...body].filter(s=>other.has(s)).length/Math.max(1,body.size);}

 if(exact||copied>=.8)return [{title:p.title,url:p.url,level:'duplicate' as const,reason:copied>=.8?'Mostly the same text':'Same title',score:Math.max(score,copied)}];
 if(score>=.65&&[...titleTerms].filter(w=>pt.has(w)).length>=4)return [{title:p.title,url:p.url,level:'overlap' as const,reason:'A similar subject',score:score}];
 return [];
 }).sort((a,b)=>(a.level==='duplicate'?0:1)-(b.level==='duplicate'?0:1)||b.score-a.score).slice(0,5);
}

/** Include relevant passages, even when the answer is deep in a long published article. */
export function topicExcerpt(body:string,target:Set<string>){
 const sentences=body.split(/(?<=[.!?])\s+/).map((text,index)=>({text,index,score:terms(text).filter(w=>target.has(w)).length/Math.sqrt(Math.max(1,terms(text).length))}));
 const passages=sentences.filter(s=>s.score>0).sort((a,b)=>b.score-a.score).slice(0,3).sort((a,b)=>a.index-b.index).map(s=>s.text.slice(0,160));
 return [body.slice(0,160),...passages].join(' … ').slice(0,650);
}
