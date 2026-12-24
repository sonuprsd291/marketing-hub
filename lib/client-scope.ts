import { dateScopedHref } from "./date-range";
/** Shared URL rules used by navigation and regression tests. */
export function scopedHref(href: string, clientId: string | null) {
  if (!href.startsWith("/") || href.startsWith("//") || href.startsWith("/api/")) return href;
  const url = new URL(href, "https://hub.local");
  const detail = /^\/clients\/([0-9a-f-]{36})(?:\/|$)/i.exec(url.pathname)?.[1];
  if (detail || !url.searchParams.has("client")) url.searchParams.set("client", detail ?? clientId ?? "");
  return `${url.pathname}?${url.searchParams}${url.hash}`;
}

export function clientSwitchHref(pathname: string, search: string, clientId: string | null) {
  // Record IDs and editors belong to the old workspace.
  if (/^\/clients\/[^/]+/.test(pathname)) return dateScopedHref(scopedHref(clientId ? `/clients/${clientId}` : "/clients", clientId), search);
  if (/^\/reports\/[^/]+/.test(pathname)) return dateScopedHref(scopedHref("/reports", clientId), search);
  if (/^\/content\/[^/]+/.test(pathname)) return dateScopedHref(scopedHref("/content", clientId), search);
  const params = new URLSearchParams(search);
  for (const key of ["client", "edit", "brief", "ok", "error"]) params.delete(key);
  params.set("client", clientId ?? "");
  return `${pathname}?${params}`;
}
