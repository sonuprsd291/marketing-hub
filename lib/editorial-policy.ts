import {formatInTimeZone,fromZonedTime} from 'date-fns-tz';
import {addDays,format,parseISO,startOfWeek} from 'date-fns';
import {z} from 'zod';
import {keywordFits} from './ctr-helpers';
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

STRUCTURE (article body, no H1; the website supplies the title). The search intent decides the shape; there is no fixed template:
1. Open with a direct answer: 2-3 sentences (40-60 words) that answer the main query immediately, with the primary keyword and the real differentiator.
2. Then use only the sections this reader needs, in the order they need them: a how-to gets numbered steps; a cost or price question gets the real cost drivers with typical ranges; a comparison gets a comparison table; a quick question gets a short, complete answer and stops. Headings must be specific and meaningful, naming the actual subject, question or outcome (for example "How much does [the product] cost per unit, and what changes the price?" not "Pricing"). NEVER use generic or templated headings such as Introduction, Overview, Conclusion, Benefits, Tips, Understanding X, Everything you need to know. Use question-style headings only where people really ask them. Use H3 for sub-points.
3. Begin each section with a one or two sentence answer to its heading, then support it with detail: the how, the numbers, the trade-off.
4. Add a Markdown table only when it holds real values the reader would compare (ranges, minimums, lead times, specifications). A table that only rates things High/Medium/Low is filler and is not allowed.
5. Add a short questions section only for real questions people ask that the article has not already answered (taken from the supplied search queries where possible). No questions section is better than invented ones.
6. End with a specific, business-appropriate next step, using only claims that are in the business profile.

AEO/GEO: state facts plainly and self-contained so each passage can be quoted on its own; define key terms the first time; use consistent entity names (brand, product, place); prefer concrete specifics over vague claims; mention the business naturally where relevant.

VOICE: write like a supplier who does this every day, in plain sentences with a clear point of view and practical detail (what to check, what goes wrong, what it costs, how long it takes). Avoid these words and phrases: leverage, ensure, crucial, essential, navigating, unlock, elevate, embark, seamless, robust, game-changer, delve, landscape, "in today's competitive market", "it is important to note", "take the next step".

TRUTH: use only verified facts from the brief and business profile; general, widely-known information is fine. For regulations, name the specific standards, licences and authorities that apply in the business's country (from the profile); if you are not certain of a name, number or threshold, mark it [VERIFY] rather than writing "local and international regulations". Never invent certifications, prices, statistics, studies, customer stories, dates, awards or results. Search Console data shows audience interest, not proof of product claims. List in factsNeeded (3-8 short items; if the output has no such field, end with a short "Facts to verify" list) the facts from the business that would make this article stronger and that you could not verify, such as minimum order quantity, price range, lead time, certifications held, sizes or capacities, materials, or warranty and shelf life, whichever fit this business.

INTERNAL LINKS: from internalLinkChoices pick 4-6 pages that are genuinely relevant and link to them with descriptive, natural keyword anchor text (2-5 words describing the destination, never "click here" or the bare URL), placed in the sentence where the reader would want that page. Use each URL at most once, spread across sections, not in the first sentence or in headings. Use the exact URL given. Never invent URLs; link fewer if few are relevant. No images, raw HTML or external links.

LENGTH: as long as the search needs and no longer. A full guide is often 900-2,000 words; a narrow question can be 500. When the input gives targetWords, write about that many words (never under 90% of it) by answering more of the reader's real sub-questions in more depth. Never pad to reach a length: every sentence must add information. seoTitle-type fields: 50-60 characters with the primary keyword near the start.`;
export function internalUrls(urls:string[],website:string){
 let host:string;try{host=new URL(website).hostname.replace(/^www\./,'');}catch{return [];}
 return [...new Set(urls.filter(value=>{try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&u.hostname.replace(/^www\./,'')===host;}catch{return false;}}))].slice(0,40);
}
/** Keep only links evidenced by this client's Search Console pages or supplied website. */
export function restrictLinks(markdown:string,allowed:string[]){
 const safe=new Set(allowed);
 return markdown.replace(/!?\[([^\]]*)\]\(([^\s)]+)(?:\s+"[^"]*")?\)/g,(_whole,label:string,url:string)=>safe.has(url)?`[${label}](${url})`:label);
}
export const articleOutput=z.object({title:z.string().min(5).max(180),seoTitle:z.string().min(5).max(90),metaDescription:z.string().min(20).max(200),slug:z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(180),article:z.string().min(2500).max(60000),factsNeeded:z.array(z.string().min(3).max(160)).max(8).optional()});
/** Shortest article ever saved (after the corrective pass) and the length below which a draft is treated as cut off (about 400 words). Length is not a ranking factor; these only catch failed drafts. */
export const ARTICLE_MIN_CHARS=1200,ARTICLE_TARGET_CHARS=2500;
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
/** Article lengths a person can choose, in words. */
export const ARTICLE_LENGTHS=[{words:800,label:'Short answer · about 800 words'},{words:1500,label:'Standard · about 1,500 words'},{words:2500,label:'Long guide · about 2,500 words'}] as const;
export const ARTICLE_WORDS=1500;
/** The chosen length, or the standard one when none (or an unknown one) is saved. */
export const articleLength=(value:unknown):number=>ARTICLE_LENGTHS.find(l=>l.words===Number(value))?.words??ARTICLE_WORDS;
/** Below 85% of the chosen length an article is sent back to be finished. */
export const shortestFor=(target:number)=>Math.round(target*.85);
/** Filler that makes an article read as generic. Table rows that only rate High/Medium/Low count as filler too. */
export function articleQuality(article:string,target=0){
 const words=article.split(/\s+/).filter(Boolean).length;
 const filler=[...new Set((article.match(FILLER)??[]).map(v=>v.toLowerCase()))],fillerCount=(article.match(FILLER)??[]).length;
 const rows=article.split('\n').filter(l=>/^\|.+\|\s*$/.test(l)&&!/^\|[\s:|-]+\|\s*$/.test(l));
 const ratingOnly=rows.length>=3&&rows.slice(1).filter(r=>/\|\s*(high|medium|low)\s*\|/i.test(r)).length>=Math.ceil((rows.length-1)/2);
 const numbers=specificCount(article);
 const problems:string[]=[];
 const cut=article.length<ARTICLE_TARGET_CHARS||words<400,short=cut||words<shortestFor(target);
 if(target&&short)problems.push(`Only ${words} words; the article must be about ${target}. Keep everything that works and add about ${target-words} words: new H2/H3 sections for sub-questions not answered yet, and more depth in the thin ones (steps, ranges, worked examples, mistakes to avoid). Do not repeat or pad.`);
 else if(short)problems.push(`Only ${words} words; the draft looks cut off. Finish answering the search with specifics (numbers, ranges, steps, named standards), not padding.`);
 if(fillerCount>=5)problems.push(`Generic filler wording (${filler.slice(0,6).join(', ')}); rewrite those sentences with concrete facts.`);
 if(ratingOnly)problems.push('The table only rates items High/Medium/Low; replace it with real values such as typical ranges, minimums, lead times or specifications.');
 return {words,filler,fillerCount,ratingOnly,numbers,short,problems,blocking:short||fillerCount>=8||ratingOnly};
}
/** Fact markers the AI left for a person to fill ([VERIFY …], [ADD: …]). An article with any of them must not reach the website. */
export function unfilledMarkers(article:string){return [...new Set(article.match(/\[(?:VERIFY|ADD\b)[^\]\n]{0,200}\]/gi)??[])];}
export function articleChecks(article:string,keyword:string,metaDescription:string,target=0){
 const links=new Set([...article.matchAll(/\[[^\]]+\]\((https:\/\/[^)\s]+)/g)].map(m=>m[1])).size;
 const opening=article.trim().split(/\n\s*\n/)[0]??'';
 // Checks that matter for the reader and Google. Length is checked only against the length the person chose; table, FAQ and number counts are not ranking factors and are not checked.
 return [
  {label:'Answers the search in the opening',pass:!!opening&&!/^#/.test(opening)&&opening.split(/\s+/).length<=90},
  ...(target?[{label:`At least ${shortestFor(target).toLocaleString('en-IN')} words`,pass:articleQuality(article).words>=shortestFor(target)}]:[]),
  {label:'Clear section headings',pass:/^##\s/m.test(article)},
  {label:'Specific headings (no generic ones)',pass:genericHeadings(article).length===0},
  {label:'Primary keyword in copy',pass:!!keyword&&keywordFits(article,keyword)},
  {label:'Links to related pages on the site',pass:links>=1},
  {label:'Meta description: 120–160 characters',pass:metaDescription.length>=120&&metaDescription.length<=160},
  {label:'No generic filler wording',pass:articleQuality(article).fillerCount<5},
  {label:'No facts left to verify',pass:unfilledMarkers(article).length===0},
 ];
}
/** Safe user-facing diagnostics: never include provider response bodies, keys or prompts. */
export function editorialError(error:unknown){
 const e=error as {name?:string;message?:string};
 if(e?.message==='DUPLICATE_CHECK_INCOMPLETE')return 'The published-article or search-intent check is incomplete. Refresh the website inventory and retry the duplicate check before creating a new article.';
 if(e?.message==='ALL_TOPICS_COVERED')return 'Every topic idea this week already has a page ranking for it. Improve those pages instead (SEO → Pages), or add a topic manually.';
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
