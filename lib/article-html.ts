import {Marked} from 'marked';
import sanitizeHtml from 'sanitize-html';
const escape=(v:string)=>v.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const parser=new Marked({gfm:true,renderer:{html:({text})=>escape(text),image:({text})=>escape(text)}});
/** Formatting shared by previews and website drafts; raw HTML and unsafe links cannot execute. */
export function articleToHtml(text:string){
 const html=parser.parse(text,{async:false});
 return sanitizeHtml(html,{
  allowedTags:['p','h1','h2','h3','h4','h5','h6','ul','ol','li','strong','em','s','blockquote','code','pre','br','hr','table','thead','tbody','tr','th','td','a','span'],
  allowedAttributes:{a:['href','title','rel'],ol:['start'],th:['align'],td:['align']},allowedSchemes:['https'],allowProtocolRelative:false,
  transformTags:{a:(_tag,attrs)=>{let safe=false;try{const u=new URL(attrs.href);safe=u.protocol==='https:'&&!u.username&&!u.password;}catch{}return {tagName:safe?'a':'span',attribs:safe?{href:attrs.href,rel:'noopener noreferrer',...(attrs.title?{title:attrs.title}:{})}:{}};}},
 }).trim();
}
