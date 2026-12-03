/** Alert reasons the team adds ("we paused the ads on purpose"). Pure: used by reports and tests. */
export type NotedAlert = { message: string; severity: string; note?: string | null };

export const ALERT_NOTE_MAX = 300;

/** Trim, collapse whitespace and cap length; empty means "no reason". */
export function cleanAlertNote(raw: unknown): string | null {
  const s = String(raw ?? "").replace(/\s+/g, " ").trim().slice(0, ALERT_NOTE_MAX);
  return s || null;
}

/** One alert as the report AI sees it: the team's reason, when given, is the explanation. */
export function alertForReport(a: NotedAlert): string {
  return a.note ? `${a.message} — EXPLAINED BY OUR TEAM: ${a.note}` : a.message;
}
