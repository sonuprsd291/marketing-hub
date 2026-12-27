/**
 * When a website scan has run, how old it is and when the next one is due. A site nobody has scanned is "Not scanned",
 * never "0 problems". Pure (no server imports) so scripts/test-seo-checks.mjs can import it.
 */
export type ScanSource = "site" | "gsc" | "bing";
export type ScanRun = { at: string; pages: number; found: number };
export type ScanLog = Record<ScanSource, ScanRun | null> & { /** Last time the weekly scan started for this client, whether it worked or not. */ tried?: string | null; failed?: string | null };
export const SCAN_DAYS = 7;
export const emptyScanLog = (): ScanLog => ({ site: null, gsc: null, bing: null });

export const scanDays = (at: string, now: Date) => Math.max(0, Math.floor((now.getTime() - Date.parse(at)) / 864e5));
export const scanAgo = (at: string, now: Date) => { const d = scanDays(at, now); return d === 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`; };
/** One line for a card: never scanned, scanned recently, or an old scan. */
export function scanText(log: ScanLog, now: Date): { scanned: boolean; old: boolean; text: string } {
  if (!log.site) return { scanned: false, old: false, text: log.failed ? `Not scanned. The last try failed: ${log.failed}` : "Not scanned" };
  const old = scanDays(log.site.at, now) > SCAN_DAYS;
  return { scanned: true, old, text: `Scanned ${scanAgo(log.site.at, now)} · ${log.site.pages} page${log.site.pages === 1 ? "" : "s"}${old ? " · old, scan again" : ""}${log.failed ? `. The last try failed: ${log.failed}` : ""}` };
}
/** Automatic scan: due when never scanned or a week old (or when `due` says so for the last scan), and not tried in the last day (a site that is down must not be scanned every 15 minutes). */
export function scanDue(log: ScanLog, now: Date, due?: (lastScan: string | null) => boolean): boolean {
  if (log.tried && now.getTime() - Date.parse(log.tried) < 864e5) return false;
  if (due) return due(log.site?.at ?? null);
  return !log.site || now.getTime() - Date.parse(log.site.at) >= SCAN_DAYS * 864e5;
}
/** Never scanned first, then the oldest. */
export const scanOrder = <T extends { log: ScanLog }>(list: T[], now: Date, due?: (lastScan: string | null) => boolean) => list.filter((x) => scanDue(x.log, now, due)).sort((a, b) => (a.log.site ? Date.parse(a.log.site.at) : 0) - (b.log.site ? Date.parse(b.log.site.at) : 0));
