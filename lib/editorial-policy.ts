import {formatInTimeZone,fromZonedTime} from 'date-fns-tz';
import {addDays,format,parseISO,startOfWeek} from 'date-fns';
import {z} from 'zod';
export const WEEKDAYS=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
export function zone(value:string){try{new Intl.DateTimeFormat('en',{timeZone:value});return value;}catch{throw new Error('Choose a valid IANA timezone, for example Asia/Kolkata.');}}
export const localDay=(now:Date,tz:string)=>formatInTimeZone(now,zone(tz),'yyyy-MM-dd');
export const shiftDay=(day:string,n:number)=>format(addDays(parseISO(day),n),'yyyy-MM-dd');
export const monday=(day:string)=>format(startOfWeek(parseISO(day),{weekStartsOn:1}),'yyyy-MM-dd');
export function scheduledInstant(day:string,time:string,tz:string){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||format(parseISO(day),'yyyy-MM-dd')!==day||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw new Error('Choose a valid date and time.');
 const result=fromZonedTime(`${day}T${time}:00`,zone(tz));
 if(formatInTimeZone(result,tz,'yyyy-MM-dd HH:mm')!==`${day} ${time}`)throw new Error('This time does not exist in this timezone. Choose another time.');
 return result;
}
export function automationDue(now:Date,config:{timezone:string;time:string;days:number[];enabledAt:Date}){
 const day=localDay(now,config.timezone),due=scheduledInstant(day,config.time,config.timezone);
 const weekday=new Date(`${day}T12:00:00Z`).getUTCDay();
 return config.days.includes(weekday)&&now>=due&&due>=config.enabledAt?day:null;
}
/** Shared writing standard for every long-form SEO tool: article drafting, manual drafts and refreshes. */
export const CONTENT_STANDARD=`GOAL: fully satisfy the searcher. After reading, nobody should need another page: cover every sub-question a person (and an AI assistant) expects for this topic, concisely but in real detail. Every paragraph must add value; no filler, no generic padding, no keyword stuffing.

STRUCTURE (article body, no H1; the website supplies the title):
1. Opening direct answer: 2-3 sentences (40-60 words) that answer the main query immediately, with the primary keyword. Then "Key takeaways" as 3-5 bullet points.
2. 5-8 H2 sections. Headings must be specific and meaningful, naming the actual subject, question or outcome (for example "How much does white label packaged water cost per bottle?" not "Pricing"). NEVER use generic headings such as Introduction, Overview, Conclusion, Final thoughts, Benefits, Tips, Understanding X, Everything you need to know. Use question-style headings where people really ask them. Use H3 for sub-points.
3. Begin each section with a one or two sentence answer to its heading, then support it with detail.
4. Make the content rich: use bullet or numbered lists for features, steps and criteria; include at least one Markdown table (comparison, options, specs, checklist or cost factors) with a clear header row; use short paragraphs; bold key terms sparingly. Add a step-by-step list where the topic involves a process.
5. Include a "Frequently asked questions" H2 with 4-6 real questions people ask (People Also Ask style), each as an H3 question followed by a direct 40-70 word answer.
6. End with a specific, business-appropriate next step (a CTA section with a meaningful heading), not a generic conclusion.

AEO/GEO: state facts plainly and self-contained so each passage can be quoted on its own; define key terms the first time; use consistent entity names (brand, product, place); prefer concrete specifics (numbers, ranges, steps, criteria) over vague claims; mention the business naturally where relevant.

TRUTH: use only verified facts from the brief and business profile; general, widely-known information is fine. Mark anything uncertain [VERIFY]. Never invent certifications, prices, statistics, studies, customer stories, dates, awards or results. Search Console data shows audience interest, not proof of product claims.

INTERNAL LINKS: from internalLinkChoices pick 4-6 pages that are genuinely relevant and link to them with descriptive, natural keyword anchor text (2-5 words describing the destination, never "click here" or the bare URL), placed in the sentence where the reader would want that page. Use each URL at most once, spread across sections, not in the first sentence or in headings. Use the exact URL given. Never invent URLs; link fewer if few are relevant. No images, raw HTML or external links.

LENGTH: as long as needed to be complete and no longer (normally 1400-2000 words). seoTitle-type fields: 50-60 characters with the primary keyword near the start.`;
export function internalUrls(urls:string[],website:string){
 let host:string;try{host=new URL(website).hostname.replace(/^www\./,'');}catch{return [];}
 return [...new Set(urls.filter(value=>{try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&u.hostname.replace(/^www\./,'')===host;}catch{return false;}}))].slice(0,40);
}
/** Keep only links evidenced by this client's Search Console pages or supplied website. */
export function restrictLinks(markdown:string,allowed:string[]){
 const safe=new Set(allowed);
 return markdown.replace(/!?\[([^\]]*)\]\(([^\s)]+)(?:\s+"[^"]*")?\)/g,(_whole,label:string,url:string)=>safe.has(url)?`[${label}](${url})`:label);
}
export const articleOutput=z.object({title:z.string().min(5).max(180),seoTitle:z.string().min(5).max(90),metaDescription:z.string().min(20).max(200),slug:z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(180),article:z.string().min(1200).max(60000)});
const GENERIC_HEADING=/^(introduction|overview|conclusion|summary|final thoughts?|benefits|tips|key points|background|getting started|understanding .{0,30}|everything you need to know.*|what is .{0,3})$/i;
/** H2/H3 headings that say nothing specific about the topic. */
export function genericHeadings(article:string){
 return [...article.matchAll(/^#{2,3}\s+(.+?)\s*$/gm)].map(m=>m[1].replace(/[*_`]/g,'').trim()).filter(h=>GENERIC_HEADING.test(h));
}
export function articleChecks(article:string,keyword:string,metaDescription:string){
 const words=article.split(/\s+/).filter(Boolean).length;
 const links=new Set([...article.matchAll(/\[[^\]]+\]\((https:\/\/[^)\s]+)/g)].map(m=>m[1])).size;
 const faq=/^#{2,3}\s+.*(faq|frequently asked|questions)/im.test(article);
 return [
  {label:'At least 1,000 words',pass:words>=1000},
  {label:'Clear section headings',pass:/^##\s/m.test(article)},
  {label:'Specific headings (no generic ones)',pass:genericHeadings(article).length===0},
  {label:'Primary keyword in copy',pass:!!keyword&&article.toLowerCase().includes(keyword.toLowerCase())},
  {label:'Bullet or numbered lists',pass:/^\s*(?:[-*]|\d+\.)\s+\S/m.test(article)},
  {label:'Comparison table',pass:/^\|.+\|\s*\n\|[\s:|-]+\|/m.test(article)},
  {label:'FAQ section for answer engines',pass:faq},
  {label:'3+ internal links',pass:links>=3},
  {label:'Meta description: 120–160 characters',pass:metaDescription.length>=120&&metaDescription.length<=160},
 ];
}

/** Safe user-facing diagnostics: never include provider response bodies, keys or prompts. */
export function editorialError(error:unknown){
 const e=error as {name?:string;message?:string};
 if(e?.message==='DUPLICATE_CHECK_INCOMPLETE')return 'The published-article or search-intent check is incomplete. Refresh the website inventory and retry the duplicate check before creating a new article.';
 if(e?.message==='EXISTING_ARTICLE_OVERLAP')return 'This article uses an existing published title or substantially copies published text. Change the title or rewrite the copied sections; related subjects and shared keywords are allowed.';
 if(e?.name==='TimeoutError'||e?.name==='AbortError')return 'The AI model took too long to respond. Try again, or choose a faster model in Settings → AI.';
 if(e?.message==='AI_OUTPUT_TRUNCATED')return 'The AI response stopped before it was complete. Try again with a shorter brief, or choose a model with a larger output limit.';
 if(e?.name==='SyntaxError'||e?.name==='ZodError')return 'The AI returned an unexpected response format. Please retry; if it continues, choose a model that supports structured JSON output in Settings → AI.';
 if(e?.message?.startsWith('AI is not configured'))return 'AI is not configured. Set an enabled model and API credentials in Settings → AI.';
 if(e?.message?.startsWith('AI request failed: 401')||e?.message?.startsWith('AI request failed: 403'))return 'The AI provider rejected the credentials. Check Settings → AI.';
 if(e?.message?.startsWith('AI request failed: 429'))return 'The AI provider is rate limiting requests. Wait a moment and try again.';
 if(e?.message==='fetch failed')return 'The AI service could not be reached. Check that your local AI server is running, or verify the endpoint in Settings → AI.';
 return 'Topic discovery could not finish. Your saved work is unchanged. Retry, or check the AI connection in Settings → AI.';
}
