/** Which unsent reports still wait for a person. Pure (no server imports) so scripts/test-report-queue.mjs can import it. */

export type ReportRow = { id: string; /** The client the report is for (a client with several businesses is one). */ client: string; type: string; periodEnd: string; createdAt: Date; status: string };
/** queue = the latest unsent report; not_sent = an older one kept for reference; sent = emailed to the client. */
export type ReportPlace = "queue" | "not_sent" | "sent";

const newer = (a: ReportRow, b: ReportRow) => b.periodEnd.localeCompare(a.periodEnd) || b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id);

/**
 * Per client and type, only the newest report can wait to be sent. Older unsent ones are "Not sent", and so is an unsent
 * report when a newer one already went out. Worked out each time, so nothing is moved or deleted and nothing can go stale.
 */
export function placeReports(rows: ReportRow[]): Map<string, ReportPlace> {
  const groups = new Map<string, ReportRow[]>(), out = new Map<string, ReportPlace>();
  for (const r of rows) { const k = `${r.client.trim().toLowerCase()}|${r.type}`; groups.set(k, [...(groups.get(k) ?? []), r]); }
  for (const list of groups.values()) list.sort(newer).forEach((r, i) => out.set(r.id, r.status === "sent" ? "sent" : i === 0 ? "queue" : "not_sent"));
  return out;
}

/** What the screens call it. A failed send stays in the queue and says so. */
export const placeLabel = (place: ReportPlace, status: string) => place === "sent" ? "Sent" : place === "not_sent" ? "Not sent" : status === "failed" ? "Didn't send" : "Ready to review";
export const placeTone = (place: ReportPlace, status: string) => place === "sent" ? "green" as const : place === "not_sent" ? "gray" as const : status === "failed" ? "red" as const : "amber" as const;

export type ReportTab = ReportPlace;
export const REPORT_TABS: [ReportTab, string][] = [["queue", "To review"], ["sent", "Sent"], ["not_sent", "Older, not sent"]];
/** Old links used the saved status, or "all"; those open the queue. */
export const reportTab = (status: string | undefined): ReportTab => status === "sent" || status === "not_sent" ? status : "queue";

/** The list in short sections: what waits is split into monthly and weekly, everything else by the month it covers, newest first. */
export function reportSections<T extends { type: string; periodEnd: string }>(rows: T[], tab: ReportTab): { key: string; label: string; rows: T[] }[] {
  const out = new Map<string, { key: string; label: string; rows: T[] }>();
  if (tab === "queue") for (const [key, label] of [["monthly", "Monthly reports"], ["weekly", "Weekly reports"]]) out.set(key, { key, label, rows: [] });
  for (const r of rows) {
    const key = tab === "queue" ? (r.type === "monthly" ? "monthly" : "weekly") : r.periodEnd.slice(0, 7);
    const s = out.get(key) ?? { key, label: new Date(`${key}-01T00:00:00Z`).toLocaleString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }), rows: [] };
    s.rows.push(r); out.set(key, s);
  }
  return [...out.values()].filter((s) => s.rows.length);
}

/**
 * A monthly report made before Google had sent the whole month. Newer reports know it (`until`: the last day Google had sent, null when all of them);
 * in older ones it shows in the day they were made, because Google is at least two days behind.
 */
export const madeEarly = (r: { type: string; periodEnd: string; /** Day in India. */ madeOn: string; until?: (string | null | undefined)[] }) =>
  r.type === "monthly" && (r.until?.some((u) => u !== undefined) ? r.until.some(Boolean) : Date.parse(r.madeOn) - Date.parse(r.periodEnd) <= 2 * 86400000);

/** Why a report may not be emailed now, or null. A report is only ever sent because a named person pressed send. */
export function sendBlock(r: { status: string; sentBy?: string | null }, o: { by: string; resend: boolean }): string | null {
  if (!o.by.trim()) return "A report is sent only when a person approves it.";
  if (r.status === "sent" && !o.resend) return `This report was already sent${r.sentBy ? ` by ${r.sentBy}` : ""}. Reload the page to send it again.`;
  return null;
}
