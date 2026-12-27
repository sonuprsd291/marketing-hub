import { createHash, createHmac } from "node:crypto";

/** Signed links (AWS Signature v4) for S3-type storage: Cloudflare R2, AWS S3, MinIO and others. No network, no secrets kept. */
export type S3Keys = { endpoint: string; bucket: string; region: string; accessKeyId: string; secretAccessKey: string };

const hex = (v: string) => createHash("sha256").update(v).digest("hex");
const mac = (key: string | Buffer, v: string) => createHmac("sha256", key).update(v).digest();
const enc = (v: string) => encodeURIComponent(v).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** `headers` become part of the signature: the request fails unless it carries exactly these values. */
export function presign(k: S3Keys, method: "GET" | "PUT" | "HEAD" | "DELETE", key: string, seconds: number, headers: Record<string, string> = {}, now = new Date()) {
  const base = new URL(k.endpoint);
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, ""), scope = `${stamp.slice(0, 8)}/${k.region}/s3/aws4_request`;
  const path = `${base.pathname.replace(/\/+$/, "")}${k.bucket ? `/${enc(k.bucket)}` : ""}/${key.split("/").map(enc).join("/")}`;
  const signed: [string, string][] = Object.entries({ ...headers, host: base.host }).map(([n, v]): [string, string] => [n.toLowerCase(), v.trim()]).sort(([a], [b]) => (a < b ? -1 : 1));
  const names = signed.map(([n]) => n).join(";");
  const query = [["X-Amz-Algorithm", "AWS4-HMAC-SHA256"], ["X-Amz-Credential", `${k.accessKeyId}/${scope}`], ["X-Amz-Date", stamp], ["X-Amz-Expires", String(seconds)], ["X-Amz-SignedHeaders", names]]
    .map(([n, v]) => `${n}=${enc(v)}`).join("&");
  const request = [method, path, query, signed.map(([n, v]) => `${n}:${v}\n`).join(""), names, "UNSIGNED-PAYLOAD"].join("\n");
  const signing = mac(mac(mac(mac(`AWS4${k.secretAccessKey}`, scope.slice(0, 8)), k.region), "s3"), "aws4_request");
  const signature = createHmac("sha256", signing).update(["AWS4-HMAC-SHA256", stamp, scope, hex(request)].join("\n")).digest("hex");
  return `${base.origin}${path}?${query}&X-Amz-Signature=${signature}`;
}
