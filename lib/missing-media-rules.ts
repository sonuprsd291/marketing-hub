/** Pure rules for restoring missing images. No server imports, so tests can load it. */

/** Server actions accept up to 10 MB; keep room for the rest of the form. */
export const MAX_REPLACEMENT_BYTES = 9 * 1024 * 1024;
const TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

/** The plugin can list and restore missing images from version 1.5. */
export function canRestoreMedia(version: string | null | undefined): boolean {
  const [maj = 0, min = 0] = String(version ?? "").split(".").map((n) => Number.parseInt(n, 10) || 0);
  return maj > 1 || (maj === 1 && min >= 5);
}

/** Why an uploaded replacement can't be used, or null when it can. The site checks the image again. */
export function replacementProblem(f: { size: number; type: string; name: string }): string | null {
  if (!f.size) return "Choose an image to upload.";
  if (f.size > MAX_REPLACEMENT_BYTES) return "The image is larger than 9 MB. Make it smaller and try again.";
  if (!TYPES.includes(f.type)) return "Upload a JPEG, PNG, WebP or GIF image.";
  return null;
}

/** Biggest size the image was used at, so the replacement is made at least that large. */
export const neededSize = (m: { width: number; height: number }) => (m.width && m.height ? `${m.width} × ${m.height} px or larger` : "Any size");

/** The page's address without the domain, for showing which page it is ("/" for the home page). */
export function pagePath(url: string): string {
  try { const u = new URL(url); return decodeURIComponent(u.pathname + u.search) || "/"; } catch { return url; }
}

/** The file name in an image address: what the page asks for. */
export function fileOf(url: string): string {
  try { const f = new URL(url).pathname.split("/").pop() ?? ""; try { return decodeURIComponent(f); } catch { return f; } } catch { return ""; }
}
export type ImageUse = { /** Pages where the exact address used on the page fails to load. */ live: { url: string; title: string; image: string }[]; /** Pages opened where it doesn't fail. */ fine: number; /** Pages that couldn't be opened or weren't reached in time. */ unread: number };
/** `broken`: per page, the image addresses on it that fail to load (null = page not read). */
export function imageUse(m: { missing: string[]; pages?: { url: string; title: string }[] }, broken: Map<string, string[] | null>): ImageUse {
  const names = new Set(m.missing), out: ImageUse = { live: [], fine: 0, unread: 0 };
  for (const p of m.pages ?? []) {
    const bad = broken.get(p.url);
    if (!bad) { out.unread++; continue; }
    const image = bad.find((u) => names.has(fileOf(u)));
    if (image) out.live.push({ url: p.url, title: p.title, image }); else out.fine++;
  }
  return out;
}
/** Where a missing file shows, in words. "On a live page" only when the page was opened and the image failed. */
export function shownText(u: ImageUse, known: boolean): string {
  if (u.live.length) return `Broken on ${u.live.length} live page${u.live.length === 1 ? "" : "s"}`;
  if (!known) return "Pages not known";
  if (u.unread && !u.fine) return `${u.unread} page${u.unread === 1 ? "" : "s"} may use it, not checked`;
  if (u.fine) return `Not broken on the ${u.fine} page${u.fine === 1 ? "" : "s"} checked: they use another size or address`;
  return "Not on any published page";
}
/** Confirmed on live pages first, then possible, then the rest. */
export const byLive = <T extends { use: ImageUse }>(items: T[]): T[] => items.map((m, i) => ({ m, i })).sort((a, b) => b.m.use.live.length - a.m.use.live.length || b.m.use.unread - a.m.use.unread || a.i - b.i).map((x) => x.m);

/** Images shown on the most pages first, then unused ones; null "uses" (older plugin) keeps its place after them. */
export function byUse<T extends { uses?: number }>(items: T[]): T[] {
  const rank = (m: T) => (m.uses === undefined ? -1 : m.uses);
  return items.map((m, i) => ({ m, i })).sort((a, b) => rank(b.m) - rank(a.m) || a.i - b.i).map((x) => x.m);
}
