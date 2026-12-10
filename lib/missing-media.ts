import "server-only";
import type { Client } from "./db";
import { getConnection, wordpressFor, publicView, refreshWpPlugin } from "./site-connections";
import type { MissingMedia } from "./integrations/wordpress";
import { byUse, canRestoreMedia, MAX_REPLACEMENT_BYTES, replacementProblem } from "./missing-media-rules";

export type MissingMediaState =
  | { state: "no-wordpress" }
  | { state: "old-plugin"; version: string | null }
  | { state: "ok"; items: MissingMedia[]; more: boolean };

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
  return { state: "ok", items: byUse(items), more };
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
