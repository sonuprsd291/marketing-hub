import "server-only";
import { and, eq, inArray, ne } from "drizzle-orm";
import { db, alerts, clients, reports, type Report } from "./db";
import { cleanAlertNote } from "./alert-notes";
import { closeAlerts } from "./alert-store";
import { clientGroupOf } from "./client-group-query";
import { ToolError, resolveClient } from "./mcp-tools";
import { allowChange, by, type Who } from "./mcp-write";
import { reportPlaces } from "./report-queue";
import { placeLabel, type ReportPlace } from "./report-queue-rules";
import { withoutAiNotes } from "./report-plain-rules";

/*
 * Client reports and alerts through the Claude connector. Nothing here emails a client: reports are saved as drafts and
 * sending stays a person's button in the Hub. The team brief and the client's email addresses are never returned.
 */

const link = (href: string) => `${process.env.APP_URL || ""}${href}`;
const uuid = (id: string, from: string) => { if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw new ToolError(`That id is not valid. Get ids from ${from}.`); return id; };
type Row = Pick<Report, "id" | "clientId" | "type" | "periodStart" | "periodEnd" | "status" | "createdAt">;
const line = (r: Row, place: ReportPlace, client: string | undefined) => ({ id: r.id, client: client ?? r.clientId, type: r.type, period: { start: r.periodStart, end: r.periodEnd }, status: placeLabel(place, r.status), createdAt: r.createdAt, link: link(`/reports/${r.id}`) });

async function loadReport(id: string) {
  const r = await db.query.reports.findFirst({ where: eq(reports.id, uuid(id, "list_reports")) });
  const c = r && await db.query.clients.findFirst({ where: eq(clients.id, r.clientId) });
  if (!r || !c) throw new ToolError("Report not found. Get ids from list_reports.");
  return { r, group: await clientGroupOf(c) };
}

/** Client reports, newest first, with the status the Reports page shows. With an id: that report and its full summary. */
export async function listReports(a: { client?: string; id?: string; status?: ReportPlace | "all"; limit?: number }) {
  if (a.id) {
    const { r, group } = await loadReport(a.id), place = (await reportPlaces(group.businesses.map((b) => b.id))).find((x) => x.id === r.id)?.place ?? (r.status === "sent" ? "sent" : "queue");
    return { ...line(r, place, group.name), sentAt: r.sentAt, sentBy: r.sentBy, summary: withoutAiNotes(r.summary ?? "") };
  }
  const group = a.client ? await clientGroupOf(await resolveClient(a.client)) : null;
  const rows = (await reportPlaces(group ? group.businesses.map((b) => b.id) : null)).filter((r) => !a.status || a.status === "all" || r.place === a.status);
  const shown = rows.slice(0, Math.min(Math.max(a.limit ?? 20, 1), 100));
  const sent = new Map(shown.length ? (await db.select({ id: reports.id, sentAt: reports.sentAt, sentBy: reports.sentBy }).from(reports).where(inArray(reports.id, shown.map((r) => r.id)))).map((x) => [x.id, x]) : []);
  return { total: rows.length, reports: shown.map((r) => ({ ...line(r, r.place, r.client), sentAt: sent.get(r.id)?.sentAt ?? null, sentBy: sent.get(r.id)?.sentBy ?? null })), note: "Reports are reviewed and sent by a person in the Hub (Reports)." };
}

/** Makes a report for the last full week or month as a draft. One already made for the same dates is returned instead, unless a new one is asked for. */
export async function createReportTool(w: Who, a: { client: string; type?: "weekly" | "monthly"; replace?: boolean }) {
  await allowChange(w, "drafts", "generate_reports");
  const c = await resolveClient(a.client), group = await clientGroupOf(c), type = a.type ?? "monthly";
  const { generateReport, generateReportOnce } = await import("./jobs/reports");
  const r = a.replace ? await generateReport(c.id, type) : await generateReportOnce(c.id, type);
  if (!r) {
    const last = (await reportPlaces(group.businesses.map((b) => b.id))).find((x) => x.type === type && x.status !== "failed");
    return { created: null, existing: last ? line(last, last.place, group.name) : null, note: "A report for these dates is already there. Read it with list_reports, or ask again with replace to make a fresh one." };
  }
  return { created: "draft report", ...line(r, "queue", group.name), summary: r.summary ?? "", note: "Draft only: nothing was sent. A person reviews and sends it in the Hub." };
}

/** Replaces the client summary of a report that has not been sent. Returns the old text so it can be put back. */
export async function updateReportSummary(w: Who, a: { id: string; summary: string }) {
  await allowChange(w, "drafts", "edit_content");
  const { r, group } = await loadReport(a.id), summary = a.summary.trim();
  if (!summary) throw new ToolError("The summary is empty.");
  if (summary.length > 20000) throw new ToolError("The summary is too long (20,000 characters at most).");
  // Checked again as it is saved: someone may press send in between.
  const [done] = await db.update(reports).set({ summary }).where(and(eq(reports.id, r.id), ne(reports.status, "sent"))).returning({ id: reports.id });
  if (!done) throw new ToolError("This report was already sent, so its summary can't change.");
  return { saved: true, id: r.id, client: group.name, previousSummary: withoutAiNotes(r.summary ?? ""), link: link(`/reports/${r.id}`), note: "Saved on the draft. Nothing was sent." };
}

/** Closes an alert the way the Hub's buttons do (who and why are kept), or only saves the reason for it. */
export async function updateAlert(w: Who, a: { id: string; action: "resolved" | "this_was_us" | "put_away" | "note"; reason?: string }) {
  await allowChange(w, "drafts", "edit_content");
  const al = await db.query.alerts.findFirst({ where: eq(alerts.id, uuid(a.id, "open_alerts")) });
  if (!al) throw new ToolError("Alert not found. Get ids from open_alerts.");
  const note = cleanAlertNote(a.reason);
  if (a.action === "note") {
    if (!note) throw new ToolError("Give the reason to save.");
    await db.update(alerts).set({ note }).where(eq(alerts.id, al.id));
  } else if (a.action === "put_away" && al.severity === "critical") throw new ToolError("A critical alert can't be put away. Fix it, or close it as this_was_us if it was done on purpose.");
  else if (!(await closeAlerts([al], a.action === "this_was_us" ? "ours" : a.action === "put_away" ? "away" : "fixed", by(w), note))) throw new ToolError("This alert is already closed.");
  return {
    id: al.id, alert: al.message, closed: a.action !== "note" || al.resolved, reason: a.action === "put_away" ? al.note : note ?? al.note,
    note: a.action === "note" ? "Reason saved; client reports use it." : a.action === "put_away" ? "Put away. It opens again only if it gets worse, or comes back after it has gone. The reason is kept in the alert's history, not in reports." : a.action === "this_was_us" ? "Closed. The same thing won't raise this alert again until it has gone away once." : "Closed. It opens again if the next daily check still finds the problem.",
  };
}
