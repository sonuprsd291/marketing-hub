'use client';
import {useState} from 'react';
import {keywordIn} from '@/lib/ctr-helpers';
export function CtrSnippetFields({title,description,url,keyword}:{title:string;description:string;url:string;keyword?:string}){
 const [t,setTitle]=useState(title),[d,setDescription]=useState(description);
 const inTitle=!keyword||keywordIn(t,keyword),inDescription=!keyword||keywordIn(d,keyword);
 return <><label className="block"><span className="label">SEO title <small className={t.length>60?'ctr-length-warning':''}>{t.length}/60</small></span><input name="title" className="input" required minLength={5} maxLength={70} value={t} onChange={e=>setTitle(e.target.value)}/></label><label className="block"><span className="label">Meta description <small className={d.length>155?'ctr-length-warning':''}>{d.length}/155</small></span><textarea name="description" className="input" rows={4} required minLength={30} maxLength={175} value={d} onChange={e=>setDescription(e.target.value)}/></label>{keyword&&<p className={`text-[11px] leading-5 ${inTitle&&inDescription?'text-emerald-700':'text-amber-800'}`} role="status">Target keyword “{keyword}”: title {inTitle?'✓':'✗ missing'} · description {inDescription?'✓':'✗ missing'}{inTitle&&inDescription?'':' — both are required to save.'}</p>}<div className="ctr-search-preview"><small>{url}</small><strong>{t}</strong><p>{d}</p></div></>;
}
