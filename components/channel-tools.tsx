"use client";
import { Download, Printer, Copy, Check } from "lucide-react";
import { useState } from "react";
import { exportCsv } from "@/lib/channel-navigation";
export function ReportTools({rows,name}:{rows:(string|number)[][];name:string}) {
  return <div className="no-print flex gap-2"><button className="btn" onClick={()=>{const url=URL.createObjectURL(new Blob([exportCsv(rows)],{type:"text/csv;charset=utf-8;"}));const a=document.createElement("a");a.href=url;a.download=`${name}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}}><Download size={13}/>Export CSV</button><button className="btn" onClick={()=>window.print()}><Printer size={13}/>Print / PDF</button></div>;
}
export function CopyText({text,label="Copy",className="btn btn-sm"}:{text:string;label?:string;className?:string}) {const [copied,setCopied]=useState(false),[error,setError]=useState(false);return <><button type="button" className={className} onClick={async()=>{try{await navigator.clipboard.writeText(text);setCopied(true);setError(false);setTimeout(()=>setCopied(false),2000);}catch{setError(true);}}}>{copied?<Check size={12}/>:<Copy size={12}/>} {copied?"Copied":label}</button>{error&&<span role="status" className="text-xs text-amber-700">Select the draft text and copy it manually.</span>}</>;}
