/** Finding a website's own icon (favicon) in its HTML, and telling real image files from error pages. No server imports. */

const attr = (tag: string, name: string) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return (m?.[1] ?? m?.[2] ?? m?.[3] ?? "").replace(/&amp;|&#0?38;/gi, "&").trim();
};

/** A website as typed by the team ("example.com", "https://example.com/in") as a full address, or null when it isn't one. */
export function siteUrl(website: string | null | undefined): string | null {
  const raw = website?.trim();
  if (!raw) return null;
  try { const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`); return u.hostname.includes(".") ? u.toString() : null; } catch { return null; }
}

/** Icon addresses to try, best first: the smallest one that is still sharp at avatar size, then smaller ones, then /favicon.ico. */
export function iconCandidates(html: string, pageUrl: string): string[] {
  const found: { url: string; size: number }[] = [];
  for (const [tag] of html.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<link\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi)) {
    const rel = attr(tag, "rel").toLowerCase().split(/\s+/), apple = rel.some((r) => r.startsWith("apple-touch-icon"));
    const href = attr(tag, "href");
    if (!href || !(apple || rel.includes("icon"))) continue;
    try {
      const url = new URL(href, pageUrl);
      if (url.protocol !== "http:" && url.protocol !== "https:") continue;
      const sizes = attr(tag, "sizes").toLowerCase();
      const size = sizes === "any" || /\.svg$/i.test(url.pathname) ? 96 : Math.max(0, ...[...sizes.matchAll(/(\d+)x\d+/g)].map((m) => Number(m[1]))) || (apple ? 180 : 32);
      found.push({ url: url.toString(), size });
    } catch { /* not an address */ }
  }
  const sharp = (s: number) => s >= 80; // avatars are up to 42px, drawn at 2x
  found.sort((a, b) => sharp(a.size) !== sharp(b.size) ? (sharp(a.size) ? -1 : 1) : sharp(a.size) ? a.size - b.size : b.size - a.size);
  return [...new Set([...found.map((f) => f.url), new URL("/favicon.ico", pageUrl).toString()])];
}

/** The image type read from the file itself (servers often mislabel icons, or answer with an HTML error page). Null = not an image. */
export function imageTypeOf(bytes: Uint8Array): string | null {
  const at = (i: number, ...want: number[]) => want.every((b, k) => bytes[i + k] === b);
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (at(0, 0, 0, 1, 0)) return "image/x-icon";
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return "image/gif";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  if (at(4, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66)) return "image/avif";
  const head = new TextDecoder().decode(bytes.subarray(0, 2000)).replace(/^\uFEFF/, "").trimStart();
  return /^(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*|<!DOCTYPE svg[^>]*>\s*)*<svg[\s>]/i.test(head) ? "image/svg+xml" : null;
}
