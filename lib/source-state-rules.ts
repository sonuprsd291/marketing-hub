/**
 * What the Hub can say about one data source of one client: not connected, just connected, sending data, gone quiet or
 * failing. "Not connected", "no data yet" and "0" are different answers. Pure (no server imports) so scripts/test-seo-checks.mjs can import it.
 */
export type SourceKind = "not_connected" | "history" | "collecting" | "ok" | "no_data" | "error";
export type SourceState = { kind: SourceKind; text: string; /** Days without the data that should be here by now. */ days: number; alert: boolean };
export type SourceFacts = {
  source: string; connected: boolean;
  /** First and last day with imported numbers (YYYY-MM-DD). */
  first?: string | null; last?: string | null;
  /** Days with numbers in the 28 days up to the last one. */
  activeDays?: number;
  linkedAt?: string | null; lastSuccess?: string | null; error?: boolean; today: string;
};

export const NO_DATA_DAYS = 3;
/** A source whose first numbers are newer than this is still new: a month's total from it is not a full month. */
export const NEW_DAYS = 28;
/** How many days behind each source normally is. */
const LAG: Record<string, number> = { gsc: 3, bing: 3 };
/** These send no row for a day without activity (a paused ad account, a quiet lead form), so only the reading itself can be late. */
const SPARSE = new Set(["meta", "google_ads", "bing", "dbs_suite", "indiamart", "gbp", "merchant", "linkedin"]);

const day = (iso: string) => iso.slice(0, 10);
const gap = (from: string, to: string) => Math.round((Date.parse(`${day(to)}T00:00:00Z`) - Date.parse(`${day(from)}T00:00:00Z`)) / 864e5);
export const niceDate = (iso: string) => new Date(`${day(iso)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const nDays = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

export function sourceState(f: SourceFacts): SourceState {
  const out = (kind: SourceKind, text: string, days = 0, alert = false): SourceState => ({ kind, text, days, alert });
  if (!f.connected) return f.last ? out("history", `Not connected now. Last data on ${niceDate(f.last)}`) : out("not_connected", "Not connected");
  const lag = LAG[f.source] ?? 1, read = f.lastSuccess ?? null, readLate = read ? gap(read, f.today) : null, sparse = SPARSE.has(f.source);
  const failed = f.error ? ". The latest sync failed" : "";
  if (!f.last) {
    const since = f.linkedAt ? gap(f.linkedAt, f.today) : null;
    if (sparse && read) {
      const late = readLate! >= NO_DATA_DAYS;
      return out(late ? "no_data" : f.error ? "error" : "ok", `Connected, last read on ${niceDate(read)}. No activity to show yet${failed}`, late ? readLate! : 0, late);
    }
    if (since === null) return out(f.error ? "error" : "collecting", `Connected, no data yet${failed}`);
    if (since < NO_DATA_DAYS + lag) return out(f.error ? "error" : "collecting", `Collecting since ${niceDate(f.linkedAt!)}${failed}`);
    return out("no_data", `Connected on ${niceDate(f.linkedAt!)}, no data in ${nDays(since)}${failed}`, since, true);
  }
  // Ad accounts and lead sources start with the first activity, not with the connection.
  const young = !sparse && !!f.first && gap(f.first, f.today) < NEW_DAYS;
  const base = young ? `Collecting since ${niceDate(f.first!)}, last data on ${niceDate(f.last)}` : `Connected, last data on ${niceDate(f.last)}`;
  if (sparse) {
    // No row is normal here; no successful reading is not. Connections from before readings were recorded fall back on the last row.
    const late = readLate ?? Math.max(0, gap(f.last, f.today) - lag);
    if (late >= NO_DATA_DAYS && (read || f.error)) return out("no_data", `${base}. Not read for ${nDays(late)}${failed}`, late, true);
    return out(f.error ? "error" : "ok", `${base}${failed}`);
  }
  const missing = Math.max(0, gap(f.last, f.today) - lag);
  if (missing >= NO_DATA_DAYS) {
    // A small site can have days nobody saw it: quiet days are only a fault when it normally has numbers every day.
    const span = Math.min(28, f.first ? gap(f.first, f.last) + 1 : 28), regular = f.activeDays === undefined || f.activeDays >= span * 0.7;
    if (!regular && !f.error && readLate !== null && readLate < NO_DATA_DAYS) return out("ok", `${base}. This site has few visits, so days without data are normal`);
    return out("no_data", `${base}. No data for ${nDays(missing)}${failed}`, missing, true);
  }
  return out(f.error ? "error" : "ok", `${base}${failed}`);
}

/** One alert for every connected source that has gone quiet. */
export function sourceAlert(list: { source: string; label: string; state: SourceState }[]): { type: "source_no_data"; severity: "warning"; message: string; evidence: { items: string[] } } | null {
  const bad = list.filter((s) => s.state.alert);
  if (!bad.length) return null;
  return { type: "source_no_data", severity: "warning", evidence: { items: bad.map((b) => b.source) }, message: `${bad.map((b) => `${b.label}: no data for ${nDays(b.state.days)}`).join(". ")}. The numbers on screen stop there. Reconnect the source in Client setup, then sync.` };
}
