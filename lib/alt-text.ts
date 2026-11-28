/** Alt text from what an image already tells us. Pure: no server imports, so it can be unit-tested. */

const JUNK = new Set(["img", "image", "images", "photo", "pic", "picture", "dsc", "dscn", "dcim", "screenshot", "whatsapp", "untitled", "copy", "final", "new", "edited", "scaled", "rotated", "thumb", "thumbnail", "banner", "hero", "bg", "background", "default", "placeholder", "large", "medium", "small", "min", "web", "mobile", "desktop", "cropped", "pexels", "unsplash", "pixabay", "freepik", "shutterstock", "stock", "file", "upload", "uploads", "wp", "content", "at", "pm", "am"]);

/** "gable-top-carton-500ml-300x200.jpg" → "Gable top carton 500ml". null when the name is a camera number, hash or stock-photo id. */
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

export type ImageInfo = { src: string; title: string; caption: string; heading: string; near: string };

const attr = (tag: string, name: string) => { const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(tag); return m ? (m[2] ?? m[3] ?? "") : ""; };
const plain = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#8217;|&rsquo;/g, "’").replace(/\s+/g, " ").trim();

/** Every image without alt text, with the clues around it: title attribute, caption, nearest heading above and nearby text. */
export function imagesWithoutAlt(html: string, pageUrl: string, max = 30): ImageInfo[] {
  const out: ImageInfo[] = [], seen = new Set<string>();
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0];
    if (/\balt\s*=\s*["'][^"']*\S[^"']*["']/i.test(tag)) continue;
    const raw = attr(tag, "data-src") || attr(tag, "src");
    if (!raw || raw.startsWith("data:")) continue;
    let src: string;
    try { src = new URL(raw, pageUrl).toString(); } catch { continue; }
    if (seen.has(src)) continue;
    seen.add(src);
    const at = m.index ?? 0, before = html.slice(Math.max(0, at - 4000), at), after = html.slice(at, at + 1500);
    const heading = plain([...before.matchAll(/<h[1-4]\b[^>]*>([\s\S]*?)<\/h[1-4]>/gi)].pop()?.[1] ?? "");
    const caption = plain(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i.exec(after)?.[1] ?? "");
    const near = plain(after.replace(/<img\b[^>]*>/i, "").replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")).slice(0, 160);
    out.push({ src, title: attr(tag, "title").trim(), caption, heading, near });
    if (out.length >= max) break;
  }
  return out;
}

/** Best alt text without AI: caption, then title attribute, then a meaningful file name. */
export function altWithoutAi(i: ImageInfo): string | null {
  const ok = (s: string) => s.length >= 5 && s.length <= 125 && /[a-z]{3,}/i.test(s);
  if (ok(i.caption)) return i.caption;
  if (ok(i.title) && !/^(img|image|dsc)[-_ ]?\d+/i.test(i.title)) return i.title;
  return altFromFilename(i.src);
}

/** Last resort when no AI is available: what the image sits under on the page. */
export function altFromContext(i: ImageInfo, pageTitle: string): string | null {
  const base = (i.heading || pageTitle).replace(/\s*[|–-]\s*[^|–-]+$/, "").trim();
  return base.length >= 5 ? base.slice(0, 120) : null;
}
