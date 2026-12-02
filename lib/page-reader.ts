import 'server-only';
import type {Client} from './db';
import {clientPage} from './ctr-rewriter';
import {safeFetch} from './safe-fetch';
const ENT:Record<string,string>={amp:'&',quot:'"',apos:"'",lt:'<',gt:'>',nbsp:' ',ndash:'–',mdash:'—',rsquo:'’',lsquo:'‘',ldquo:'“',rdquo:'”',hellip:'…',rupee:'₹',copy:'©',reg:'®',trade:'™'};
const decode=(v:string)=>v.replace(/&#x([0-9a-f]+);/gi,(_m,h)=>String.fromCodePoint(parseInt(h,16))).replace(/&#(\d+);/g,(_m,d)=>String.fromCodePoint(Number(d))).replace(/&([a-z]+);/gi,(m,n)=>ENT[n.toLowerCase()]??m);
/** Reads a public page on this client's own website as Markdown-ish text (headings, paragraphs, list items). */
/** allowShort: an empty or nearly empty page is returned as is (thin-content drafts start from it) instead of failing. */
export async function readPageMarkdown(c:Pick<Client,'website'|'gscSiteUrl'>,page:string,max=14000,allowShort=false){
 const url=clientPage(c,page);
 const res=await safeFetch(url,{signal:AbortSignal.timeout(20000),headers:{'user-agent':'MarketingHubRefresh/1.0'}});
 if(!res.ok)throw new Error('PAGE_UNREADABLE');
 clientPage(c,res.url);
 let html=(await res.text()).slice(0,600000);
 html=html.replace(/<(script|style|noscript|svg|nav|footer|header|form)[\s\S]*?<\/\1>/gi,' ');
 const main=/<main[\s\S]*?<\/main>/i.exec(html)?.[0]??/<article[\s\S]*?<\/article>/i.exec(html)?.[0]??html;
 const text=decode(main.replace(/<h([1-3])[^>]*>([\s\S]*?)<\/h\1>/gi,(_m,l,t)=>`\n${'#'.repeat(Number(l))} ${t.replace(/<[^>]+>/g,'')}\n`).replace(/<li[^>]*>/gi,'\n- ').replace(/<\/(p|div|section|tr)>/gi,'\n').replace(/<br\s*\/?>/gi,'\n').replace(/<[^>]+>/g,' ')).replace(/[ \t]+/g,' ').replace(/\n\s*\n+/g,'\n').trim();
 if(text.length<200&&!allowShort)throw new Error('PAGE_UNREADABLE');
 const title=decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]??'').replace(/\s+/g,' ').trim();
 const description=decode(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["']/i.exec(html)?.[1]??/<meta[^>]+content=["']([^"']*)["'][^>]*name=["']description["']/i.exec(html)?.[1]??'').replace(/\s+/g,' ').trim();
 return {url,title,description,text:text.slice(0,max)};
}
