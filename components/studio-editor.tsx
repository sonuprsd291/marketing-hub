"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronUp, Copy, Download, ImagePlus, Loader2, Pause, Play, Plus, Send, Sparkles, Trash2, X } from "lucide-react";
import Link from "@/components/client-link";
import { Card, Field } from "@/components/ui";
import { useAllowed } from "@/components/permissions";
import { cn } from "@/lib/format";
import { drawAt, drawScene } from "@/lib/studio-draw";
import { canBePost, cleanBrand, emptyScene, fileSlug, MAX_SCENES, MAX_SECONDS, MIN_SECONDS, pickVideoType, sizeOf, STUDIO_LAYOUTS, STUDIO_LIMITS, STUDIO_SIZES, totalSeconds, type StudioDesign, type StudioKind, type StudioScene } from "@/lib/studio-rules";
import { saveBrand, savePiece, sendToSocial, uploadStudioImage, writeCopy } from "@/app/(app)/content/studio-actions/actions";
import { useStudioAssets } from "./studio-canvas";

type Draft = { title: string; brief: string; caption: string; design: StudioDesign };
type Note = { tone: "ok" | "error"; text: string; social?: boolean };

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** Phone photos are far bigger than a post needs: shrink to 2160 px before uploading. Logos stay PNG so transparency survives. */
async function shrink(file: File, png: boolean): Promise<File> {
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error("This picture can't be opened. Use a JPEG or PNG."); });
  const k = Math.min(1, (png ? 800 : 2160) / Math.max(bitmap.width, bitmap.height)), c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(bitmap.width * k)); c.height = Math.max(1, Math.round(bitmap.height * k));
  const ctx = c.getContext("2d")!;
  if (!png) { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height); }
  ctx.drawImage(bitmap, 0, 0, c.width, c.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, png ? "image/png" : "image/jpeg", 0.88));
  if (!blob) throw new Error("This picture can't be prepared. Try another one.");
  return new File([blob], file.name.replace(/\.\w+$/, "") + (png ? ".png" : ".jpg"), { type: blob.type });
}

export function StudioEditor({ id, clientId, kind, aiReady, social, initial }: { id: string | null; clientId: string; kind: StudioKind; aiReady: boolean; social: boolean; initial: Draft }) {
  const router = useRouter(), allowed = useAllowed("edit_content"), video = kind === "video";
  const [draft, setDraft] = useState(initial), [saved, setSaved] = useState(initial);
  const [active, setActive] = useState(0), [playing, setPlaying] = useState(false), [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null), [note, setNote] = useState<Note | null>(null);
  const [count, setCount] = useState(Math.max(4, initial.design.scenes.length));
  const canvas = useRef<HTMLCanvasElement>(null), stop = useRef<((why?: string) => void) | null>(null);
  const { design } = draft, size = sizeOf(design.size), dirty = draft !== saved, seconds = totalSeconds(design.scenes);
  const current = Math.min(active, design.scenes.length - 1);
  const { images, font, ready, missing, settled } = useStudioAssets(design);
  const locked = !allowed || busy !== null;

  const patch = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));
  const patchDesign = (p: Partial<StudioDesign>) => setDraft((d) => ({ ...d, design: { ...d.design, ...p } }));
  const patchScene = (i: number, p: Partial<StudioScene>) => setDraft((d) => ({ ...d, design: { ...d.design, scenes: d.design.scenes.map((s, n) => (n === i ? { ...s, ...p } : s)) } }));

  // Preview: a still of the chosen scene, or the whole video in a loop.
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx || !font) return;
    if (!playing) { drawScene(ctx, design, current, null, images, font); return; }
    let frame = 0; const started = performance.now(), total = totalSeconds(design.scenes);
    const loop = (now: number) => { drawAt(ctx, design, (Math.max(0, now - started) / 1000) % total, images, font); frame = requestAnimationFrame(loop); };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [design, current, playing, images, font, settled]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  useEffect(() => () => stop.current?.(), []);

  async function run(name: string, work: () => Promise<Note | null>) {
    setBusy(name); setNote(null);
    try { setNote(await work()); } catch (e) { setNote({ tone: "error", text: e instanceof Error ? e.message : "Something went wrong. Try again." }); }
    setBusy(null);
  }

  /** A new piece gets its own address once saved. That reloads the editor, so the message travels with it. */
  const opened = (newId: string, ok: string) => { if (id) router.refresh(); else router.replace(`/content/${newId}?${new URLSearchParams({ client: clientId, ok })}`); };
  async function save(): Promise<string> {
    const sent = draft, r = await savePiece({ id, clientId, kind, ...sent });
    if (!r.ok) throw new Error(r.error);
    setSaved(sent);
    return r.id;
  }

  const write = () => run("write", async () => {
    if (design.scenes.some((s) => s.headline.trim()) && !window.confirm("Replace the current words with new ones?")) return null;
    const r = await writeCopy({ clientId, kind, brief: draft.brief, scenes: count });
    if (!r.ok) throw new Error(r.error);
    // New words, same pictures.
    setDraft((d) => ({ ...d, title: d.title || r.copy.title, caption: r.copy.caption || d.caption, design: { ...d.design, cta: r.copy.cta || d.design.cta, scenes: r.copy.scenes.map((s, i) => ({ ...s, photoId: d.design.scenes[i]?.photoId ?? null })) } }));
    setActive(0);
    return { tone: "ok", text: "Written. Check every word and fact before you use it." };
  });

  const upload = (file: File | undefined, use: (mediaId: string) => void, logo = false) => file && run("upload", async () => {
    const fd = new FormData(); fd.set("clientId", clientId); fd.set("file", await shrink(file, logo));
    const r = await uploadStudioImage(fd);
    if (!r.ok) throw new Error(r.error);
    use(r.id);
    return null;
  });

  function still(type: "image/png" | "image/jpeg"): Promise<Blob> {
    if (!ready || !font) throw new Error("Pictures are still loading. Try again in a moment.");
    if (missing) throw new Error("A picture could not be loaded. Remove it and add it again.");
    const c = document.createElement("canvas"); c.width = size.w; c.height = size.h;
    drawScene(c.getContext("2d")!, design, current, null, images, font);
    return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("The picture could not be made."))), type, 0.92));
  }
  const downloadStill = () => run("download", async () => { download(await still("image/png"), `${fileSlug(draft.title)}.png`); return null; });

  const send = () => run("send", async () => {
    if (!draft.caption.trim()) throw new Error("Add a caption first: it becomes the post text.");
    const file = await still("image/jpeg"), pieceId = dirty || !id ? await save() : id;
    const fd = new FormData(); fd.set("id", pieceId); fd.set("file", new File([file], `${fileSlug(draft.title)}.jpg`, { type: "image/jpeg" }));
    const r = await sendToSocial(fd);
    const text = "Added to Social as a draft. It goes out only after someone approves it.";
    if (!r.ok) { if (!id) router.replace(`/content/${pieceId}?${new URLSearchParams({ client: clientId, error: r.error })}`); throw new Error(r.error); }
    opened(pieceId, text);
    return { tone: "ok", text, social: true };
  });

  /** Plays the video once onto a hidden canvas and records it. Takes as long as the video lasts. */
  const record = () => run("record", async () => {
    if (!ready || !font) throw new Error("Pictures are still loading. Try again in a moment.");
    if (missing) throw new Error("A picture could not be loaded. Remove it and add it again.");
    const format = typeof MediaRecorder === "undefined" ? null : pickVideoType((t) => MediaRecorder.isTypeSupported(t));
    if (!format) throw new Error("This browser can't make videos. Use Chrome or Edge on a computer.");
    setPlaying(false); setProgress(0);
    const c = document.createElement("canvas"); c.width = size.w; c.height = size.h;
    const ctx = c.getContext("2d")!;
    drawAt(ctx, design, 0, images, font);
    const stream = c.captureStream(30), recorder = new MediaRecorder(stream, { mimeType: format.type, videoBitsPerSecond: 8_000_000 }), parts: Blob[] = [];
    let cancelled: string | null = null, frame = 0;
    // A tab in the background stops drawing, which would leave a frozen video: stop and say so.
    const hidden = () => { if (document.hidden) stop.current?.("Recording stopped because you left this tab. Keep it open until the download starts."); };
    try {
      const blob = await new Promise<Blob>((resolve, reject) => {
        recorder.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
        recorder.onerror = () => reject(new Error("The browser could not record this video. Try Chrome or Edge."));
        recorder.onstop = () => (cancelled !== null ? reject(new Error(cancelled)) : resolve(new Blob(parts, { type: format.type.split(";")[0] })));
        stop.current = (why = "Recording cancelled.") => { cancelled = why; cancelAnimationFrame(frame); if (recorder.state !== "inactive") recorder.stop(); };
        document.addEventListener("visibilitychange", hidden);
        recorder.start(1000);
        const started = performance.now(); let shown = 0;
        const loop = (now: number) => {
          const t = Math.max(0, now - started) / 1000;
          drawAt(ctx, design, Math.min(t, seconds), images, font);
          if (t - shown > 0.25) { shown = t; setProgress(Math.min(1, t / seconds)); }
          if (t >= seconds) recorder.stop(); else frame = requestAnimationFrame(loop);
        };
        frame = requestAnimationFrame(loop);
      });
      download(blob, `${fileSlug(draft.title)}.${format.ext}`);
      return format.ext === "mp4" ? { tone: "ok", text: "Video downloaded (MP4, no sound). Add music when you post it." }
        : { tone: "ok", text: "Video downloaded as WebM, the only format this browser makes. Instagram and Facebook need MP4: use Chrome or Edge on Windows or Mac." };
    } finally {
      cancelAnimationFrame(frame); stop.current = null; setProgress(null);
      document.removeEventListener("visibilitychange", hidden);
      stream.getTracks().forEach((t) => t.stop());
    }
  });

  const move = (i: number, by: number) => {
    const scenes = [...design.scenes]; [scenes[i], scenes[i + by]] = [scenes[i + by], scenes[i]];
    patchDesign({ scenes }); setActive(i + by);
  };

  return <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
    <div className="order-2 space-y-6 xl:order-1">
      <fieldset disabled={locked} className="min-w-0 space-y-6">
        <Card title="1. What is it about?">
          <div className="space-y-3">
            <Field label="Brief" hint="The offer, product, tip or news, and who it is for.">
              <textarea rows={3} maxLength={STUDIO_LIMITS.brief} value={draft.brief} onChange={(e) => patch({ brief: e.target.value })} className="input" placeholder="e.g. Free samples for new bakery customers this month" />
            </Field>
            <div className="flex flex-wrap items-center gap-3">
              {video && <label className="flex items-center gap-2 text-sm text-slate-600">Scenes <input type="number" min={2} max={MAX_SCENES} value={count} onChange={(e) => setCount(Number(e.target.value))} className="input w-20 py-1.5" /><small className="field-note mt-0!">2 to {MAX_SCENES}</small></label>}
              <button type="button" onClick={write} disabled={!aiReady || draft.brief.trim().length < 5} className="btn-primary">{busy === "write" ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}{busy === "write" ? "Writing…" : "Write with AI"}</button>
              <span className="text-xs text-slate-500">{aiReady ? "Or type the words yourself below." : "Connect AI in Settings to use this. You can still type the words yourself below."}</span>
            </div>
          </div>
        </Card>

        <Card title={video ? `2. Scenes (${seconds} seconds in total)` : "2. Words and picture"} actions={video && <button type="button" className="btn btn-sm" disabled={design.scenes.length >= MAX_SCENES} onClick={() => { patchDesign({ scenes: [...design.scenes, emptyScene()] }); setActive(design.scenes.length); setPlaying(false); }}><Plus size={14} />Add scene</button>}>
          <div className="space-y-4">
            {design.scenes.map((s, i) => <div key={i} onFocus={() => { if (current !== i) setActive(i); if (playing) setPlaying(false); }} className={cn("space-y-3", video && "rounded-xl border p-4", video && (i === current ? "border-indigo-400 ring-2 ring-indigo-50" : "border-slate-200"))}>
              {video && <div className="flex items-center gap-1">
                <button type="button" className="mr-auto text-sm font-semibold text-slate-800" onClick={() => setActive(i)}>Scene {i + 1}</button>
                <button type="button" className="icon-button" aria-label={`Move scene ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}><ChevronUp size={16} /></button>
                <button type="button" className="icon-button" aria-label={`Move scene ${i + 1} down`} disabled={i === design.scenes.length - 1} onClick={() => move(i, 1)}><ChevronDown size={16} /></button>
                <button type="button" className="icon-button" aria-label={`Remove scene ${i + 1}`} disabled={design.scenes.length === 1} onClick={() => { patchDesign({ scenes: design.scenes.filter((_, n) => n !== i) }); setActive(Math.max(0, i - 1)); }}><Trash2 size={15} /></button>
              </div>}
              <Field label="Headline" hint="The big words on the picture. Up to 120 characters; fewer look better."><textarea rows={2} maxLength={STUDIO_LIMITS.headline} value={s.headline} onChange={(e) => patchScene(i, { headline: e.target.value })} className="input" /></Field>
              <Field label="Smaller text (optional)" hint="One short line under the headline. Up to 220 characters."><textarea rows={2} maxLength={STUDIO_LIMITS.sub} value={s.sub} onChange={(e) => patchScene(i, { sub: e.target.value })} className="input" /></Field>
              <div className="flex flex-wrap items-center gap-3">
                <PictureButton label={s.photoId ? "Change photo" : "Add photo"} onPick={(f) => upload(f, (photoId) => patchScene(i, { photoId }))} />
                {s.photoId && <button type="button" className="btn btn-sm" onClick={() => patchScene(i, { photoId: null })}><X size={14} />Remove photo</button>}
                {video && <label className="ml-auto flex items-center gap-2 text-xs text-slate-600">Seconds <input type="range" min={MIN_SECONDS} max={MAX_SECONDS} step={0.5} value={s.seconds} onChange={(e) => patchScene(i, { seconds: Number(e.target.value) })} /><span className="w-7 tabular-nums">{s.seconds}</span></label>}
              </div>
            </div>)}
            <Field label={video ? "Button text on the last scene (optional)" : "Button text (optional)"} hint="What people should do, in two to four words. Up to 40 characters."><input value={design.cta} maxLength={STUDIO_LIMITS.cta} onFocus={() => setActive(design.scenes.length - 1)} onChange={(e) => patchDesign({ cta: e.target.value })} className="input" placeholder="e.g. Get a quote" /></Field>
          </div>
        </Card>

        <Card title="3. Look">
          <div className="space-y-4">
            <div><span className="label">Size</span><div className="grid gap-2 sm:grid-cols-2">{STUDIO_SIZES.map((s) => <Choice key={s.key} on={design.size === s.key} onClick={() => patchDesign({ size: s.key })} title={s.label} text={s.use} />)}</div></div>
            <div><span className="label">Layout</span><div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{STUDIO_LAYOUTS.map((l) => <Choice key={l.key} on={design.layout === l.key} onClick={() => patchDesign({ layout: l.key })} title={l.label} />)}</div>
              {(design.layout === "photo" || design.layout === "split") && design.scenes.some((s) => !s.photoId) && <p className="mt-2 text-xs text-amber-700">This layout looks best with a photo{video ? " in every scene" : ""}.</p>}</div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Main colour"><input type="color" value={design.brand} onChange={(e) => patchDesign({ brand: e.target.value })} className="input h-11 p-1.5" /></Field>
              <Field label="Accent colour"><input type="color" value={design.accent} onChange={(e) => patchDesign({ accent: e.target.value })} className="input h-11 p-1.5" /></Field>
            </div>
            <Field label="Brand name" hint="Shown when there is no logo."><input value={design.footer} maxLength={STUDIO_LIMITS.footer} onChange={(e) => patchDesign({ footer: e.target.value })} className="input" /></Field>
            <div className="flex flex-wrap items-center gap-3">
              <PictureButton label={design.logoId ? "Change logo" : "Add logo"} onPick={(f) => upload(f, (logoId) => patchDesign({ logoId }), true)} />
              {design.logoId && <button type="button" className="btn btn-sm" onClick={() => patchDesign({ logoId: null })}><X size={14} />Remove logo</button>}
              <button type="button" className="btn btn-sm" onClick={() => run("brand", async () => { const r = await saveBrand(clientId, cleanBrand(design)); if (!r.ok) throw new Error(r.error); return { tone: "ok", text: "Saved. New content for this client starts with these colours, name and logo." }; })}>Use for all new content</button>
            </div>
          </div>
        </Card>

        <Card title="4. Caption" actions={<button type="button" className="btn btn-sm" disabled={!draft.caption} onClick={() => run("copy", async () => { await navigator.clipboard.writeText(draft.caption); return { tone: "ok", text: "Caption copied." }; })}><Copy size={14} />Copy</button>}>
          <Field label="Post text" hint={`${draft.caption.length} of ${STUDIO_LIMITS.caption} characters`}><textarea rows={7} maxLength={STUDIO_LIMITS.caption} value={draft.caption} onChange={(e) => patch({ caption: e.target.value })} className="input" /></Field>
        </Card>
      </fieldset>
    </div>

    <aside className="order-1 xl:sticky xl:top-24 xl:order-2">
      <Card title="Preview">
        <div className="space-y-4">
          <div className="flex justify-center rounded-xl bg-slate-100 p-3">
            <canvas ref={canvas} width={size.w} height={size.h} role="img" aria-label={`Preview: ${design.scenes[current].headline || "no words yet"}`} className="max-h-[52vh] max-w-full rounded-lg shadow-sm" />
          </div>
          {missing && <p className="text-xs text-red-700">A picture could not be loaded. Remove it and add it again.</p>}
          {video && <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
            <button type="button" className="btn btn-sm" disabled={busy === "record"} onClick={() => setPlaying((p) => !p)}>{playing ? <Pause size={14} /> : <Play size={14} />}{playing ? "Stop" : "Play"}</button>
            <span>{playing ? "Playing" : `Scene ${current + 1} of ${design.scenes.length}`} · {seconds} sec</span>
          </div>}
          <Field label="Name" hint="For your team only. Up to 120 characters."><input value={draft.title} disabled={locked} maxLength={STUDIO_LIMITS.title} onChange={(e) => patch({ title: e.target.value })} className="input" placeholder={video ? "Untitled video" : "Untitled graphic"} /></Field>
          <div className="grid gap-2">
            <button type="button" className="btn-primary" disabled={locked || (!dirty && !!id)} onClick={() => run("save", async () => { opened(await save(), "Saved."); return { tone: "ok", text: "Saved." }; })}>{busy === "save" && <Loader2 size={16} className="animate-spin" />}{dirty || !id ? "Save" : "Saved"}</button>
            {video ? progress !== null
              ? <div className="rounded-xl border border-slate-200 p-3 text-xs text-slate-600"><div className="mb-2 flex items-center justify-between"><span>Making the video… keep this tab open</span><button type="button" className="font-medium text-indigo-700" onClick={() => stop.current?.()}>Cancel</button></div><progress className="w-full" max={1} value={progress} aria-label="Video progress" /></div>
              : <button type="button" className="btn" disabled={busy !== null} onClick={record}><Download size={16} />Download video</button>
              : <button type="button" className="btn" disabled={busy !== null} onClick={downloadStill}><Download size={16} />Download PNG</button>}
            {social && canBePost(kind, design.size) && <button type="button" className="btn" disabled={locked} onClick={send}>{busy === "send" ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}Add to Social as draft</button>}
          </div>
          <div role="status" aria-live="polite">{note && <p className={cn("rounded-lg px-3 py-2 text-xs", note.tone === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700")}>{note.text}{note.social && <> <Link href="/social/calendar#approval" className="font-semibold underline">Open calendar</Link></>}</p>}</div>
        </div>
      </Card>
    </aside>
  </div>;
}

function Choice({ on, onClick, title, text }: { on: boolean; onClick: () => void; title: string; text?: string }) {
  return <button type="button" aria-pressed={on} onClick={onClick} className={cn("rounded-xl border px-3 py-2.5 text-left text-sm font-medium transition", on ? "border-indigo-500 bg-indigo-50 text-indigo-800" : "border-slate-200 bg-white text-slate-700 hover:border-slate-300")}>{title}{text && <span className="block text-xs font-normal text-slate-500">{text}</span>}</button>;
}

function PictureButton({ label, onPick }: { label: string; onPick: (f: File | undefined) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return <>
    <button type="button" className="btn btn-sm" onClick={() => input.current?.click()}><ImagePlus size={14} />{label}</button>
    <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" aria-label={label} className="hidden" onChange={(e) => { onPick(e.target.files?.[0]); e.target.value = ""; }} />
  </>;
}
