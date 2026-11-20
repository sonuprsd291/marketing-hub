import "server-only";
import { and, eq, inArray, lt, notInArray } from "drizzle-orm";
import { db, mediaUploads, socialPosts } from "./db";

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const IMAGE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png" };

/** Detects the real type from the file's first bytes, so a renamed file cannot slip through. */
export function sniffImage(b: Buffer): "image/jpeg" | "image/png" | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  return null;
}

export const mediaUrl = (id: string) => `${(process.env.APP_URL || "").replace(/\/$/, "")}/api/media/${id}`;
export const mediaIdOf = (results: unknown): string | null => {
  const id = (results as { mediaId?: unknown } | null)?.mediaId;
  return typeof id === "string" ? id : null;
};

export async function deleteMedia(id: string | null | undefined) {
  if (id) await db.delete(mediaUploads).where(eq(mediaUploads.id, id));
}

/** Removes uploads no longer attached to a post that still needs them (older than 1 day, so a fresh upload is never lost). */
export async function cleanupMedia() {
  const live = await db.select({ results: socialPosts.results }).from(socialPosts).where(inArray(socialPosts.status, ["draft", "scheduled", "failed"]));
  const keep = live.map((p) => mediaIdOf(p.results)).filter((x): x is string => !!x);
  const cutoff = new Date(Date.now() - 86400000);
  const where = keep.length ? and(lt(mediaUploads.createdAt, cutoff), notInArray(mediaUploads.id, keep)) : lt(mediaUploads.createdAt, cutoff);
  const gone = await db.delete(mediaUploads).where(where).returning({ id: mediaUploads.id });
  return gone.length;
}
