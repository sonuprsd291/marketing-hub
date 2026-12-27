import "server-only";
import { createHash } from "node:crypto";
import { presign, type S3Keys } from "./s3-sign";

/** File storage for post pictures and videos. Links are signed and short-lived; never log them. */
function keys(): S3Keys | null {
  const e = process.env, endpoint = e.STORAGE_ENDPOINT?.trim().replace(/\/+$/, "") ?? "";
  if (!/^https:\/\//i.test(endpoint) || !e.STORAGE_BUCKET || !e.STORAGE_ACCESS_KEY_ID || !e.STORAGE_SECRET_ACCESS_KEY) return null;
  return { endpoint, bucket: e.STORAGE_BUCKET, region: e.STORAGE_REGION || "auto", accessKeyId: e.STORAGE_ACCESS_KEY_ID, secretAccessKey: e.STORAGE_SECRET_ACCESS_KEY };
}
export const storageReady = () => keys() !== null;
const need = () => { const k = keys(); if (!k) throw new Error("File storage is not set up in the Hub yet."); return k; };

/** The upload must carry this exact type and length, so a bigger or different kind of file is refused by the storage itself. */
export const uploadLink = (key: string, contentType: string, size: number, seconds: number) => presign(need(), "PUT", key, seconds, { "content-type": contentType, "content-length": String(size) });
export const fileLink = (key: string, seconds: number) => presign(need(), "GET", key, seconds);

const call = async (method: "GET" | "HEAD" | "DELETE", key: string, timeout: number) => {
  // Without the reason: a network error could carry the signed address.
  try { return await fetch(presign(need(), method, key, 900), { method, cache: "no-store", signal: AbortSignal.timeout(timeout) }); }
  catch { throw new Error("The file storage did not answer. Try again in a minute."); }
};

/** Size, type and fingerprint of a stored file, or null when it is not there. */
export async function fileInfo(key: string): Promise<{ size: number; contentType: string; etag: string } | null> {
  const r = await call("HEAD", key, 20000);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`The file storage refused the request (${r.status}). Check the STORAGE_ settings.`);
  return { size: Number(r.headers.get("content-length")), contentType: (r.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase(), etag: r.headers.get("etag") ?? "" };
}

/** Reads the whole file once, without keeping it in memory: its sha256 and first bytes. */
export async function readFile(key: string): Promise<{ sha256: string; head: Buffer; etag: string }> {
  const r = await call("GET", key, 240000);
  if (!r.ok || !r.body) throw new Error(`The file storage refused the request (${r.status}).`);
  const hash = createHash("sha256");
  let head = Buffer.alloc(0);
  try {
    for await (const part of r.body as unknown as AsyncIterable<Uint8Array>) { hash.update(part); if (head.length < 16) head = Buffer.concat([head, part.subarray(0, 16)]).subarray(0, 16); }
  } catch { throw new Error("The file storage stopped answering. Try again in a minute."); }
  return { sha256: hash.digest("hex"), head, etag: r.headers.get("etag") ?? "" };
}

export async function fileBytes(key: string): Promise<Buffer> {
  const r = await call("GET", key, 60000);
  if (!r.ok) throw new Error(`The file storage refused the request (${r.status}).`);
  return Buffer.from(await r.arrayBuffer());
}

export async function deleteFile(key: string) {
  const r = await call("DELETE", key, 20000);
  if (!r.ok && r.status !== 404) throw new Error(`The file storage could not delete a file (${r.status}).`);
}
