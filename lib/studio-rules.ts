/** Content studio: what a graphic or video is made of, and the maths to lay it out. Pure (no server or browser imports). */

export type StudioKind = "graphic" | "video";
export const isStudioKind = (v: unknown): v is StudioKind => v === "graphic" || v === "video";

export const STUDIO_SIZES = [
  { key: "portrait", label: "Portrait 4:5", use: "Instagram and Facebook feed", w: 1080, h: 1350 },
  { key: "square", label: "Square 1:1", use: "Any feed", w: 1080, h: 1080 },
  { key: "story", label: "Full screen 9:16", use: "Reels, Stories, Shorts", w: 1080, h: 1920 },
  { key: "wide", label: "Wide 16:9", use: "YouTube, LinkedIn, website", w: 1920, h: 1080 },
] as const;
export type StudioSize = typeof STUDIO_SIZES[number]["key"];

export const STUDIO_LAYOUTS = [
  { key: "photo", label: "Full photo" },
  { key: "split", label: "Photo and panel" },
  { key: "bold", label: "Bold colour" },
  { key: "light", label: "Light" },
] as const;
export type StudioLayout = typeof STUDIO_LAYOUTS[number]["key"];

export type StudioScene = { headline: string; sub: string; seconds: number; photoId: string | null };
export type StudioBrand = { brand: string; accent: string; logoId: string | null; footer: string };
export type StudioDesign = StudioBrand & { size: StudioSize; layout: StudioLayout; cta: string; scenes: StudioScene[] };

export const MAX_SCENES = 8, MIN_SECONDS = 2, MAX_SECONDS = 8;
export const DEFAULT_BRAND: StudioBrand = { brand: "#16306b", accent: "#ffb020", logoId: null, footer: "" };
export const STUDIO_LIMITS = { headline: 120, sub: 220, cta: 40, footer: 60, title: 120, caption: 2200, brief: 1500 } as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").slice(0, max) : "");
const mediaId = (v: unknown) => (typeof v === "string" && UUID.test(v) ? v : null);
const hex = (v: unknown, fallback: string) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : fallback);

export const clampSeconds = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(MAX_SECONDS, Math.max(MIN_SECONDS, Math.round(n * 2) / 2)) : 3; };
export const emptyScene = (): StudioScene => ({ headline: "", sub: "", seconds: 3, photoId: null });

export function cleanBrand(raw: unknown, footer = ""): StudioBrand {
  const b = obj(raw);
  return { brand: hex(b.brand, DEFAULT_BRAND.brand), accent: hex(b.accent, DEFAULT_BRAND.accent), logoId: mediaId(b.logoId), footer: text(typeof b.footer === "string" ? b.footer : footer, STUDIO_LIMITS.footer) };
}

/** Turns anything (saved data, form data) into a valid design, so drawing code never meets a surprise. A graphic has exactly one scene. */
export function cleanDesign(raw: unknown, kind: StudioKind): StudioDesign {
  const d = obj(raw);
  const list = (Array.isArray(d.scenes) ? d.scenes : []).slice(0, kind === "graphic" ? 1 : MAX_SCENES).map((s) => {
    const x = obj(s);
    return { headline: text(x.headline, STUDIO_LIMITS.headline), sub: text(x.sub, STUDIO_LIMITS.sub), seconds: clampSeconds(x.seconds), photoId: mediaId(x.photoId) };
  });
  return {
    ...cleanBrand(d),
    size: STUDIO_SIZES.find((s) => s.key === d.size)?.key ?? (kind === "video" ? "story" : "portrait"),
    layout: STUDIO_LAYOUTS.find((l) => l.key === d.layout)?.key ?? "bold",
    cta: text(d.cta, STUDIO_LIMITS.cta),
    scenes: list.length ? list : [emptyScene()],
  };
}

export const newDesign = (kind: StudioKind, brand: StudioBrand): StudioDesign => cleanDesign({ ...brand, scenes: kind === "video" ? [emptyScene(), emptyScene(), emptyScene()] : [emptyScene()] }, kind);
/** Space kept free of words, as a share of the height: Reels and Stories put their own buttons and caption there. */
export const safeArea = (size: StudioSize) => (size === "story" ? { top: 0.11, bottom: 0.18 } : { top: 0, bottom: 0 });
export const sizeOf = (key: StudioSize) => STUDIO_SIZES.find((s) => s.key === key)!;
/** Every uploaded file a design uses (photos and logo), so the clean-up job keeps them. */
export const mediaIdsOf = (d: Partial<StudioDesign> | null | undefined): string[] => [...new Set([d?.logoId, ...(d?.scenes ?? []).map((s) => s.photoId)].filter((x): x is string => !!x))];

/** Instagram's feed takes 4:5 to 1.91:1 pictures; a 9:16 graphic is a Story, which the Hub does not publish. */
export const canBePost = (kind: StudioKind, size: StudioSize) => kind === "graphic" && size !== "story";

export const totalSeconds = (scenes: Pick<StudioScene, "seconds">[]) => scenes.reduce((n, s) => n + s.seconds, 0);
/** Which scene plays at time t, and how far into it we are. Past the end stays on the last scene. */
export function sceneAt(scenes: Pick<StudioScene, "seconds">[], t: number): { index: number; at: number } {
  let left = Math.max(0, t);
  for (let i = 0; i < scenes.length; i++) {
    if (left < scenes[i].seconds) return { index: i, at: left };
    left -= scenes[i].seconds;
  }
  const last = scenes.length - 1;
  return { index: last, at: scenes[last]?.seconds ?? 0 };
}

/** Ready-to-read text colour on a background (WCAG relative luminance). */
export function textOn(bg: string): "#ffffff" | "#0f172a" {
  const c = [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  return 1.05 / (l + 0.05) >= (l + 0.05) / 0.0585 ? "#ffffff" : "#0f172a";
}

/** Breaks text into lines that fit. Keeps typed line breaks; a word longer than the line is cut, never lost. */
export function wrapText(value: string, max: number, measure: (s: string) => number): string[] {
  const out: string[] = [];
  for (const para of value.trim().split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if (measure(line ? `${line} ${word}` : word) <= max) { line = line ? `${line} ${word}` : word; continue; }
      if (line) out.push(line);
      line = "";
      for (const ch of word) { if (line && measure(line + ch) > max) { out.push(line); line = ch; } else line += ch; }
    }
    if (line) out.push(line);
  }
  return out;
}

/** The largest font size (from `start` down to `min`) at which the text fits the box. */
export function fitText(value: string, box: { w: number; h: number }, o: { start: number; min: number; lineHeight: number }, measure: (s: string, size: number) => number): { size: number; lines: string[] } {
  for (let size = o.start; ; size -= 2) {
    const lines = wrapText(value, box.w, (s) => measure(s, size));
    if (size <= o.min || lines.length * size * o.lineHeight <= box.h) return { size, lines };
  }
}

/** Middle crop of a photo that fills the box without stretching. `zoom` > 1 moves in slowly for video. */
export function coverCrop(iw: number, ih: number, w: number, h: number, zoom = 1) {
  const scale = Math.max(w / iw, h / ih) * zoom, sw = w / scale, sh = h / scale;
  return { sx: (iw - sw) / 2, sy: (ih - sh) / 2, sw, sh };
}

export const fileSlug = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "content";

/** Recording formats in order of preference. H.264 MP4 is what Instagram, Facebook and WhatsApp accept. */
export const VIDEO_TYPES = ["video/mp4;codecs=avc1.640028", "video/mp4;codecs=avc1.42E028", "video/mp4;codecs=avc1", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
export const pickVideoType = (supported: (type: string) => boolean): { type: string; ext: "mp4" | "webm" } | null => {
  const type = VIDEO_TYPES.find(supported);
  return type ? { type, ext: type.startsWith("video/mp4") ? "mp4" : "webm" } : null;
};
