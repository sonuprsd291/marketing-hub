/** Page addresses picked or typed in the Hub. Pure (no server imports) so scripts/test-page-address.mjs can import it. */

/** How old the last sitemap read may be before a page list rereads it by itself. */
export const STALE_HOURS = 24;
export type PageList = { pages: string[]; /** When the sitemap was last read (ISO), or null. */ readAt: string | null };
export const isStale = (readAt: string | null, now = Date.now()) => !readAt || now - Date.parse(readAt) > STALE_HOURS * 36e5;

/** Turns "/about", "site.com/about" or a full address into a full address; empty = null. */
export function pageAddress(raw: string, website: string | null | undefined): string | null {
  const t = raw.trim(), bad = () => new Error(`“${t.slice(0, 80)}” isn't a page address. Pick one from the list, or type it like https://example.com/page.`);
  if (!t) return null;
  try {
    if (/^https?:\/\//i.test(t)) return new URL(t).toString();
    if (t.startsWith("/") && !t.startsWith("//") && website) return new URL(t, /^https?:\/\//i.test(website) ? website : `https://${website}`).toString();
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(\/\S*)?$/i.test(t)) return new URL(`https://${t}`).toString();
  } catch { throw bad(); }
  throw bad();
}

const key = (u: string) => u.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/+$/, "").toLowerCase();
/** The list without the page already chosen, so www or a last slash never shows it twice. */
export const otherPages = (pages: string[], current: string) => (current ? pages.filter((p) => key(p) !== key(current)) : pages);
