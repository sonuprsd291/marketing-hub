/**
 * Which link clicks are page changes inside the Hub (so the progress bar and "active" menu state
 * should react). Pure, so scripts/test-nav-target.mjs can check it.
 */
export type ClickInfo = { button: number; modifier: boolean; target?: string | null; download?: boolean; optOut?: boolean };

export function navTarget(href: string | null | undefined, current: string, click: ClickInfo = { button: 0, modifier: false }): URL | null {
  if (click.button !== 0 || click.modifier || click.download || click.optOut) return null;
  if (click.target && click.target !== "_self") return null;
  if (!href || href.startsWith("#") || /^(mailto|tel|javascript|sms|data):/i.test(href.trim())) return null;
  let url: URL, here: URL;
  try { here = new URL(current); url = new URL(href, here); } catch { return null; }
  if (url.origin !== here.origin || url.pathname.startsWith("/api/")) return null;
  // Same page, maybe a different #section: no page change.
  if (url.pathname === here.pathname && url.search === here.search) return null;
  return url;
}
