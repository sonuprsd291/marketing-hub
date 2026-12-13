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
export const CONTENT_STANDARD=`GOAL: fully satisfy the searcher. After reading, nobody should need another page. Decide the search intent first (usually a buyer comparing suppliers, or a person learning how something works) and write for that exact reader. Cover every sub-question that reader and an AI assistant expect, in real detail. Every paragraph must add information the reader does not already have; no filler, no generic padding, no keyword stuffing.

PRODUCT FIDELITY: write only about what the business actually sells, in the business's own words from the business profile and brief. Use the exact product nouns the profile uses (if it sells one format, never switch to a related one that it does not sell). Never describe a different product format, service or market than the profile states. If the product, market or process is not stated, do not guess: stay general about that point and list what is missing in factsNeeded (or the Facts to verify list).

INFORMATION GAIN (the most important rule): a generic article that any writer could produce from the title alone will not rank. Every H2 section must contain at least one concrete specific: a number or range, a named standard, licence or authority, a step-by-step process with stages, decision criteria with thresholds, a worked example, or a common mistake and how to avoid it. Vague statements such as "varies by manufacturer", "a few weeks to several months", "high quality" or "meets all regulations" are not allowed: give the typical range or the real criteria, or write [VERIFY]. Say each point once; do not restate the same list as bullets, then a table, then the FAQ.

STRUCTURE (article body, no H1; the website supplies the title):
1. Opening direct answer: 2-3 sentences (40-60 words) that answer the main query immediately, with the primary keyword and the real differentiator. Then "Key takeaways" as 3-5 bullets that each carry a fact, not advice like "choose the right partner".
2. 6-9 H2 sections. Headings must be specific and meaningful, naming the actual subject, question or outcome (for example "How much does [the product] cost per unit, and what changes the price?" not "Pricing"). NEVER use generic or templated headings such as Introduction, Overview, Conclusion, Benefits, Tips, Understanding X, Everything you need to know, "What key considerations should businesses keep in mind", "How can businesses leverage X for growth". Use question-style headings only where people really ask them. Use H3 for sub-points.
3. Begin each section with a one or two sentence answer to its heading, then support it with detail: the how, the numbers, the trade-off.
4. Include at least one Markdown table with 3 or more columns and real values (cost drivers with typical ranges, order options with minimum quantity and lead time, specification comparison, or a step with owner and duration). A table that only rates things High/Medium/Low is filler and is not allowed. Include a numbered step-by-step list for any process (for example from enquiry to first delivery).
5. Include a "Frequently asked questions" H2 with 4-6 real questions (People Also Ask style), each as an H3 question followed by a direct 40-70 word answer that includes a specific, never a hedge.
6. End with a specific, business-appropriate next step (a CTA section with a meaningful heading), using only claims that are in the business profile.

AEO/GEO: state facts plainly and self-contained so each passage can be quoted on its own; define key terms the first time; use consistent entity names (brand, product, place); prefer concrete specifics over vague claims; mention the business naturally where relevant.

VOICE: write like a supplier who does this every day, in plain sentences with a clear point of view and practical detail (what to check, what goes wrong, what it costs, how long it takes). Avoid these words and phrases: leverage, ensure, crucial, essential, navigating, unlock, elevate, embark, seamless, robust, game-changer, delve, landscape, "in today's competitive market", "it is important to note", "take the next step".

TRUTH: use only verified facts from the brief and business profile; general, widely-known information is fine. For regulations, name the specific standards, licences and authorities that apply in the business's country (from the profile); if you are not certain of a name, number or threshold, mark it [VERIFY] rather than writing "local and international regulations". Never invent certifications, prices, statistics, studies, customer stories, dates, awards or results. Search Console data shows audience interest, not proof of product claims. List in factsNeeded (3-8 short items; if the output has no such field, end with a short "Facts to verify" list) the facts from the business that would make this article stronger and that you could not verify, such as minimum order quantity, price range, lead time, certifications held, sizes or capacities, materials, or warranty and shelf life, whichever fit this business.

INTERNAL LINKS: from internalLinkChoices pick 4-6 pages that are genuinely relevant and link to them with descriptive, natural keyword anchor text (2-5 words describing the destination, never "click here" or the bare URL), placed in the sentence where the reader would want that page. Use each URL at most once, spread across sections, not in the first sentence or in headings. Use the exact URL given. Never invent URLs; link fewer if few are relevant. No images, raw HTML or external links.

LENGTH: 1500-2200 words, never under 1300. Length must come from specifics, not padding. seoTitle-type fields: 50-60 characters with the primary keyword near the start.`;
export function internalUrls(urls:string[],website:string){
 let host:string;try{host=new URL(website).hostname.replace(/^www\./,'');}catch{return [];}
 return [...new Set(urls.filter(value=>{try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&u.hostname.replace(/^www\./,'')===host;}catch{return false;}}))].slice(0,40);
}
/** Keep only links evidenced by this client's Search Console pages or supplied website. */
export function restrictLinks(markdown:string,allowed:string[]){
 const safe=new Set(allowed);
 return markdown.replace(/!?\[([^\]]*)\]\(([^\s)]+)(?:\s+"[^"]*")?\)/g,(_whole,label:string,url:string)=>safe.has(url)?`[${label}](${url})`:label);
}
export const articleOutput=z.object({title:z.string().min(5).max(180),seoTitle:z.string().min(5).max(90),metaDescription:z.string().min(20).max(200),slug:z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(180),article:z.string().min(6000).max(60000),factsNeeded:z.array(z.string().min(3).max(160)).max(8).optional()});
/** Shortest article ever saved (after the corrective pass) and the length a full draft should reach. */
export const ARTICLE_MIN_CHARS=1200,ARTICLE_TARGET_CHARS=6000;
/** Parses the AI reply without a length floor, so a short draft reaches the corrective pass instead of failing. */
export const articleDraft=articleOutput.extend({article:z.string().min(1).max(60000)});
const GENERIC_HEADING=/^(introduction|overview|conclusion|summary|final thoughts?|benefits|tips|key points|background|getting started|understanding .{0,30}|everything you need to know.*|what is .{0,3})$/i;
/** H2/H3 headings that say nothing specific about the topic. */
export function genericHeadings(article:string){
 return [...article.matchAll(/^#{2,3}\s+(.+?)\s*$/gm)].map(m=>m[1].replace(/[*_`]/g,'').trim()).filter(h=>GENERIC_HEADING.test(h));
}
const FILLER=/\b(leverag(?:e|es|ing)|ensur(?:e|es|ing)|crucial|essential for|navigat(?:e|es|ing) the|unlock(?:s|ing)?|elevate|embark|seamless(?:ly)?|robust|game-?changer|delve|landscape|in today'?s (?:competitive|fast-paced|digital)|it(?:'s| is) important to note|a few weeks to several months)\b/gi;
/** Numeric specifics (quantities, ranges, years, standards); links and heading numbers do not count. */
export function specificCount(article:string){
 return (article.replace(/\[([^\]]*)\]\([^)]*\)/g,'$1').replace(/^#{1,6}\s.*$/gm,'').match(/\b\d[\d,.]*\b/g)??[]).length;
}
/** Filler that makes an article read as generic. Table rows that only rate High/Medium/Low count as filler too. */
export function articleQuality(article:string){
 const words=article.split(/\s+/).filter(Boolean).length;
 const filler=[...new Set((article.match(FILLER)??[]).map(v=>v.toLowerCase()))],fillerCount=(article.match(FILLER)??[]).length;
 const rows=article.split('\n').filter(l=>/^\|.+\|\s*$/.test(l)&&!/^\|[\s:|-]+\|\s*$/.test(l));
 const ratingOnly=rows.length>=3&&rows.slice(1).filter(r=>/\|\s*(high|medium|low)\s*\|/i.test(r)).length>=Math.ceil((rows.length-1)/2);
 const numbers=specificCount(article);
 const problems:string[]=[];
 if(words<1300)problems.push(`Only ${words} words; write at least 1,300 by adding specifics (numbers, ranges, steps, named standards), not padding.`);
 if(fillerCount>=5)problems.push(`Generic filler wording (${filler.slice(0,6).join(', ')}); rewrite those sentences with concrete facts.`);
 if(ratingOnly)problems.push('The table only rates items High/Medium/Low; replace it with real values such as typical ranges, minimums, lead times or specifications.');
 const short=article.length<ARTICLE_TARGET_CHARS;
 if(short&&words>=1300)problems.push(`Only ${article.length.toLocaleString()} characters; the article needs at least ${ARTICLE_TARGET_CHARS.toLocaleString()}.`);
 return {words,filler,fillerCount,ratingOnly,numbers,short,problems,blocking:short||words<1000||fillerCount>=8||ratingOnly};
}
/** Fact markers the AI left for a person to fill ([VERIFY …], [ADD: …]). An article with any of them must not reach the website. */
export function unfilledMarkers(article:string){return [...new Set(article.match(/\[(?:VERIFY|ADD\b)[^\]\n]{0,200}\]/gi)??[])];}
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
  {label:'Concrete numbers and ranges (8+)',pass:specificCount(article)>=8},
  {label:'No generic filler wording',pass:articleQuality(article).fillerCount<5},
 ];
}

/** Safe user-facing diagnostics: never include provider response bodies, keys or prompts. */
export function editorialError(error:unknown){
 const e=error as {name?:string;message?:string};
 if(e?.message==='DUPLICATE_CHECK_INCOMPLETE')return 'The published-article or search-intent check is incomplete. Refresh the website inventory and retry the duplicate check before creating a new article.';
 if(e?.message==='EXISTING_ARTICLE_OVERLAP')return 'This article uses an existing published title or substantially copies published text. Change the title or rewrite the copied sections; related subjects and shared keywords are allowed.';
 if(e?.message==='ARTICLE_TOO_SHORT')return 'The AI wrote an article that was too short, even after a second attempt. Try again, add more detail to the brief, or choose a stronger model in Settings → AI.';
 if(e?.name==='TimeoutError'||e?.name==='AbortError')return 'The AI model took too long to respond. Try again, or choose a faster model in Settings → AI.';
 if(e?.message==='AI_OUTPUT_TRUNCATED')return 'The AI response stopped before it was complete. Try again with a shorter brief, or choose a model with a larger output limit.';
 if(e?.name==='SyntaxError'||e?.name==='ZodError')return 'The AI returned an unexpected response format. Please retry; if it continues, choose a model that supports structured JSON output in Settings → AI.';
 if(e?.message?.startsWith('AI is not configured'))return 'AI is not configured. Set an enabled model and API credentials in Settings → AI.';
 if(e?.message?.startsWith('AI request failed: 401')||e?.message?.startsWith('AI request failed: 403'))return 'The AI provider rejected the credentials. Check Settings → AI.';
 if(e?.message?.startsWith('AI request failed: 429'))return 'The AI provider is rate limiting requests. Wait a moment and try again.';
 if(e?.message==='fetch failed')return 'The AI service could not be reached. Check that your local AI server is running, or verify the endpoint in Settings → AI.';
 return 'Topic discovery could not finish. Your saved work is unchanged. Retry, or check the AI connection in Settings → AI.';
}
