"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { drawScene, type StudioImages } from "@/lib/studio-draw";
import { mediaIdsOf, sizeOf, type StudioDesign } from "@/lib/studio-rules";

/** The Hub's own heading font, by its real (hashed) family name. Scripts it lacks, such as Hindi, use the device's font. */
export function studioFont() {
  const family = getComputedStyle(document.documentElement).getPropertyValue("--font-jakarta").trim();
  return `${family ? `${family}, ` : ""}"Noto Sans Devanagari", sans-serif`;
}

/** Loads a design's photos and the font; `ready` is false until everything it shows is in. */
export function useStudioAssets(design: StudioDesign) {
  const cache = useRef(new Map<string, HTMLImageElement>());
  const [settled, setSettled] = useState<Record<string, boolean>>({});
  const [font, setFont] = useState<string | null>(null);
  const ids = mediaIdsOf(design), key = ids.join(",");
  useEffect(() => {
    let live = true;
    const family = studioFont();
    Promise.all([500, 700, 800].map((w) => document.fonts.load(`${w} 40px ${family}`))).catch(() => {}).then(() => { if (live) setFont(family); });
    return () => { live = false; };
  }, []);
  useEffect(() => {
    for (const id of key ? key.split(",") : []) {
      if (cache.current.has(id)) continue;
      const img = new Image();
      cache.current.set(id, img);
      img.onload = () => setSettled((s) => ({ ...s, [id]: true }));
      img.onerror = () => setSettled((s) => ({ ...s, [id]: false }));
      img.src = `/api/media/${id}`;
    }
  }, [key]);
  const images: StudioImages = useCallback((id) => cache.current.get(id) ?? null, []);
  return { images, font, settled, ready: font !== null && ids.every((id) => id in settled), missing: ids.some((id) => settled[id] === false) };
}

/** Small still of the first scene for the content list. */
export function StudioThumb({ design }: { design: StudioDesign }) {
  const canvas = useRef<HTMLCanvasElement>(null), { w, h } = sizeOf(design.size), scale = 480 / Math.max(w, h);
  const { images, font, ready } = useStudioAssets(design);
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx || !ready || !font) return;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    drawScene(ctx, design, 0, null, images, font);
  }, [design, ready, font, images, scale]);
  return <canvas ref={canvas} width={Math.round(w * scale)} height={Math.round(h * scale)} aria-hidden="true" className="max-h-full max-w-full rounded-lg shadow-sm" />;
}
