"use client";
import {Children,Fragment,isValidElement,useEffect,useId,useMemo,useRef,useState,type ReactNode,type SelectHTMLAttributes,type KeyboardEvent} from "react";
import {createPortal} from "react-dom";
import {Check,ChevronDown,Search,X} from "lucide-react";
import {cn} from "@/lib/format";

type Option={value:string;label:string;disabled:boolean;group?:string};
type Props=Omit<SelectHTMLAttributes<HTMLSelectElement>,"multiple"|"size">&{searchable?:boolean;menuLabel?:string;allowCustom?:boolean;customLabel?:string;searchPlaceholder?:string;/** Most options shown at once; searching finds the rest. */limit?:number;/** Picture shown before each option and in the closed box. */iconOf?:(option:{value:string;label:string})=>ReactNode;/** An option named after its group stands in for the group heading, with the rest of the group under it. */nested?:boolean;menuClassName?:string;emptyLabel?:string;/** Tallest the menu may get, in px. */menuHeight?:number};
function textOf(node:ReactNode):string{return Children.toArray(node).map(n=>isValidElement(n)?textOf((n.props as {children?:ReactNode}).children):String(n)).join("");}
function optionsOf(children:ReactNode,group?:string):Option[]{return Children.toArray(children).flatMap(child=>{if(!isValidElement(child))return [];const p=child.props as {value?:string|number;children?:ReactNode;disabled?:boolean;label?:string};if(child.type==="option")return [{value:String(p.value??textOf(p.children)),label:p.label??textOf(p.children),disabled:Boolean(p.disabled),group}];return optionsOf(p.children,child.type==="optgroup"?p.label:group);});}

function OptionRow({option,icon,child,index,id,highlighted,selected,onSelect,onHighlight}:{option:Option;icon?:ReactNode;child:boolean;index:number;id:string;highlighted:boolean;selected:boolean;onSelect:(value:string,disabled:boolean)=>void;onHighlight:(value:string)=>void}){
 return <div role="option" id={`${id}-${index}`} data-option-index={index} aria-selected={selected} aria-disabled={option.disabled||undefined} className={cn("dbs-select-option",child&&"is-grouped",highlighted&&"is-highlighted",selected&&"is-selected",option.disabled&&"is-disabled")} onPointerMove={()=>{if(!option.disabled)onHighlight(option.value);}} onPointerDown={event=>event.preventDefault()} onClick={event=>{event.preventDefault();event.stopPropagation();onSelect(option.value,option.disabled);}}>{icon}<span className="dbs-select-option-text">{option.label}</span>{selected&&<Check size={15} aria-hidden="true"/>}</div>;
}

/** Custom listbox UI backed by a real select for FormData, required validation and existing change handlers. */
export function Select({children,value,defaultValue,onChange,className,disabled,id,name,required,searchable,menuLabel,allowCustom=false,customLabel,searchPlaceholder,limit,iconOf,nested=false,menuClassName,emptyLabel,menuHeight=360,...props}:Props){
 const uid=useId().replace(/:/g,""),controlId=id??`select-${uid}`,listId=`${controlId}-list`;
 const native=useRef<HTMLSelectElement>(null),trigger=useRef<HTMLButtonElement>(null),panel=useRef<HTMLDivElement>(null),search=useRef<HTMLInputElement>(null);
 const baseOptions=useMemo(()=>optionsOf(children),[children]),[uncontrolled,setUncontrolled]=useState(String(defaultValue??baseOptions.find(o=>!o.disabled)?.value??""));
 const [initialValue]=useState(String(value??defaultValue??baseOptions.find(o=>!o.disabled)?.value??""));
 const candidate=String(value??uncontrolled);
 const options:Option[]=useMemo(()=>allowCustom&&candidate&&!baseOptions.some(o=>o.value===candidate)?[...baseOptions,{value:candidate,label:candidate,disabled:false}]:baseOptions,[baseOptions,allowCustom,candidate]);
 const selected=options.find(o=>o.value===candidate)??options[0];
 const [invalid,setInvalid]=useState(false);
 const [open,setOpen]=useState(false),[query,setQuery]=useState(""),[active,setActive]=useState<string|null>(null),[position,setPosition]=useState<{left:number;top?:number;bottom?:number;width:number;maxHeight:number}>({left:0,top:0,width:280,maxHeight:340});
 /** A menu opened inside a dialog must be drawn in it: the rest of the page sits behind and can't be clicked. */
 const [host,setHost]=useState<HTMLElement|null>(null);
 const buffer=useRef({text:"",at:0});
 const canSearch=searchable??(allowCustom||options.length>=8);
 const customValue=query.trim();
 const customOption:Option|null=allowCustom&&customValue&&!options.some(o=>o.value===customValue)?{value:customValue,label:`${customLabel??"Use"} “${customValue}”`,disabled:false}:null;
 const hits=options.filter(o=>`${o.label} ${o.group??""}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())),hidden=limit?Math.max(0,hits.length-limit):0;
 const matches:Option[]=[...(hidden?hits.slice(0,limit):hits),...(customOption?[customOption]:[])];
 const isParent=(o:Option)=>nested&&Boolean(o.group)&&o.group===o.label;
 const enabled=matches.filter(o=>!o.disabled);
 const highlighted=enabled.find(o=>o.value===active)??enabled[0];
 const label=props["aria-label"]??menuLabel??name??"Choose an option";
 function place(){const box=trigger.current?.getBoundingClientRect();if(!box)return;const view=document.documentElement.clientWidth,width=Math.min(Math.max(box.width,canSearch?280:180),view-24);const below=(window.visualViewport?.height??window.innerHeight)+(window.visualViewport?.offsetTop??0)-box.bottom-12,above=box.top-12;const desired=Math.min(menuHeight,options.length*42+20+(canSearch?58:0));const up=below<Math.min(desired,220)&&above>below;const maxHeight=Math.max(100,Math.min(menuHeight,up?above:below));setPosition({left:Math.max(12,box.left+width>view-12?Math.min(box.right,view-12)-width:box.left),...(up?{bottom:document.documentElement.clientHeight-box.top+8}:{top:box.bottom+8}),width,maxHeight});}
 function show(last=false){if(disabled)return;setHost(trigger.current?.closest<HTMLElement>("dialog[open]")??document.body);setQuery("");setActive((last?options.filter(o=>!o.disabled).at(-1):selected)?.value??null);place();setOpen(true);}
 function close(focus=false){setOpen(false);if(focus)trigger.current?.focus();}
 function handleChoose(optionValue:string,optionDisabled=false){if(optionDisabled||disabled)return;const node=native.current;if(node){node.value=optionValue;node.dispatchEvent(new Event("change",{bubbles:true}));}close(true);}
 function keydown(event:KeyboardEvent<HTMLElement>){
  if(event.key==="Escape"&&open){event.preventDefault();event.stopPropagation();close(true);return;}
  if(event.key==="Tab"){if(open&&event.target===search.current)trigger.current?.focus();close();return;}
  if(["ArrowDown","ArrowUp","Home","End"].includes(event.key)){
   if(event.target===search.current&&["Home","End"].includes(event.key))return;
   event.preventDefault();if(!open){show(event.key==="ArrowUp"||event.key==="End");return;}
   const index=enabled.findIndex(o=>o.value===highlighted?.value);const next=event.key==="Home"?0:event.key==="End"?enabled.length-1:(index+(event.key==="ArrowDown"?1:-1)+enabled.length)%enabled.length;setActive(enabled[next]?.value??null);return;
  }
  if(event.key==="Enter"||(event.key===" "&&event.target!==search.current)){event.preventDefault();if(open&&highlighted)handleChoose(highlighted.value,highlighted.disabled);else if(!open)show();return;}
  if(!open&&event.key.length===1&&!event.ctrlKey&&!event.metaKey&&!event.altKey){event.preventDefault();const now=event.timeStamp;buffer.current={text:(now-buffer.current.at>700?"":buffer.current.text)+event.key.toLocaleLowerCase(),at:now};const found=options.find(o=>!o.disabled&&o.label.toLocaleLowerCase().startsWith(buffer.current.text));if(found)handleChoose(found.value,found.disabled);}
 }
 useEffect(()=>{if(!open)return;const pointer=(e:PointerEvent)=>{if(!panel.current?.contains(e.target as Node)&&!trigger.current?.contains(e.target as Node))close();};const resize=()=>place();const scroll=(e:Event)=>{if(!panel.current?.contains(e.target as Node))place();};window.visualViewport?.addEventListener("resize",resize);document.addEventListener("pointerdown",pointer,true);window.addEventListener("resize",resize);document.addEventListener("scroll",scroll,true);if(canSearch)search.current?.focus();return()=>{window.visualViewport?.removeEventListener("resize",resize);document.removeEventListener("pointerdown",pointer,true);window.removeEventListener("resize",resize);document.removeEventListener("scroll",scroll,true);};});
 useEffect(()=>{if(open&&highlighted)panel.current?.querySelector<HTMLElement>(`[data-option-index="${options.findIndex(o=>o.value===highlighted.value)}"]`)?.scrollIntoView({block:"nearest"});},[open,highlighted,options]);
 useEffect(()=>{const form=native.current?.form;if(!form)return;const reset=()=>{setUncontrolled(String(defaultValue??options.find(o=>!o.disabled)?.value??""));close();};form.addEventListener("reset",reset);return()=>form.removeEventListener("reset",reset);},[defaultValue,options]);
 const activeId=highlighted?`${listId}-${options.findIndex(o=>o.value===highlighted.value)}`:undefined;
 return <span className="dbs-select">

  <button {...{"aria-label":props["aria-label"],"aria-labelledby":props["aria-labelledby"],"aria-describedby":[props["aria-describedby"],invalid?`${controlId}-error`:null].filter(Boolean).join(" ")||undefined}} ref={trigger} id={controlId} type="button" role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={open?listId:undefined} aria-activedescendant={open?activeId:undefined} aria-required={required||undefined} aria-invalid={invalid||props["aria-invalid"]||undefined} disabled={disabled} title={props.title} className={cn("dbs-select-trigger",className)} onClick={()=>open?close():show()} onKeyDown={keydown}>{selected&&iconOf?.(selected)}<span className={cn("dbs-select-value",!selected?.value&&"is-placeholder")}>{selected?.label??"Choose an option"}</span><ChevronDown size={15} aria-hidden="true" className="dbs-select-chevron"/></button>
  <select {...props} ref={native} data-initial-value={initialValue} name={name} value={selected?.value??""} disabled={disabled} required={required} aria-hidden="true" tabIndex={-1} className="dbs-select-native" onInvalid={e=>{e.preventDefault();setInvalid(true);trigger.current?.focus();show();}} onChange={e=>{setInvalid(Boolean(required&&!e.target.value));setUncontrolled(e.target.value);onChange?.(e);}}>{children}{allowCustom&&candidate&&!baseOptions.some(o=>o.value===candidate)&&<option value={candidate}>{candidate}</option>}{customOption&&<option value={customOption.value}>{customOption.value}</option>}</select>
  {invalid&&<span id={`${controlId}-error`} className="dbs-select-error" role="alert">Choose an option to continue.</span>}
  {open&&!disabled&&host&&createPortal(<div ref={panel} className={cn("dbs-select-popover",menuClassName)} style={position} onKeyDown={keydown}><div className="dbs-select-menu-heading"><span>{menuLabel??label}</span><button type="button" aria-label="Close options" onClick={()=>close(true)}><X size={13}/></button></div>{canSearch&&<div className="dbs-select-search"><Search size={15} aria-hidden="true"/><input ref={search} type="search" aria-label={`Search ${label}`} placeholder={searchPlaceholder??"Search options…"} value={query} onChange={e=>{setQuery(e.target.value);setActive(null);}} aria-controls={listId} aria-activedescendant={activeId}/></div>}<div id={listId} role="listbox" aria-label={label} className="dbs-select-options">{matches.length?matches.map((o,index)=><Fragment key={`${o.value}:${index}`}>{o.group&&(index===0||matches[index-1].group!==o.group)&&!isParent(o)&&<div role="presentation" className="dbs-select-group">{o.group}</div>}<OptionRow option={o} icon={iconOf?.(o)} child={Boolean(o.group)&&!isParent(o)} index={options.findIndex(x=>x.value===o.value)} id={listId} highlighted={highlighted?.value===o.value} selected={selected?.value===o.value} onSelect={handleChoose} onHighlight={setActive}/></Fragment>):<div className="dbs-select-empty" role="status">{emptyLabel??"No matching options"}</div>}{hidden>0&&<div className="dbs-select-empty" role="status">{hidden} more. Type to find them.</div>}</div></div>,host)}
 </span>;
}
