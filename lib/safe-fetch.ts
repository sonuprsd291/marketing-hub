import http from "node:http";
import https from "node:https";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { isPrivateAddress } from "./ip-guard";

const MAX_REDIRECTS = 5;

/**
 * Checks that the URL is http(s) on port 80/443 and that its host resolves only to public addresses.
 * Returns the parsed URL and the address the request must be sent to, so the caller can connect to
 * exactly what was checked (a second DNS answer can differ from the first: "DNS rebinding").
 */
export async function resolvePublicUrl(raw: string | URL): Promise<{ url: URL; address: string }> {
  const url = new URL(raw);
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Only http(s) URLs are allowed.");
  if (url.username || url.password) throw new Error("URLs with credentials are not allowed.");
  if (url.port && url.port !== "80" && url.port !== "443") throw new Error("Only standard web ports are allowed.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) {
    if (isPrivateAddress(host)) throw new Error("That address is not a public website.");
    return { url, address: host };
  }
  const records = await lookup(host, { all: true });
  if (!records.length || records.some((r) => isPrivateAddress(r.address))) throw new Error("That address is not a public website.");
  return { url, address: (records.find((r) => r.family === 4) ?? records[0]).address };
}

/** Throws unless the URL is http(s) on a standard port and its host resolves only to public addresses. */
export async function assertPublicUrl(raw: string | URL): Promise<URL> {
  return (await resolvePublicUrl(raw)).url;
}

type Init = Pick<RequestInit, "method" | "headers" | "body" | "signal">;

/**
 * One request sent to a fixed IP address while TLS and the Host header still use the URL's hostname.
 * Nothing between the DNS check and the connection can swap the destination. Redirects are never followed.
 */
export function pinnedFetch(url: URL, address: string, init: Init = {}): Promise<Response> {
  const headers: Record<string, string> = {};
  new Headers(init.headers).forEach((v, k) => { headers[k] = v; });
  headers.host = url.host;
  const secure = url.protocol === "https:";
  const method = (init.method ?? "GET").toUpperCase();
  return new Promise((resolve, reject) => {
    const req = (secure ? https : http).request({
      host: address, port: url.port || (secure ? 443 : 80), method, path: `${url.pathname}${url.search}`, headers,
      ...(secure && !isIP(url.hostname.replace(/^\[|\]$/g, "")) ? { servername: url.hostname } : {}),
      signal: init.signal ?? undefined,
    }, (res) => {
      const status = res.statusCode ?? 0;
      const h = new Headers();
      for (const [k, v] of Object.entries(res.headers)) { if (Array.isArray(v)) v.forEach((x) => h.append(k, x)); else if (v !== undefined) h.set(k, v); }
      let body: NodeJS.ReadableStream = res;
      const enc = (res.headers["content-encoding"] ?? "").toLowerCase();
      const unzip = enc === "gzip" || enc === "x-gzip" ? createGunzip() : enc === "br" ? createBrotliDecompress() : enc === "deflate" ? createInflate() : null;
      if (unzip) { body = res.pipe(unzip); h.delete("content-encoding"); h.delete("content-length"); }
      const noBody = method === "HEAD" || status === 204 || status === 304 || (status >= 100 && status < 200);
      const response = new Response(noBody ? null : (Readable.toWeb(body as Readable) as ReadableStream), { status, statusText: res.statusMessage ?? "", headers: h });
      Object.defineProperty(response, "url", { value: url.toString() });
      resolve(response);
    });
    req.on("error", reject);
    if (init.body === undefined || init.body === null) req.end();
    else if (typeof init.body === "string" || Buffer.isBuffer(init.body)) req.end(init.body);
    else if (init.body instanceof Uint8Array) req.end(Buffer.from(init.body));
    else reject(new Error("Unsupported request body."));
  });
}

/**
 * fetch() that only talks to public hosts: every hop is resolved, checked and then requested at the checked
 * address (so a DNS answer cannot change between check and request). Redirects are re-checked. `res.url` is the final URL.
 */
export async function safeFetch(input: string | URL, init: RequestInit = {}): Promise<Response> {
  let current = String(input);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const { url, address } = await resolvePublicUrl(current);
    const res = await pinnedFetch(url, address, { method: init.method, headers: init.headers, body: init.body, signal: init.signal });
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location && init.redirect !== "manual") {
      current = new URL(location, current).toString();
      continue;
    }
    return res;
  }
  throw new Error("Too many redirects.");
}
