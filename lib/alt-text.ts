/** Alt text from what an image already tells us. Pure: no server imports, so it can be unit-tested. */

const JUNK = new Set(["img", "image", "images", "photo", "pic", "picture", "dsc", "dscn", "dcim", "screenshot", "whatsapp", "untitled", "copy", "final", "new", "edited", "scaled", "rotated", "thumb", "thumbnail", "banner", "hero", "bg", "background", "default", "placeholder", "large", "medium", "small", "min", "web", "mobile", "desktop", "cropped", "pexels", "unsplash", "pixabay", "freepik", "shutterstock", "stock", "file", "upload", "uploads", "wp", "content", "at", "pm", "am"]);

/** "blue-widget-500ml-300x200.jpg" → "Blue widget 500ml". null when the name is a camera number, hash or stock-photo id. */
export function altFromFilename(src: string): string | null {
  let name = src;
  try { name = decodeURIComponent(new URL(src, "https://x.local").pathname.split("/").pop() ?? ""); } catch { name = src.split(/[?#]/)[0].split("/").pop() ?? ""; }
  name = name
    .replace(/\.(jpe?g|png|webp|gif|avif|svg|bmp|tiff?)$/i, "")
    .replace(/[-_](\d{2,4}x\d{2,4}|\d+x|x\d+)$/i, "")        // WordPress / Shopify size suffix
    .replace(/@\dx$/i, "")
    .replace(/[-_]e\d{10,}$/i, "")                            // WordPress edited-image stamp
    .replace(/[-_](scaled|rotated|min|copy|final)$/i, "")
    .replace(/[-_][0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, "")
    .replace(/_[0-9a-f]{6,}$/i, "");                          // Shopify content hash
  // Phone, screenshot and messaging-app names never describe the picture.
  if (/^(whats-?app|screenshot|screen-shot|img|dsc|pxl|signal|telegram)[\s\-_]/i.test(name)) return null;
  const words = name.split(/[\s\-_.+]+|(?<=[a-z])(?=[A-Z])/).map((w) => w.trim()).filter(Boolean);
  const kept = words.filter((w) => !JUNK.has(w.toLowerCase()) && !/^\d+$/.test(w) && !/^[0-9a-f]{6,}$/i.test(w) && !/^(img|dsc|pxl|vid)\d+/i.test(w) && !/^\d{6,}/.test(w));
  const real = kept.filter((w) => /[a-z]{3,}/i.test(w));
  if (real.length < 2 || kept.join("").length < 8) return null;
  const text = kept.join(" ").toLowerCase().replace(/\s+/g, " ").trim().slice(0, 120);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** An opening img tag, whole even when an attribute holds ">" (alt="Steel > plastic"). */
const IMG = /<img\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi;
/** A tag's attributes by lower-case name, quoted or not; one without a value is "". data-alt is never read as alt. */
function attrs(tag: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of tag.replace(/^<\w+/, "").matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) { const k = m[1].toLowerCase(); if (!out.has(k)) out.set(k, m[2] ?? m[3] ?? m[4] ?? ""); }
  return out;
}
/** Markup nobody sees: comments, scripts, styles and templates can hold img tags too. */
const shown = (html: string) => html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|template)\b[\s\S]*?<\/\1>/gi, " ");

/** Same photo whatever its size, host or CDN query: host-less path without the WordPress or Shopify size suffix. */
export const imageKey = (src: string) => src.replace(/^(https?:)?\/\/[^/]+/i, "").replace(/[?#].*$/, "").replace(/^\/(?:cdn\/shop|s\/files(?:\/\d+)+)(?=\/)/i, "")
  .replace(/-\d{2,4}x\d{2,4}(?=\.\w+$)/, "").replace(/_(?:\d+x\d*|x\d+|\{width\}x(?:\{height\})?|pico|icon|thumb|small|compact|medium|large|grande|master)(?:_crop_\w+)?(?:@\dx)?(?=\.\w+$)/i, "").toLowerCase();

/** The address of the picture itself; lazy-load placeholders (data:) are passed over. "" when the tag names none. */
function imageSrc(a: Map<string, string>): string {
  const first = (v?: string) => v?.trim().split(/\s+/)[0];
  const all = [a.get("data-src"), a.get("data-lazy-src"), a.get("src"), first(a.get("srcset")), first(a.get("data-srcset"))].map((v) => (v ?? "").trim().replace(/&amp;/g, "&")).filter((v) => v && !/^data:/i.test(v));
  return all.find((v) => !v.includes("{")) ?? all[0]?.replace(/\{width\}/g, "600").replace(/x\{height\}/g, "x") ?? "";
}
/** Tracking pixels, hidden copies and images marked as decoration need no alt text. */
const needsNoAlt = (a: Map<string, string>) => /^(presentation|none)$/i.test(a.get("role") ?? "") || a.get("aria-hidden") === "true" || a.has("hidden") || /display\s*:\s*none/i.test(a.get("style") ?? "") || [a.get("width"), a.get("height")].some((v) => /^[01](px)?$/.test(v ?? ""));

export type PagePhoto = { key: string; src: string };
/**
 * The photos on a page (`alts`: each with its alt text, "" without) and which have no alt text. Each photo counts once: a gallery prints it as slide, thumbnail and zoom copy, and
 * one of them with alt text is enough for Google to know what it shows.
 */
export function altAudit(html: string): { total: number; missing: PagePhoto[]; alts: Map<string, string> } {
  const photos = new Map<string, { src: string; alt: string }>();
  for (const [tag] of shown(html).matchAll(IMG)) {
    const a = attrs(tag), src = imageSrc(a);
    if (!src || needsNoAlt(a)) continue;
    const key = imageKey(src), old = photos.get(key);
    photos.set(key, { src: old?.src ?? src, alt: old?.alt || (a.get("alt") ?? "").trim() });
  }
  return { total: photos.size, missing: [...photos].filter(([, p]) => !p.alt).map(([key, p]) => ({ key, src: p.src })), alts: new Map([...photos].map(([key, p]) => [key, p.alt])) };
}

export type ImageInfo = { src: string; title: string; caption: string; heading: string; near: string };

const plain = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#8217;|&rsquo;/g, "’").replace(/\s+/g, " ").trim();

/** Every image without alt text, with the clues around it: title attribute, caption, nearest heading above and nearby text. */
export function imagesWithoutAlt(html: string, pageUrl: string, max = 30): ImageInfo[] {
  html = shown(html);
  const out: ImageInfo[] = [], left = new Set(altAudit(html).missing.map((p) => p.key));
  for (const m of html.matchAll(IMG)) {
    const tag = m[0], a = attrs(tag), raw = imageSrc(a);
    if (!raw || needsNoAlt(a) || !left.delete(imageKey(raw))) continue;
    let src: string;
    try { src = new URL(raw, pageUrl).toString(); } catch { continue; }
    const at = m.index ?? 0, before = html.slice(Math.max(0, at - 4000), at), after = html.slice(at, at + 1500);
    const heading = plain([...before.matchAll(/<h[1-4]\b[^>]*>([\s\S]*?)<\/h[1-4]>/gi)].pop()?.[1] ?? "");
    const caption = plain(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i.exec(after)?.[1] ?? "");
    const near = plain(after.replace(/<img\b[^>]*>/i, "").replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")).slice(0, 160);
    out.push({ src, title: (a.get("title") ?? "").trim(), caption, heading, near });
    if (out.length >= max) break;
  }
  return out;
}

/** Alt text a person already wrote for the image: its caption, then its title attribute. */
export function humanAlt(i: ImageInfo): { alt: string; how: string } | null {
  const ok = (s: string) => s.length >= 5 && s.length <= 125 && /[a-z]{3,}/i.test(s);
  if (ok(i.caption)) return { alt: i.caption, how: "from its caption" };
  // WordPress copies the file name into the title ("blue-widget-500ml"): that is a file name, not a description.
  if (ok(i.title) && !/^(img|image|dsc)[-_ ]?\d+/i.test(i.title) && !/^[\w.]+([-_][\w.]+)+$/.test(i.title)) return { alt: i.title, how: "from its title" };
  return null;
}

/** Best alt text without seeing the picture: caption, then title attribute, then a meaningful file name (a guess). */
export function altWithoutAi(i: ImageInfo): string | null {
  return humanAlt(i)?.alt ?? altFromFilename(i.src);
}

/**
 * Tidies alt text from a model: no "image of", no quotes, one line, at most 125 characters (cut at a word).
 * Returns "" for decorative images and null when it reads like a keyword list, which Google warns may look like spam.
 */
export function cleanAlt(raw: unknown): string | null {
  let s = String(raw ?? "").replace(/[\r\n]+/g, " ").replace(/^["'“”\s]+|["'“”\s]+$/g, "").replace(/\s+/g, " ").trim();
  s = s.replace(/^(an?\s+)?(image|picture|photo|photograph|graphic)\s+(of|showing)\s+/i, "");
  if (!s) return "";
  if (s.length > 125) s = s.slice(0, 125).replace(/\s+\S*$/, "");
  if (stuffedAlt(s)) return null;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const STOP = new Set(["a", "an", "the", "and", "or", "of", "in", "on", "with", "for", "to", "at", "by", "from", "its", "is"]);
/** Keyword lists ("widget, widgets, blue widget, widget supplier") or one word repeated 3+ times. */
export function stuffedAlt(s: string): boolean {
  if (s.split(",").length >= 4) return true;
  const n = new Map<string, number>();
  for (const w of s.toLowerCase().match(/[a-z0-9]+/g) ?? []) if (!STOP.has(w)) n.set(w, (n.get(w) ?? 0) + 1);
  return [...n.values()].some((c) => c >= 3);
}

/** Image types and sizes a vision model accepts as a data: URL (SVG and huge files are skipped). */
export const VISION_MAX_BYTES = 4_000_000;
export const visionReady = (contentType: string, bytes: number) => /^image\/(jpeg|png|webp|gif)\b/i.test(contentType) && bytes > 0 && bytes <= VISION_MAX_BYTES;
