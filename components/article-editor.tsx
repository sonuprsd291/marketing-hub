'use client';
import dynamic from 'next/dynamic';
import {useEffect,useRef,useState} from 'react';
const VisualEditor=dynamic(()=>import('./article-editor-inner'),{ssr:false,loading:()=> <div className="rich-editor-loading">Loading editor…</div>});
/** Load the editor only when its draft is opened; retain the original body until edited. */
export function ArticleEditor({value}:{value:string}){
 const root=useRef<HTMLDivElement>(null),field=useRef<HTMLInputElement>(null);
 const [visible,setVisible]=useState(false);
 useEffect(()=>{const node=root.current;if(!node)return;const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){setVisible(true);observer.disconnect();}},{rootMargin:'100px'});observer.observe(node);return()=>observer.disconnect();},[]);
 return <div ref={root} className="visual-article-editor"><input ref={field} type="hidden" name="article" defaultValue={value}/>{visible?<VisualEditor value={value} onChange={markdown=>{if(field.current)field.current.value=markdown;}}/>:<div className="rich-editor-loading">Open this draft to edit its content.</div>}</div>;
}
