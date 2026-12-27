import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, lt, or, isNull, sql } from "drizzle-orm";
import { db, postMedia, type PostMediaRef, type SocialPost } from "./db";
import { deleteFile, fileBytes, fileInfo, fileLink, readFile, storageReady, uploadLink } from "./storage";
import { KEEP_UNUSED_DAYS, UPLOAD_SECONDS, sniffPostFile, uploadProblem, type FileFact } from "./post-rules";
import { Refused, Temporary } from "./social-publish-rules";
import type { MetaPost } from "./meta-publish";

/** A problem with the files, in words for the person or app that sent them. */
export class FileProblem extends Error {}
type Row = typeof postMedia.$inferSelect;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Opens one upload: a record for this client and a link that takes exactly this file for 30 minutes. */
export async function createUpload(clientId: string, a: { filename: string; content_type: string; size: number; sha256: string }) {
  const bad = uploadProblem(a);
  if (bad) throw new FileProblem(bad);
  if (!storageReady()) throw new FileProblem("File storage is not set up in the Hub yet.");
  const id = randomUUID(), contentType = a.content_type as Row["contentType"];
  const storageKey = `posts/${clientId}/${id}.${contentType === "video/mp4" ? "mp4" : "jpg"}`;
  await db.insert(postMedia).values({ id, clientId, filename: a.filename.slice(0, 200), contentType, size: a.size, sha256: a.sha256.toLowerCase(), storageKey });
  return { media_id: id, upload_url: uploadLink(storageKey, contentType, a.size, UPLOAD_SECONDS), headers: {} as Record<string, string> };
}

async function check(f: Row) {
  const info = await fileInfo(f.storageKey).catch((e) => { throw new FileProblem(e.message); });
  if (!info) throw new FileProblem(`The file “${f.filename}” has not arrived. Upload it first, or ask for a new upload link.`);
  if (f.checkedAt && f.etag === info.etag) return;
  if (info.size !== f.size) throw new FileProblem(`The file “${f.filename}” has a different size than announced. Upload it again.`);
  if (info.contentType !== f.contentType) throw new FileProblem(`The file “${f.filename}” arrived as a different type than announced.`);
  const read = await readFile(f.storageKey).catch((e) => { throw new FileProblem(e.message); });
  if (sniffPostFile(read.head) !== f.contentType) throw new FileProblem(`The file “${f.filename}” is not a real ${f.contentType === "video/mp4" ? "MP4 video" : "JPEG picture"}.`);
  if (read.sha256 !== f.sha256) throw new FileProblem(`The file “${f.filename}” was damaged on the way (its sha256 is different). Upload it again.`);
  await db.update(postMedia).set({ checkedAt: new Date(), etag: read.etag }).where(eq(postMedia.id, f.id));
}

/** The client's own files behind these ids, each one arrived and checked. Refuses anything else. */
export async function checkedFiles(clientId: string, refs: PostMediaRef[]): Promise<FileFact[]> {
  if (!refs.length) return [];
  const ids = [...new Set(refs.map((r) => r.id))], valid = ids.filter((id) => UUID.test(id));
  // Another client's file gets the same answer as one that does not exist.
  const rows = new Map((valid.length ? await db.select().from(postMedia).where(and(eq(postMedia.clientId, clientId), inArray(postMedia.id, valid))) : []).map((r) => [r.id, r]));
  const missing = ids.find((id) => !rows.has(id.toLowerCase()));
  if (missing) throw new FileProblem(`File ${missing.slice(0, 40)} does not belong to this client.`);
  const list = [...rows.values()];
  for (let i = 0; i < list.length; i += 3) await Promise.all(list.slice(i, i + 3).map(check));
  return refs.map((r) => { const f = rows.get(r.id.toLowerCase())!; return { role: r.role, type: f.contentType, size: f.size }; });
}

/** Files behind posts, by file id. */
async function rowsFor(posts: Pick<SocialPost, "media">[]) {
  const ids = [...new Set(posts.flatMap((p) => p.media.map((m) => m.id)))];
  return new Map((ids.length ? await db.select().from(postMedia).where(inArray(postMedia.id, ids)) : []).map((r) => [r.id, r]));
}
/** Facts for the pre-publish checks. A file that is gone counts as type "missing". */
export async function fileFacts(post: Pick<SocialPost, "media">): Promise<FileFact[]> {
  if (!post.media.length) return [];
  const rows = await rowsFor([post]);
  return post.media.map((m) => { const f = rows.get(m.id); return { role: m.role, type: f?.contentType ?? "missing", size: f?.size ?? 0 }; });
}

export type ShownFile = { id: string; role: "media" | "cover"; video: boolean; url: string };
/** Links for showing the files on Hub pages; they stop working after 12 hours. */
export async function shownFiles(posts: Pick<SocialPost, "id" | "media">[]): Promise<Map<string, ShownFile[]>> {
  const rows = await rowsFor(posts), ready = storageReady();
  return new Map(posts.map((p) => [p.id, p.media.flatMap((m) => { const f = rows.get(m.id); return f && ready ? [{ id: m.id, role: m.role, video: f.contentType === "video/mp4", url: fileLink(f.storageKey, 12 * 3600) }] : []; })]));
}

/** What the publisher needs, with links Meta can open. Checks that every file is still the one that was approved. */
export async function metaPostFor(post: SocialPost): Promise<MetaPost> {
  const base = { kind: post.kind, text: post.content, link: post.link };
  if (!post.media.length) return { ...base, files: post.imageUrl ? [{ url: post.imageUrl, video: false }] : [], cover: null };
  const rows = await rowsFor([post]), list = post.media.map((m) => ({ role: m.role, f: rows.get(m.id) }));
  for (const { f } of list) {
    const info = f ? await fileInfo(f.storageKey).catch(() => { throw new Temporary("The file storage did not answer."); }) : null;
    if (!f || !info || info.etag !== f.etag) throw new Refused("A file of this post is missing or was changed. Send the post again from Content Hub.");
  }
  const link = (f: Row) => fileLink(f.storageKey, 6 * 3600), cover = list.find((x) => x.role === "cover")?.f;
  return { ...base, files: list.filter((x) => x.role === "media").map(({ f }) => ({ url: link(f!), video: f!.contentType === "video/mp4" })), cover: cover ? { url: link(cover), bytes: () => fileBytes(cover.storageKey) } : null };
}

/** Deletes files no post has used for 7 days: never used, or replaced by newer ones. Returns how many. */
export async function cleanupPostMedia(now = new Date()) {
  if (!storageReady()) return 0;
  const cutoff = new Date(now.getTime() - KEEP_UNUSED_DAYS * 86400000);
  // A post that takes the file at this moment sets used_at, so the delete below no longer matches it.
  const idle = and(lt(postMedia.createdAt, cutoff), or(isNull(postMedia.usedAt), lt(postMedia.usedAt, cutoff)), sql`not exists (select 1 from social_posts p where p.media @> jsonb_build_array(jsonb_build_object('id', ${postMedia.id}::text)))`);
  let gone = 0;
  for (const { id } of await db.select({ id: postMedia.id }).from(postMedia).where(idle).limit(500)) {
    // The record goes only if the file went, so nothing is left behind in the storage.
    await db.transaction(async (tx) => {
      const [f] = await tx.delete(postMedia).where(and(eq(postMedia.id, id), idle)).returning({ key: postMedia.storageKey });
      if (f) { await deleteFile(f.key); gone++; }
    });
  }
  return gone;
}
