'use client';
import { Select } from "@/components/select";
import {useState} from 'react';
import {MAIN_KEYWORD,SUGGESTED_KEYWORD,type TargetChoice} from '@/lib/page-keyword-rules';

const CUSTOM=-1;
/** Pick the keyword the snippet must be written around. Queries another page already ranks for are flagged, not hidden. */
export function CtrTargetKeyword({options,start}:{options:TargetChoice[];start:number}){
 const [choice,setChoice]=useState(start>=0?start:CUSTOM);
 const [custom,setCustom]=useState('');
 const picked=choice>=0?options[choice]:null;
 return <div className="space-y-2">
  <label className="block"><span className="label">Target keyword</span>
   {options.length>0&&<Select className="input" value={choice} onChange={e=>setChoice(Number(e.target.value))} aria-label="Target keyword">
    {options.map((o,i)=><option key={o.query} value={i} disabled={!!o.blocked}>{o.elsewhere||o.blocked?'⚠ ':''}{o.query}{o.own?` · ${o.own==='main'?MAIN_KEYWORD:SUGGESTED_KEYWORD}`:''}{o.impressions>0?` · ${o.impressions.toLocaleString()} impressions · pos ${o.position.toFixed(1)}`:' · not seen in Search Console for this page'}{o.blocked?' · can’t be used here':o.elsewhere?' · targeted by another page':''}</option>)}
    <option value={CUSTOM}>Type my own keyword…</option>
   </Select>}
   {picked?<input type="hidden" name="targetKeyword" value={picked.query}/>:<input name="targetKeyword" required minLength={2} maxLength={80} className={`input ${options.length?'mt-2':''}`} value={custom} onChange={e=>setCustom(e.target.value)} placeholder="The exact search phrase this page should win, e.g. bottled water for hotels"/>}
  </label>
  <p className="text-[11px] leading-5 text-slate-500">The exact phrase will appear in every title and every description. Pick the keyword this page is meant to rank for, not just the query it happens to get impressions for.</p>
  {picked?.elsewhere&&<div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900"><strong>Another page ranks for “{picked.query}”.</strong> <a className="link break-all" href={picked.elsewhere.page} target="_blank" rel="noreferrer">{picked.elsewhere.page.replace(/^https?:\/\//,'')}</a> is at position {picked.elsewhere.position.toFixed(1)}. Writing this page around it can pull traffic from that page. Choose a different keyword unless this is the right page for it.</div>}
 </div>;
}
