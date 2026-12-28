import "server-only";
import { and, eq, gte, inArray, isNotNull, like, lt, notInArray, or } from "drizzle-orm";
import { db, gbpItems, gbpProducts, mediaUploads, settings, socialPosts, studioPieces } from "./db";
import { cleanBrand, mediaIdsOf } from "./studio-rules";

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

/** Removes uploads no longer used by a post that still needs them, a Google Business Profile post, photo or product, a content studio piece or a client's saved logo (older than 1 day, so a fresh upload is never lost). */
export async function cleanupMedia() {
  const live = await db.select({ results: socialPosts.results }).from(socialPosts).where(inArray(socialPosts.status, ["draft", "scheduled", "publishing", "failed"]));
  const studio = await db.select({ design: studioPieces.design }).from(studioPieces);
  const brands = await db.select({ value: settings.value }).from(settings).where(like(settings.key, "studio\\_brand:%"));
  const logos = brands.flatMap((b) => { try { return cleanBrand(JSON.parse(b.value ?? "{}")).logoId ?? []; } catch { return []; } });
  // Google fetches a photo itself, sometimes a little later, so it stays two days after it was sent.
  const google = await db.select({ id: gbpItems.mediaId }).from(gbpItems).where(and(isNotNull(gbpItems.mediaId), or(inArray(gbpItems.status, ["draft", "approved", "sending"]), gte(gbpItems.sentAt, new Date(Date.now() - 2 * 86400000)))));
  const products = await db.select({ id: gbpProducts.mediaId }).from(gbpProducts).where(isNotNull(gbpProducts.mediaId));
  const keep = [...new Set([...[...google, ...products].flatMap((g) => g.id ?? []), ...live.flatMap((p) => mediaIdOf(p.results) ?? []), ...studio.flatMap((p) => mediaIdsOf(p.design)), ...logos])];
  const cutoff = new Date(Date.now() - 86400000);
  const where = keep.length ? and(lt(mediaUploads.createdAt, cutoff), notInArray(mediaUploads.id, keep)) : lt(mediaUploads.createdAt, cutoff);
  const gone = await db.delete(mediaUploads).where(where).returning({ id: mediaUploads.id });
  return gone.length;
}
