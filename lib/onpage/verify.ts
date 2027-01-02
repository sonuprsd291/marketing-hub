/** Reads on-page values out of HTML and checks whether an approved change is live. Pure: no server imports. */
import type { ChangeField } from "../db/schema";
import { addedLinks, removedLinks } from "./change-view";
import { withoutChrome } from "../content-text";

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };
export const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (m, e: string) => {
  if (e[0] === "#") { const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
  return ENT[e.toLowerCase()] ?? m;
});
export const norm = (s: string) => decode(s.replace(/<[^>]+>/g, " ")).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim().toLowerCase();

const attr = (tag: string, name: string) => {
  const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return m ? decode(m[2] ?? m[3] ?? m[4] ?? "") : null;
};
const metaTags = (html: string) => [...html.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]);
const metaBy = (html: string, key: "name" | "property", value: string) => {
  const tag = metaTags(html).find((t) => (attr(t, key) ?? "").toLowerCase() === value);
  return tag ? attr(tag, "content") ?? "" : null;
};
/** File name of an image address without the WordPress size suffix (photo-300x200.jpg → photo.jpg). */
export const imageKey = (src: string) => {
  let p = src;
  try { p = new URL(src, "https://x.invalid").pathname; } catch { /* keep raw */ }
  return decodeURIComponent(p.split("/").pop() ?? "").toLowerCase().replace(/-\d+x\d+(?=\.[a-z0-9]+$)/, "").replace(/-scaled(?=\.[a-z0-9]+$)/, "");
};

/** The current value of one field on the page, or null when the page has none. */
export function extractField(html: string, field: ChangeField, target: Record<string, string> = {}): string | null {
  const head = html.split(/<\/head>/i)[0];
  switch (field) {
    case "title": { const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head); return m ? decode(m[1]).replace(/\s+/g, " ").trim() : null; }
    case "meta": return metaBy(head, "name", "description");
    case "og_title": return metaBy(head, "property", "og:title");
    case "og_description": return metaBy(head, "property", "og:description");
    case "h1": { const m = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html); return m ? decode(m[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim() : null; }
    case "canonical": { const tag = [...head.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).find((t) => (attr(t, "rel") ?? "").toLowerCase().split(/\s+/).includes("canonical")); return tag ? attr(tag, "href") : null; }
    case "noindex": { const r = metaBy(head, "name", "robots"); return r !== null && /noindex/i.test(r) ? "noindex" : "index"; }
    case "alt": {
      const key = imageKey(target.src ?? "");
      const tag = [...html.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]).find((t) => [attr(t, "src"), attr(t, "data-src")].some((src) => !!src && imageKey(src) === key));
      return tag ? attr(tag, "alt") ?? "" : null;
    }
    case "site_file": return html.trim() && !/^\s*<(!doctype|html)/i.test(html) ? html : null;
    case "schema": return [...html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1].trim()).join("\n") || null;
    default: return null;
  }
}

const canonUrl = (u: string) => { try { const x = new URL(u); return `${x.protocol}//${x.host.replace(/^www\./, "")}${x.pathname.replace(/\/+$/, "")}${x.search}`.toLowerCase(); } catch { return u.trim().toLowerCase(); } };
const sortKeys = (v: unknown): unknown => Array.isArray(v) ? v.map(sortKeys) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, sortKeys(x)])) : v;

/** A distinctive sentence from new page content, used to recognise it on the live page. */
export function contentMarker(afterHtml: string): string {
  const text = decode(afterHtml.replace(/<\/(p|h[1-6]|li|td|th|blockquote)>/gi, "\n").replace(/<[^>]+>/g, " "));
  const lines = text.split(/\n|(?<=[.!?])\s+/).map((l) => l.replace(/\s+/g, " ").trim()).filter((l) => l.length >= 40 && l.length <= 300);
  return (lines.sort((a, b) => b.length - a.length)[0] ?? text.replace(/\s+/g, " ").trim().slice(0, 120)).slice(0, 160);
}

/** For a text-block refresh, the longest piece of new text (null for other values). */
function blocksMarker(after: string): string | null {
  if (!after.trimStart().startsWith("{")) return null;
  try {
    const p = JSON.parse(after) as { mode?: string; edits?: { html?: string }[]; insert?: { items?: { html?: string }[] } };
    if (p.mode !== "blocks") return null;
    const texts = [...(p.edits ?? []), ...(p.insert?.items ?? [])].map((x) => decode(String(x.html ?? "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim());
    return (texts.sort((a, b) => b.length - a.length)[0] ?? "").slice(0, 160);
  } catch { return null; }
}

/** True when the page now shows the approved value. */
export function isLive(html: string, field: ChangeField, after: string, target: Record<string, string> = {}): boolean {
  if (field === "content") {
    // Links: the words themselves don't change, so the page must hold the exact link. The menu and footer don't count.
    const body = withoutChrome(html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")), added = addedLinks(after, target), gone = removedLinks(after);
    const links = added.length || gone.length || target.hrefs ? [...body.matchAll(/<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => ({ href: decode(m[1] ?? m[2]), words: norm(m[3]) })) : [];
    const opens = (href: string, want: string) => { const at = (u: string) => { try { const x = new URL(u, "https://x.invalid"); return { host: x.host.replace(/^www\./, ""), path: `${x.pathname.replace(/\/+$/, "")}${x.search}` }; } catch { return { host: "", path: u }; } }, a = at(href), b = at(want); return a.path === b.path && (a.host === b.host || a.host === "x.invalid"); };
    const there = (l: { href: string; words: string }) => links.some((x) => opens(x.href, l.href) && x.words.includes(norm(l.words)));
    // Added by hand: the person may have linked other words, so the address is enough.
    if (target.hrefs && !after.trimStart().startsWith("{")) return target.hrefs.split(" ").filter(Boolean).every((h) => links.some((x) => opens(x.href, h)));
    if (added.some((l) => !there(l)) || gone.some(there)) return false;
    if (target.hrefs && added.length) return true;
    const tight = (s: string) => norm(s).replace(/\s+([.,!?;:)])/g, "$1").replace(/([(])\s+/g, "$1");
    const m = tight(blocksMarker(after) ?? contentMarker(after));
    return m.length > 20 && tight(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ")).includes(m);
  }
  const cur = extractField(html, field, target);
  if (field === "schema") {
    let want: string;
    try { want = JSON.stringify(sortKeys(JSON.parse(after))); } catch { return false; }
    return [...html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].some((m) => { try { return JSON.stringify(sortKeys(JSON.parse(m[1]))) === want; } catch { return false; } });
  }
  if (cur === null) return false;
  if (field === "canonical") return canonUrl(cur) === canonUrl(after);
  if (field === "noindex") return cur === after;
  if (field === "h1") return norm(cur).includes(norm(after));
  const now = norm(cur), want = norm(after);
  if (now === want || field !== "title") return now === want;
  // Many shop themes print the shop's name after every title, so the page shows the new title plus that.
  const shop = norm(metaBy(html.split(/<\/head>/i)[0], "property", "og:site_name") ?? "");
  return !!shop && ["|", "–", "—", "-", "·", "•"].some((sep) => now === `${want} ${sep} ${shop}`);
}

/** A robot check that answers like a page: its title is not the page's own. */
export const blockedPage = (html: string) => /^\s*(just a moment|attention required|access denied|one moment,? please|checking your browser|verify(ing)? you are (a )?human)/i.test(extractField(html, "title") ?? "");

/* ─── Pages that send visitors somewhere else ─── */

const address = (u: string) => {
  const x = new URL(u);
  let path = x.pathname;
  try { path = decodeURI(path); } catch { /* keep as written */ }
  return { host: x.host.replace(/^www\./, "").toLowerCase(), path: path.replace(/\/+$/, "").toLowerCase() };
};
/** A sign-in, password or maintenance page stands in front of the whole site; the page itself has not moved. */
const WALL = /^(\/[a-z]{2}(-[a-z]{2})?)?\/(password|login|signin|sign-in|wp-login\.php|account\/login|maintenance|coming-soon)$/;
/** The page couldn't be seen: the website asked for a password or a sign-in, or is closed for maintenance. */
export const behindWall = (requested: string, final: string | null | undefined) => { try { return !!final && WALL.test(address(final).path) && !WALL.test(address(requested).path); } catch { return false; } };

/**
 * The page an address now redirects to, or null when it is still served in its own place. http/https, www, a trailing
 * slash, capitals, the query, a language folder added for the visitor (/en-in/…) and a shop's myshopify.com address are not moves.
 */
export function movedTo(requested: string, final: string | null | undefined): string | null {
  if (!final) return null;
  try {
    const from = address(requested), to = address(final);
    if (behindWall(requested, final)) return null;
    const sameHost = from.host === to.host || from.host.endsWith(".myshopify.com");
    const samePath = from.path === to.path || (to.path.endsWith(from.path) && /^\/[a-z]{2}(-[a-z]{2})?$/.test(to.path.slice(0, to.path.length - from.path.length)));
    if (sameHost && samePath) return null;
    const x = new URL(final);
    x.searchParams.delete("dbs_verify");
    return x.toString();
  } catch { return null; }
}

/** Why a change for a redirecting address is not saved or approved. */
export const movedRefusal = (url: string, to: string) => `${new URL(url).pathname} redirects to ${to}, so nobody would see this change. Make it on that page instead.`;
export const MOVED_PREFIX = "This page now redirects to";
/** Shown on a change already sent to an address that visitors and Google no longer reach. */
export const movedMessage = (to: string) => `${MOVED_PREFIX} ${to}, so visitors and Google don't see this change. Make it on that page instead.`;
