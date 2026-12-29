"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ImagePlus } from "lucide-react";
import { SubmitButton } from "./client-widgets";

type Kind = { key: string; label: string; tip?: string; have: number; want: number };
const MB5 = 5 * 1024 * 1024;

/** Pick what the photo shows (the kinds still missing come first), choose the file, save. */
export function PhotoAdd({ action, kinds, children }: { action: (fd: FormData) => void | Promise<void>; kinds: Kind[]; /** Hidden fields and extra choices. */ children: ReactNode }) {
  const [kind, setKind] = useState(kinds[0].key), [file, setFile] = useState<{ name: string; url: string; size: number } | null>(null), [over, setOver] = useState(false), input = useRef<HTMLInputElement>(null);
  useEffect(() => () => { if (file) URL.revokeObjectURL(file.url); }, [file]);
  const take = (f: File | undefined) => setFile(f ? { name: f.name, url: URL.createObjectURL(f), size: f.size } : null), now = kinds.find((k) => k.key === kind)!;
  return <form action={action} className="space-y-5">
    <fieldset><legend className="local-step">1. What does the photo show?</legend><div className="photo-kinds">{kinds.map((k) => { const full = k.want > 0 && k.have >= k.want; return <label key={k.key} className="photo-kind"><input type="radio" name="category" value={k.key} checked={k.key === kind} onChange={() => setKind(k.key)} className="sr-only" /><span className="font-medium text-slate-900">{k.label}</span><span className={full ? "text-emerald-700" : k.want ? "text-amber-800" : "text-slate-500"}>{full ? <><Check size={12} strokeWidth={3} className="mr-0.5 inline" aria-hidden />Enough</> : k.want ? `${k.have} of ${k.want}` : k.key === "ADDITIONAL" ? "Anything else" : ""}</span></label>; })}</div></fieldset>
    <div><p className="local-step">2. Choose the photo</p>
      <label className={`photo-drop${over ? " is-over" : ""}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); if (input.current && e.dataTransfer.files.length) { input.current.files = e.dataTransfer.files; take(e.dataTransfer.files[0]); } }}>
        <input ref={input} name="photo" type="file" required accept="image/jpeg,image/png" className="sr-only" onChange={(e) => take(e.target.files?.[0])} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {file ? <img src={file.url} alt="" className="h-24 w-32 shrink-0 rounded-lg object-cover" /> : <ImagePlus size={26} className="shrink-0 text-blue-600" aria-hidden />}
        <span className="min-w-0"><span className="block break-all font-medium text-slate-900">{file ? file.name : "Choose or drop a photo"}</span><span className="block text-slate-500">{now.tip ? `${now.tip}. ` : ""}JPG or PNG, up to 5 MB.</span>{file && file.size > MB5 && <span className="block text-red-700" role="alert">This photo is larger than 5 MB. Use a smaller one.</span>}</span>
      </label></div>
    <div className="flex flex-wrap items-center gap-4"><SubmitButton permission="edit_content" className="btn-primary" pendingText="Saving…">Save as draft</SubmitButton>{children}</div>
    {(kind === "COVER" || kind === "PROFILE") && <p className="text-sm text-amber-800">This replaces the {kind === "COVER" ? "cover photo" : "logo"} on Google.</p>}
  </form>;
}
