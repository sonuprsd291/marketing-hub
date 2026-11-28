"use client";
import {Select} from "@/components/select";

import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";
import { CalendarDays, Loader2 } from "lucide-react";
import { DATE_PRESETS, DEFAULT_DAYS, selectedRange } from "@/lib/date-range";
import { prettyRange, today } from "@/lib/dates";

export function DateToolbar({ defaultDays=DEFAULT_DAYS, description="Metrics & charts", compare=true, allowFuture=false }: {defaultDays?:number;description?:string;compare?:boolean;allowFuture?:boolean}) {
  const router=useRouter(), pathname=usePathname(), search=useSearchParams();
  const selection=selectedRange({...(allowFuture?{range:"upcoming"}:{}),...Object.fromEntries(search)},defaultDays,allowFuture);
  const [pending,startTransition]=useTransition();
  const panel=useRef<HTMLDetailsElement>(null);
  useEffect(()=>{const outside=(event:PointerEvent)=>{if(panel.current?.open&&!panel.current.contains(event.target as Node))panel.current.removeAttribute("open");};const escape=(event:globalThis.KeyboardEvent)=>{if(event.key==="Escape"&&panel.current?.open){event.preventDefault();event.stopPropagation();panel.current.removeAttribute("open");panel.current.querySelector<HTMLElement>("summary")?.focus();}};document.addEventListener("pointerdown",outside,true);document.addEventListener("keydown",escape);return()=>{document.removeEventListener("pointerdown",outside,true);document.removeEventListener("keydown",escape);};},[]);
  function navigate(preset:string,start?:string,end?:string) {
    const fields=document.querySelectorAll<HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement>("main form:not(.date-filter-form) input:not([type=hidden]), main form:not(.date-filter-form) textarea, main form:not(.date-filter-form) select");
    const dirty=Array.from(fields).some(field=>{
      if(field instanceof HTMLInputElement&&["checkbox","radio"].includes(field.type))return field.checked!==field.defaultChecked;
      if(field instanceof HTMLSelectElement&&field.dataset.initialValue!==undefined)return field.value!==field.dataset.initialValue;
      if(field instanceof HTMLSelectElement)return Array.from(field.options).some(option=>option.selected!==option.defaultSelected&&(option.defaultSelected||field.value!==field.options[0]?.value));
      return field.value!==(field as HTMLInputElement|HTMLTextAreaElement).defaultValue;
    });
    if(dirty&&!window.confirm("Change dates and discard unsaved form changes?"))return;
    const params=new URLSearchParams(search);
    for(const k of ["start","end","ok","error","edit","refreshSocial"])params.delete(k);
    params.set("range",preset);
    if(start)params.set("start",start);if(end)params.set("end",end);
    startTransition(()=>router.push(`${pathname}?${params}`,{scroll:false}));
    panel.current?.removeAttribute("open");
  }
  return <div className="date-toolbar" aria-busy={pending}>
    <div className="date-toolbar-main"><span className="date-toolbar-icon"><CalendarDays size={16}/></span><div><p>{prettyRange(selection.current)}</p><span>{description}{compare && <> · compared with {prettyRange(selection.previous)}</>}</span></div></div>
    <div className="date-controls"><label className="sr-only" htmlFor="date-preset">Reporting period</label><Select searchable={false} aria-label="Reporting period" menuLabel="Reporting period" id="date-preset" value={selection.key} disabled={pending} onChange={e=>{if(e.target.value === "custom")panel.current?.setAttribute("open","");else navigate(e.target.value);}}>{[...(allowFuture?[{value:"upcoming",label:"Next 7 days"}]:[]),...DATE_PRESETS].map(p=><option key={p.value} value={p.value}>{p.label}</option>)}</Select><details ref={panel} className="custom-date-panel"><summary aria-label="Choose custom date range">{pending?<Loader2 size={14} className="animate-spin"/>:<CalendarDays size={14}/>}<span>Custom dates</span></summary><form className="date-filter-form" key={`${selection.current.start}:${selection.current.end}`} onSubmit={event=>{event.preventDefault(); const fd=new FormData(event.currentTarget); const start=String(fd.get("start")),end=String(fd.get("end")); if(selectedRange({range:"custom",start,end},defaultDays,allowFuture).warning){(event.currentTarget.elements.namedItem("end") as HTMLInputElement).setCustomValidity("Choose an ordered range of up to 366 days.");event.currentTarget.reportValidity();return;}navigate("custom",start,end);}}><label>From<input className="input" type="date" name="start" onChange={e=>{const end=e.currentTarget.form?.elements.namedItem("end") as HTMLInputElement|null;end?.setCustomValidity("");}} required max={allowFuture?undefined:today()} defaultValue={selection.current.start}/></label><label>To<input className="input" type="date" name="end" required max={allowFuture?undefined:today()} defaultValue={selection.current.end} onChange={e=>e.currentTarget.setCustomValidity("")}/></label><p>Up to 366 days. Today’s data may be incomplete.</p><button className="btn-primary" disabled={pending}>Apply dates</button></form></details></div>
    {selection.warning&&<p role="status" className="date-warning">{selection.warning}</p>}
  </div>;
}
