'use client';
import {useState} from 'react';
export function CtrSnippetFields({title,description,url}:{title:string;description:string;url:string}){
 const [t,setTitle]=useState(title),[d,setDescription]=useState(description);
 return <><label className="block"><span className="label">SEO title <small className={t.length>60?'ctr-length-warning':''}>{t.length}/60</small></span><input name="title" className="input" required minLength={5} maxLength={70} value={t} onChange={e=>setTitle(e.target.value)}/></label><label className="block"><span className="label">Meta description <small className={d.length>155?'ctr-length-warning':''}>{d.length}/155</small></span><textarea name="description" className="input" rows={4} required minLength={30} maxLength={175} value={d} onChange={e=>setDescription(e.target.value)}/></label><div className="ctr-search-preview"><small>{url}</small><strong>{t}</strong><p>{d}</p></div></>;
}
