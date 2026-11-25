/**
 * The visitor's IP as seen by the first trusted reverse proxy.
 * X-Forwarded-For is a list; each proxy appends the address it saw, so only the entries
 * added by our own proxies can be trusted. TRUSTED_PROXY_HOPS (default 1) is how many proxies
 * sit in front of the app. Returns null when no proxy header is present.
 */
export function clientIp(get: (name: string) => string | null | undefined, hops = Number(process.env.TRUSTED_PROXY_HOPS ?? 1)): string | null {
  const parts = (get("x-forwarded-for") ?? "").split(",").map((p) => p.trim()).filter(Boolean);
  const n = Number.isInteger(hops) && hops > 0 ? hops : 1;
  const fromList = parts.length >= n ? parts[parts.length - n] : undefined;
  return fromList || get("x-real-ip")?.trim() || null;
}
