'use client';
import {useState} from 'react';
import {keywordIn} from '@/lib/ctr-helpers';
import {SubmitButton} from './client-widgets';
import {RuleProblems} from './rule-problems';
import type {AdviceHit} from '@/lib/advice-rules';
/** One option with its button. An option that breaks the client's rules can't be used until its wording is changed; the server checks the new wording again. */
export function CtrSnippetFields({title,description,url,keyword,hits,label,primary,children}:{title:string;description:string;url:string;keyword?:string;hits?:AdviceHit[];label:string;primary:boolean;children?:React.ReactNode}){
 const [t,setTitle]=useState(title),[d,setDescription]=useState(description);
 const inTitle=!keyword||keywordIn(t,keyword),inDescription=!keyword||keywordIn(d,keyword);
 const blocked=hits?.length&&t===title&&d===description?'This option breaks the client’s own rules. Change the wording above, or use another option.':undefined;
 return <><label className="block"><span className="label">SEO title <small className={t.length>60?'ctr-length-warning':''}>{t.length}/60</small></span><input name="title" className="input" required minLength={5} maxLength={70} value={t} onChange={e=>setTitle(e.target.value)}/><small className="field-note">Google cuts off titles longer than about 60 characters.</small></label><label className="block"><span className="label">Meta description <small className={d.length>155?'ctr-length-warning':''}>{d.length}/155</small></span><textarea name="description" className="input" rows={4} required minLength={30} maxLength={175} value={d} onChange={e=>setDescription(e.target.value)}/><small className="field-note">One or two sentences. Google cuts them off after about 155 characters.</small></label>{keyword&&<p className={`text-[11px] leading-5 ${inTitle&&inDescription?'text-emerald-700':'text-amber-800'}`} role="status">Target keyword “{keyword}”: title {inTitle?'✓':'✗ missing'} · description {inDescription?'✓':'✗ missing'}{inTitle&&inDescription?'':' — both are required to save.'}</p>}<div className="ctr-search-preview"><small>{url}</small><strong>{t}</strong><p>{d}</p></div>{children}<RuleProblems hits={hits}/><SubmitButton className={primary?'btn-primary':'btn'} blockedReason={blocked}>{label}</SubmitButton></>;
}
