import "server-only";
import { inArray, sql } from "drizzle-orm";
import { db, seoIssues, settings } from "./db";
import { setSetting } from "./settings";
import { emptyScanLog, type ScanLog, type ScanSource } from "./scan-rules";

const key = (clientId: string, what: ScanSource | "try") => `seo_scan:${clientId}:${what}`;
const read = (v: string | null | undefined) => { try { return v ? JSON.parse(v) : null; } catch { return null; } };

/** Notes that a scan of this source finished, also when it found nothing. */
export const recordScan = (clientId: string, source: ScanSource, r: { pages: number; found: number }) => setSetting(key(clientId, source), JSON.stringify({ at: new Date().toISOString(), pages: r.pages, found: r.found }));
export const recordScanTry = (clientId: string, failed: string | null, at = new Date()) => setSetting(key(clientId, "try"), JSON.stringify({ at: at.toISOString(), failed }));

/** Each client's scans. Scans from before they were noted are read from the problems they found. */
export async function scanLogs(ids: string[]): Promise<Map<string, ScanLog>> {
  const out = new Map(ids.map((id) => [id, emptyScanLog()]));
  if (!ids.length) return out;
  const [rows, old] = await Promise.all([
    db.select({ key: settings.key, value: settings.value }).from(settings).where(inArray(settings.key, ids.flatMap((id) => (["site", "gsc", "bing", "try"] as const).map((w) => key(id, w))))),
    db.select({ clientId: seoIssues.clientId, source: seoIssues.source, at: sql<string>`max(${seoIssues.lastSeen})`, pages: sql<number>`count(distinct ${seoIssues.url})::int`, n: sql<number>`count(*)::int` }).from(seoIssues).where(inArray(seoIssues.clientId, ids)).groupBy(seoIssues.clientId, seoIssues.source),
  ]);
  for (const o of old) { const l = out.get(o.clientId), s = o.source as ScanSource; if (l && s in l) l[s] = { at: new Date(o.at).toISOString(), pages: Number(o.pages), found: Number(o.n) }; }
  for (const r of rows) {
    const [, id, what] = r.key.split(":"), l = out.get(id), v = read(r.value);
    if (!l || !v?.at) continue;
    if (what === "try") { l.tried = v.at; l.failed = v.failed ?? null; }
    else l[what as ScanSource] = { at: v.at, pages: Number(v.pages ?? 0), found: Number(v.found ?? 0) };
  }
  // A failure is only worth telling while no later scan worked.
  for (const l of out.values()) if (l.failed && l.site && l.tried && l.site.at > l.tried) l.failed = null;
  return out;
}
export const scanLog = async (clientId: string) => (await scanLogs([clientId])).get(clientId)!;
