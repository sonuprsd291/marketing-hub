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
