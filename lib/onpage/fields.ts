/** On-page change fields, their limits and which website route can apply them. Pure: no server imports. */
import type { ChangeField, ChangeRoute } from "../db/schema";
import { isBlocksValue } from "./blocks";
import { isWordpressPart } from "../website-type";

export const FIELDS: Record<ChangeField, { label: string; max: number; hint: string }> = {
  title: { label: "SEO title", max: 70, hint: "The <title> shown in search results." },
  meta: { label: "Meta description", max: 320, hint: "The snippet text under the title in search results." },
  h1: { label: "H1 heading", max: 150, hint: "The main heading on the page." },
  alt: { label: "Image alt text", max: 250, hint: "Describes one image for search engines and screen readers." },
  canonical: { label: "Canonical URL", max: 2000, hint: "The preferred address of this page." },
  noindex: { label: "Indexing", max: 10, hint: "index or noindex." },
  schema: { label: "Structured data (JSON-LD)", max: 20000, hint: "Schema.org markup added to the page head." },
  og_title: { label: "Social share title", max: 120, hint: "og:title used when the page is shared." },
  og_description: { label: "Social share description", max: 320, hint: "og:description used when the page is shared." },
  redirect: { label: "301 redirect", max: 2000, hint: "Sends an old or broken address to a working page." },
  content: { label: "Page content", max: 200000, hint: "The body of the page." },
  site_file: { label: "Site file", max: 100000, hint: "A plain-text file in the site root: /llms.txt or the IndexNow key file." },
};

/** What each route can write automatically. Everything else becomes a manual task. */
export const ROUTE_SUPPORT: Record<Exclude<ChangeRoute, "manual">, ChangeField[]> = {
  wordpress: ["title", "meta", "h1", "alt", "canonical", "noindex", "schema", "og_title", "og_description", "redirect", "content", "site_file"],
  // Page text is never replaced wholesale on Shopify (it would drop sections and images), so refreshes there are manual.
  shopify: ["title", "meta", "alt", "redirect"],
  // GitHub edits find the current text in the code and replace it, so the field must already have a value.
  github: ["title", "meta", "h1", "alt", "canonical", "og_title", "og_description"],
};

export const ROUTE_LABEL: Record<ChangeRoute, string> = { wordpress: "WordPress plugin", shopify: "Shopify", github: "GitHub pull request", manual: "Manual task" };

export type RouteContext = { websiteType: string | null; shopify: boolean; wordpressPlugin: boolean; github: boolean; wordpressParts?: string[] };

/** Picks how a change reaches the live site. Website type first, then any connection that can do it. */
/** WordPress keeps uploaded images under /wp-content/uploads/. Anything else (theme assets, a CDN path) isn't in the media library. */
export const isWpMediaImage = (src: string) => /\/wp-content\/uploads\//i.test(src);

export function pickRoute(ctx: RouteContext, field: ChangeField, before = "", after = "", url = "", src = ""): ChangeRoute {
  // Page content goes live automatically only as text-block edits (plugin 1.3), which keep the page design.
  if (field === "content" && !isBlocksValue(after)) return "manual";
  const can = (r: Exclude<ChangeRoute, "manual">) => ROUTE_SUPPORT[r].includes(field) && (r !== "github" || before.trim().length > 0);
  const order: Exclude<ChangeRoute, "manual">[] =
    // Hybrid: the WordPress part (blog) goes through the plugin; custom pages only through GitHub.
    ctx.websiteType === "hybrid" ? (isWordpressPart(url, ctx.wordpressParts ?? []) ? ["wordpress"] : ["github"]) :
    ctx.websiteType === "shopify" ? ["shopify", "github"] : ctx.websiteType === "wordpress" || ctx.websiteType === "woocommerce" ? ["wordpress", "github"] : ["github", "wordpress", "shopify"];
  for (const r of order) {
    // Alt text for a theme image can't be set through the plugin: it lives in the theme's code, not the media library.
    if (r === "wordpress" && field === "alt" && src && !isWpMediaImage(src)) continue;
    const connected = r === "shopify" ? ctx.shopify : r === "wordpress" ? ctx.wordpressPlugin : ctx.github;
    if (connected && can(r)) return r;
  }
  return "manual";
}

/**
 * A GitHub change that hasn't reached a pull request. Still queued: moves to the WordPress plugin when that is now
 * the better route. Already a manual task (the text wasn't found in the code): moves when the plugin can make it,
 * since the code can't.
 */
export function rerouteFromGithub(ctx: RouteContext, ch: { status: string; field: ChangeField; before: string; after: string; url: string; src?: string }): "wordpress" | null {
  if (ch.status !== "queued" && ch.status !== "manual") return null;
  const route = pickRoute(ch.status === "manual" ? { ...ctx, github: false } : ctx, ch.field, ch.before, ch.after, ch.url, ch.src ?? "");
  return route === "wordpress" ? route : null;
}

/** Normalises and checks a proposed value. Throws a readable error. */
export function cleanValue(field: ChangeField, raw: string): string {
  if (field === "site_file") { const f = raw.replace(/\r\n/g, "\n").trim(); if (!f) throw new Error("The file cannot be empty."); if (f.length > FIELDS.site_file.max) throw new Error("The file is too long."); return `${f}\n`; }
  let v = field === "schema" || field === "content" ? raw.trim() : raw.replace(/\s+/g, " ").trim();
  if (field === "content" && isBlocksValue(v)) return v;
  if (field === "content" && v.replace(/<[^>]+>/g, " ").trim().length < 50) throw new Error("The new page content is too short.");
  if (field === "noindex") { v = v.toLowerCase(); if (v !== "index" && v !== "noindex") throw new Error("Indexing must be index or noindex."); }
  if (field === "canonical" || field === "redirect") { if (!URL.canParse(v) || !/^https?:$/.test(new URL(v).protocol)) throw new Error(`Type the full page address, starting with https://${v ? `. “${v.slice(0, 80)}” is not one` : ""}.`); v = new URL(v).toString(); }
  if (field === "schema") {
    let parsed: unknown;
    try { parsed = JSON.parse(v); } catch { throw new Error("Structured data must be valid JSON."); }
    if (!parsed || typeof parsed !== "object") throw new Error("Structured data must be a JSON object or array.");
    v = JSON.stringify(parsed);
  }
  if (!v && field !== "alt") throw new Error(`${FIELDS[field].label} cannot be empty.`);
  if (v.length > FIELDS[field].max) throw new Error(`${FIELDS[field].label} is too long (max ${FIELDS[field].max} characters).`);
  return v;
}

/** WordPress drafts are addressed as ?p=ID or ?page_id=ID; without the ID they would count as the home page. */
const draftId = (url: string) => { const m = url.match(/\?(p|page_id)=(\d+)(?:#.*)?$/); return m ? `?${m[1]}=${m[2]}` : ""; };

/** One open change per page + field + target, so repeated suggestions update the same draft. */
export const changeKey = (url: string, field: ChangeField, target: Record<string, string> = {}) =>
  `${url.replace(/[?#].*$/, "").replace(/\/+$/, "").toLowerCase()}${draftId(url)}|${field}|${target.src ?? target.from ?? target.purpose ?? target.path ?? ""}`;

/** Site files the Hub may publish: /llms.txt and an IndexNow key file (/<32 hex>.txt). */
export const isSiteFilePath = (p: string) => p === "/llms.txt" || /^\/[a-f0-9]{32}\.txt$/.test(p);
