import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, seoIssues, type Client } from "./db";
import { brokenImagesOn } from "./tech-audit";
import { scanLog } from "./scan-log";
import { getConnection, wordpressFor, publicView, refreshWpPlugin } from "./site-connections";
import type { MissingMedia } from "./integrations/wordpress";
import { byLive, byUse, canRestoreMedia, fileOf, imageUse, type ImageUse, MAX_REPLACEMENT_BYTES, replacementProblem } from "./missing-media-rules";

export type MissingMediaState =
  | { state: "no-wordpress" }
  | { state: "old-plugin"; version: string | null }
  | { state: "ok"; items: (MissingMedia & { use: ImageUse })[]; more: boolean };
/** How many pages are opened live to confirm that an image really fails there. */
const CONFIRM_PAGES = 40;

/** Images whose files are gone, from the site's DBS SEO Connector (1.5+). Read-only. */
export async function missingMedia(c: Client, pages = 10): Promise<MissingMediaState> {
  const conn = await getConnection(c.id, "wordpress");
  if (!conn) return { state: "no-wordpress" };
  let version = publicView(conn).data.dbsPlugin?.version ?? null;
  if (!canRestoreMedia(version)) version = (await refreshWpPlugin(conn).catch(() => null))?.version ?? version;
  if (!canRestoreMedia(version)) return { state: "old-plugin", version };
  const wp = wordpressFor(conn), items: MissingMedia[] = [];
  let more = false;
  for (let page = 1; page <= pages; page++) {
    const r = await wp.dbsMissingMedia(page);
    items.push(...r.items);
    more = r.more;
    if (!r.more) break;
  }
  const sorted = byUse(items), names = new Set(sorted.flatMap((m) => m.missing));
  // A file missing from the library is only a problem on a page when the exact address that page uses fails.
  const pagesUsed = [...new Set(sorted.flatMap((m) => (m.pages ?? []).map((p) => p.url)))].slice(0, CONFIRM_PAGES);
  const broken = pagesUsed.length && c.website ? await brokenImagesOn(pagesUsed, new URL(c.website).origin, (u) => names.has(fileOf(u))).catch(() => new Map<string, string[] | null>()) : new Map<string, string[] | null>();
  return { state: "ok", items: byLive(sorted.map((m) => ({ ...m, use: imageUse(m, broken) }))), more };
}

/** For any site: pages of the last website scan that had missing images, opened again now. */
export async function brokenPageImages(c: Client): Promise<{ scannedAt: string | null; pages: { url: string; images: string[] }[]; repaired: number; unread: string[] }> {
  const [rows, log] = await Promise.all([db.select({ url: seoIssues.url }).from(seoIssues).where(and(eq(seoIssues.clientId, c.id), eq(seoIssues.kind, "broken_images"), inArray(seoIssues.status, ["open", "awaiting_approval"]))).limit(CONFIRM_PAGES), scanLog(c.id)]);
  const live = rows.length && c.website ? await brokenImagesOn(rows.map((r) => r.url), new URL(c.website).origin) : new Map<string, string[] | null>();
  const list = [...live];
  return { scannedAt: log.site?.at ?? null, pages: list.flatMap(([url, images]) => (images?.length ? [{ url, images }] : [])), repaired: list.filter(([, i]) => i && !i.length).length, unread: list.filter(([, i]) => !i).map(([u]) => u) };
}

/** Puts an uploaded image back in place of a missing one. Writes only files that are missing on the site. */
export async function replaceMissingMedia(c: Client, id: number, file: File) {
  const problem = replacementProblem({ size: file.size, type: file.type, name: file.name });
  if (problem) throw new Error(problem);
  const conn = await getConnection(c.id, "wordpress");
  if (!conn) throw new Error("Connect this client's WordPress site first.");
  if (!canRestoreMedia(publicView(conn).data.dbsPlugin?.version ?? null)) throw new Error("Update the DBS SEO Connector plugin to 1.5 or later first.");
  if (file.size > MAX_REPLACEMENT_BYTES) throw new Error("The image is too large.");
  return wordpressFor(conn).dbsReplaceMedia(id, file, file.name);
}
