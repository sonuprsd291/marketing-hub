"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ImagePlus, Loader2 } from "lucide-react";
import { useFormStatus } from "react-dom";
import { SubmitButton } from "./client-widgets";

type Kind = { key: string; label: string; tip?: string; have: number; want: number };
const MB5 = 5 * 1024 * 1024;
/** Why Google would refuse this file, as far as the browser can tell. The server checks again. */
const problem = (f: File) => (!["image/jpeg", "image/png"].includes(f.type) ? "Use a JPG or PNG image." : f.size > MB5 ? "This image is larger than 5 MB. Use a smaller one." : "");

/** Choose or drop one image, see it, change your mind. */
export function PhotoInput({ required, hint, what = "photo" }: { required?: boolean; hint?: string; what?: "photo" | "image" }) {
  const [file, setFile] = useState<{ name: string; url: string; bad: string } | null>(null), [over, setOver] = useState(false), input = useRef<HTMLInputElement>(null);
  useEffect(() => () => { if (file) URL.revokeObjectURL(file.url); }, [file]);
  const take = (f: File | undefined) => { const bad = f ? problem(f) : ""; input.current?.setCustomValidity(bad); setFile(f ? { name: f.name, url: URL.createObjectURL(f), bad } : null); };
  return <div className="relative">
    <label className={`photo-drop${over ? " is-over" : ""}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); if (input.current && e.dataTransfer.files.length) { input.current.files = e.dataTransfer.files; take(e.dataTransfer.files[0]); } }}>
      <input ref={input} name="photo" type="file" required={required} accept="image/jpeg,image/png" className="sr-only" onChange={(e) => take(e.target.files?.[0])} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {file && !file.bad ? <img src={file.url} alt="" className="h-24 w-32 shrink-0 rounded-lg object-cover" /> : <ImagePlus size={26} className="shrink-0 text-blue-600" aria-hidden />}
      <span className="min-w-0"><span className="block break-all font-medium text-slate-900">{file ? file.name : `Choose or drop ${what === "image" ? "an image" : "a photo"}`}</span>{file?.bad ? <span className="block text-red-700" role="alert">{file.bad}</span> : <span className="block text-slate-500">{hint ? `${hint}. ` : ""}JPG or PNG, up to 5 MB.</span>}</span>
    </label>
    {file && !required && <button type="button" className="btn btn-sm mt-2" onClick={() => { if (input.current) input.current.value = ""; take(undefined); }}>Remove image</button>}
  </div>;
}

/** Add, change or remove the image of a saved post. Choosing a file saves it straight away. */
export function PostImage({ action, has, compact, children }: { action: (fd: FormData) => void | Promise<void>; has: boolean; /** Only a button, for a list row. */ compact?: boolean; /** Hidden fields. */ children: ReactNode }) {
  const [bad, setBad] = useState("");
  return <form action={action} className={compact ? "contents" : has ? "flex flex-wrap items-center gap-2 px-4 pt-3" : "px-4 pt-1"}>{children}
    <PostImageFields has={has} compact={compact} bad={bad} setBad={setBad} />
  </form>;
}
function PostImageFields({ has, compact, bad, setBad }: { has: boolean; compact?: boolean; bad: string; setBad: (v: string) => void }) {
  const { pending } = useFormStatus(), [over, setOver] = useState(false), input = useRef<HTMLInputElement>(null);
  const take = (f: File | undefined) => { if (!f || pending) return; const why = problem(f); setBad(why); if (why) { input.current!.value = ""; return; } input.current!.form!.requestSubmit(); };
  const button = has || compact, text = pending ? "Saving…" : has ? "Change image" : "Add an image", icon = pending ? <Loader2 size={button ? 14 : 22} className="shrink-0 animate-spin text-blue-600" aria-hidden /> : <ImagePlus size={button ? 14 : 22} className="shrink-0 text-blue-600" aria-hidden />;
  return <>
    <label className={button ? "btn btn-sm cursor-pointer focus-within:ring-2 focus-within:ring-blue-300" : `photo-drop${over ? " is-over" : ""}`} aria-busy={pending || undefined} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); if (input.current && e.dataTransfer.files.length && !pending) { input.current.files = e.dataTransfer.files; take(e.dataTransfer.files[0]); } }}>
      <input ref={input} name="photo" type="file" accept="image/jpeg,image/png" className="sr-only" onChange={(e) => take(e.target.files?.[0])} />
      {icon}{button ? text : <span><span className="block font-medium text-slate-900">{text}</span><span className="block text-slate-500">JPG or PNG, up to 5 MB. 1200 × 900 looks best.</span></span>}
    </label>
    {has && !compact && <SubmitButton permission="edit_content" name="remove" value="1" className="btn btn-sm" pendingText="…">Remove image</SubmitButton>}
    {bad && <p role="alert" className="mt-1 w-full text-xs text-red-700">{bad}</p>}
  </>;
}

/** Pick what the photo shows (the kinds still missing come first), choose the file, save. */
export function PhotoAdd({ action, kinds, children }: { action: (fd: FormData) => void | Promise<void>; kinds: Kind[]; /** Hidden fields and extra choices. */ children: ReactNode }) {
  const [kind, setKind] = useState(kinds[0].key), now = kinds.find((k) => k.key === kind)!;
  return <form action={action} className="space-y-5">
    <fieldset><legend className="local-step">1. What does the photo show?</legend><div className="photo-kinds">{kinds.map((k) => { const full = k.want > 0 && k.have >= k.want; return <label key={k.key} className="photo-kind"><input type="radio" name="category" value={k.key} checked={k.key === kind} onChange={() => setKind(k.key)} className="sr-only" /><span className="font-medium text-slate-900">{k.label}</span><span className={full ? "text-emerald-700" : k.want ? "text-amber-800" : "text-slate-500"}>{full ? <><Check size={12} strokeWidth={3} className="mr-0.5 inline" aria-hidden />Enough</> : k.want ? `${k.have} of ${k.want}` : k.key === "ADDITIONAL" ? "Anything else" : ""}</span></label>; })}</div></fieldset>
    <div><p className="local-step">2. Choose the photo</p>
      <PhotoInput required hint={now.tip} /></div>
    <div className="flex flex-wrap items-center gap-4"><SubmitButton permission="edit_content" className="btn-primary" pendingText="Saving…">Save as draft</SubmitButton>{children}</div>
    {(kind === "COVER" || kind === "PROFILE") && <p className="text-sm text-amber-800">This replaces the {kind === "COVER" ? "cover photo" : "logo"} on Google.</p>}
  </form>;
}
