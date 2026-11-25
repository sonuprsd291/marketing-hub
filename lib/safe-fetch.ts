import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { isPrivateAddress } from "./ip-guard";

const MAX_REDIRECTS = 5;

/**
 * Throws unless the URL is http(s) on port 80/443 and its host resolves only to public addresses.
 * Stops server-side requests to localhost, private networks and cloud metadata endpoints.
 * (A DNS answer can still change between this check and the request; this blocks the practical cases.)
 */
export async function assertPublicUrl(raw: string | URL): Promise<URL> {
  const url = new URL(raw);
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Only http(s) URLs are allowed.");
  if (url.username || url.password) throw new Error("URLs with credentials are not allowed.");
  if (url.port && url.port !== "80" && url.port !== "443") throw new Error("Only standard web ports are allowed.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) {
    if (isPrivateAddress(host)) throw new Error("That address is not a public website.");
    return url;
  }
  const records = await lookup(host, { all: true });
  if (!records.length || records.some((r) => isPrivateAddress(r.address))) throw new Error("That address is not a public website.");
  return url;
}

/** fetch() that only talks to public hosts and re-checks every redirect hop. `res.url` is the final URL. */
export async function safeFetch(input: string | URL, init: RequestInit = {}): Promise<Response> {
  let current = String(input);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertPublicUrl(current);
    const res = await fetch(current, { ...init, redirect: "manual" });
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      current = new URL(location, current).toString();
      continue;
    }
    return res;
  }
  throw new Error("Too many redirects.");
}
