"use client";
import {Select} from "@/components/select";
import { startNavigation } from "./nav-progress";

import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";
import { CalendarDays, Loader2 } from "lucide-react";
import { COMPARE_PRESETS, DATE_PRESETS, DEFAULT_DAYS, selectedRange } from "@/lib/date-range";
import { prettyRange, today } from "@/lib/dates";

export function DateToolbar({ defaultDays=DEFAULT_DAYS, description="Metrics & charts", compare=true, allowFuture=false }: {defaultDays?:number;description?:string;compare?:boolean;allowFuture?:boolean}) {
  const router=useRouter(), pathname=usePathname(), search=useSearchParams();
  const selection=selectedRange({...(allowFuture?{range:"upcoming"}:{}),...Object.fromEntries(search)},defaultDays,allowFuture);
  const [pending,startTransition]=useTransition();
  const panel=useRef<HTMLDetailsElement>(null), comparePanel=useRef<HTMLDetailsElement>(null);
  useEffect(()=>{const panels=()=>[panel.current,comparePanel.current].filter((p):p is HTMLDetailsElement=>!!p);const outside=(event:PointerEvent)=>{for(const p of panels())if(p.open&&!p.contains(event.target as Node))p.removeAttribute("open");};const escape=(event:globalThis.KeyboardEvent)=>{const p=panels().find(x=>x.open);if(event.key==="Escape"&&p){event.preventDefault();event.stopPropagation();p.removeAttribute("open");p.querySelector<HTMLElement>("summary")?.focus();}};document.addEventListener("pointerdown",outside,true);document.addEventListener("keydown",escape);return()=>{document.removeEventListener("pointerdown",outside,true);document.removeEventListener("keydown",escape);};},[]);
  function navigate(preset:string,start?:string,end?:string) { go({range:preset,start:start??null,end:end??null}); }
  function compareWith(mode:string,cstart?:string,cend?:string) { go({compare:mode==="previous"?null:mode,cstart:cstart??null,cend:cend??null}); }
  function go(update:Record<string,string|null>) {
    const fields=document.querySelectorAll<HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement>("main form:not(.date-filter-form) input:not([type=hidden]), main form:not(.date-filter-form) textarea, main form:not(.date-filter-form) select");
    const dirty=Array.from(fields).some(field=>{
      if(field instanceof HTMLInputElement&&["checkbox","radio"].includes(field.type))return field.checked!==field.defaultChecked;
      if(field instanceof HTMLSelectElement&&field.dataset.initialValue!==undefined)return field.value!==field.dataset.initialValue;
      if(field instanceof HTMLSelectElement)return Array.from(field.options).some(option=>option.selected!==option.defaultSelected&&(option.defaultSelected||field.value!==field.options[0]?.value));
      return field.value!==(field as HTMLInputElement|HTMLTextAreaElement).defaultValue;
    });
    if(dirty&&!window.confirm("Change dates and discard unsaved form changes?"))return;
    const params=new URLSearchParams(search);
    for(const k of ["ok","error","edit","refreshSocial"])params.delete(k);
    for(const [k,v] of Object.entries(update)){if(v)params.set(k,v);else params.delete(k);}
    const href=`${pathname}?${params}`;startNavigation(href);startTransition(()=>router.push(href,{scroll:false}));
    panel.current?.removeAttribute("open");comparePanel.current?.removeAttribute("open");
  }
  return <div className="date-toolbar" aria-busy={pending}>
    <div className="date-toolbar-main"><div><p>{prettyRange(selection.current)}</p><span>{description}{compare && <> · compared with {selection.compareKey==="year"?"same period last year, ":""}{prettyRange(selection.previous)}</>}</span></div></div>
    <div className="date-controls"><label className="sr-only" htmlFor="date-preset">Reporting period</label><Select searchable={false} aria-label="Reporting period" menuLabel="Reporting period" id="date-preset" value={selection.key} disabled={pending} onChange={e=>{if(e.target.value === "custom")panel.current?.setAttribute("open","");else navigate(e.target.value);}}>{[...(allowFuture?[{value:"upcoming",label:"Next 7 days"}]:[]),...DATE_PRESETS].map(p=><option key={p.value} value={p.value}>{p.label}</option>)}</Select><details ref={panel} className={`custom-date-panel${selection.key==="custom"?"":" is-quiet"}`}><summary aria-label="Choose custom date range">{pending?<Loader2 size={14} className="animate-spin"/>:<CalendarDays size={14}/>}<span>Custom dates</span></summary><form className="date-filter-form" key={`${selection.current.start}:${selection.current.end}`} onSubmit={event=>{event.preventDefault(); const fd=new FormData(event.currentTarget); const start=String(fd.get("start")),end=String(fd.get("end")); if(selectedRange({range:"custom",start,end},defaultDays,allowFuture).warning){(event.currentTarget.elements.namedItem("end") as HTMLInputElement).setCustomValidity("Choose an ordered range of up to 366 days.");event.currentTarget.reportValidity();return;}navigate("custom",start,end);}}><label>From<input className="input" type="date" name="start" onChange={e=>{const end=e.currentTarget.form?.elements.namedItem("end") as HTMLInputElement|null;end?.setCustomValidity("");}} required max={allowFuture?undefined:today()} defaultValue={selection.current.start}/></label><label>To<input className="input" type="date" name="end" required max={allowFuture?undefined:today()} defaultValue={selection.current.end} onChange={e=>e.currentTarget.setCustomValidity("")}/></label><p>Up to 366 days. Today’s data may be incomplete.</p><button className="btn-primary" disabled={pending}>Apply dates</button></form></details>
      {compare&&<><label className="sr-only" htmlFor="date-compare">Compare to</label><Select searchable={false} aria-label="Compare to" menuLabel="Compare to" id="date-compare" value={selection.compareKey} disabled={pending} onChange={e=>{if(e.target.value==="custom")comparePanel.current?.setAttribute("open","");else compareWith(e.target.value);}}>{COMPARE_PRESETS.map(p=><option key={p.value} value={p.value}>{p.value==="previous"?"vs previous period":p.value==="year"?"vs last year":"vs custom dates"}</option>)}</Select>
      <details ref={comparePanel} className={`custom-date-panel${selection.compareKey==="custom"?"":" is-quiet"}`}><summary aria-label="Choose dates to compare with"><CalendarDays size={14}/><span>Compare dates</span></summary><form className="date-filter-form" key={`${selection.previous.start}:${selection.previous.end}`} onSubmit={event=>{event.preventDefault(); const fd=new FormData(event.currentTarget); const cstart=String(fd.get("cstart")),cend=String(fd.get("cend")); if(selectedRange({...Object.fromEntries(search),compare:"custom",cstart,cend},defaultDays,allowFuture).compareKey!=="custom"){(event.currentTarget.elements.namedItem("cend") as HTMLInputElement).setCustomValidity("Choose an ordered range of up to 366 days, ending today or earlier.");event.currentTarget.reportValidity();return;}compareWith("custom",cstart,cend);}}><label>Compare from<input className="input" type="date" name="cstart" required max={today()} defaultValue={selection.previous.start} onChange={e=>{const end=e.currentTarget.form?.elements.namedItem("cend") as HTMLInputElement|null;end?.setCustomValidity("");}}/></label><label>To<input className="input" type="date" name="cend" required max={today()} defaultValue={selection.previous.end} onChange={e=>e.currentTarget.setCustomValidity("")}/></label><p>Any past dates, e.g. last Diwali or the month before a website change. The same number of days as the selected period reads best.</p><button className="btn-primary" disabled={pending}>Compare</button></form></details></>}
    </div>
    {selection.warning&&<p role="status" className="date-warning">{selection.warning}</p>}
  </div>;
}
