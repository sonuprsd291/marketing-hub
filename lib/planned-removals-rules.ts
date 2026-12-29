/** Pages the team removed, or is about to remove, on purpose. Pure, no server imports. */
import { normPage } from "./idea-dedupe";
import type { OffPage } from "./site-security-rules";

/** page = "site.com/blog/old-post", or "~old-post" when only its short name is known. alert = the alert it was marked from. */
export type Planned = { page: string; at: string; by: string; alert?: string };
export const PLANNED_ADVICE = "Removed on purpose: don't restore it. Take it out of the sitemap, or redirect it to the closest live page.";
export const MAX_PLANNED = 3000;

const lastPart = (page: string) => page.replace(/^~/, "").split("/").pop()!.replace(/__trashed(-\d+)?$/, "");
const clean = (url: string) => normPage(url).replace(/__trashed(-\d+)?$/, "");
const host = (u: string) => { try { return new URL(/^https?:/i.test(u) ? u : `https://${u}`).host.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };

/** Reads pasted addresses, one per line: full ones or just the path. The front page and other websites are left out. */
export function readRemovals(text: string, website: string | null | undefined): { pages: string[]; bad: string[] } {
  const own = website ? host(website) : "", pages = new Set<string>(), bad: string[] = [];
  for (const raw of text.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean)) {
    const full = raw.startsWith("/") && own ? `https://${own}${raw}` : raw, page = clean(full);
    if (own && host(full) === own && page.includes("/")) pages.add(page); else bad.push(raw);
  }
  return { pages: [...pages], bad };
}
/** Says whether an address is one of them. */
export function plannedCheck(list: Pick<Planned, "page">[]): (url: string) => boolean {
  const pages = new Set(list.map((p) => p.page)), names = new Set(list.filter((p) => p.page.startsWith("~")).map((p) => p.page.slice(1)));
  return (url) => { const p = clean(url); return pages.has(p) || (p.includes("/") && names.has(lastPart(p))); };
}
/** WordPress gives a draft the address /?page_id=12: then only its short name says which page it was. */
export function offPageName(p: OffPage): string | null {
  const page = clean(p.link), slug = (p.slug ?? "").replace(/__trashed(-\d+)?$/, "").toLowerCase();
  return page.includes("/") ? page : slug ? `~${slug}` : null;
}
/** The posts and pages taken down in WordPress that were planned, by their key. */
export function plannedKeys(list: Pick<Planned, "page">[], off: OffPage[] | null): Set<string> {
  const pages = new Set(list.map((p) => p.page)), names = new Set(list.map((p) => lastPart(p.page)));
  return new Set((off ?? []).filter((p) => { const n = offPageName(p); return !!n && (pages.has(n) || (n.startsWith("~") ? names.has(n.slice(1)) : pages.has(`~${lastPart(n)}`))); }).map((p) => p.key));
}
/** Adds pages once each, newest kept, within the limit. */
export function mergePlanned(list: Planned[], pages: string[], by: string, at: string, alert?: string): Planned[] {
  const had = new Set(list.map((p) => p.page));
  return [...list, ...[...new Set(pages)].filter((p) => !had.has(p)).map((page) => ({ page, at, by, ...(alert ? { alert } : {}) }))].slice(-MAX_PLANNED);
}
/** How a saved one is shown. */
export const plannedLabel = (page: string) => (page.startsWith("~") ? page.slice(1) : `/${page.split("/").slice(1).join("/")}/`);

/** A missing page nobody should "fix": it answers 410 (gone for good, a status someone chose), or a person marked it as removed on purpose. */
export const removedOnPurpose = (i: { url: string; detail?: Record<string, unknown> | null }, planned: (url: string) => boolean) => i.detail?.status === 410 || i.detail?.httpCode === 410 || planned(i.url);
