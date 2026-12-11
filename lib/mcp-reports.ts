import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { db, reports, alerts, clients } from "./db";
import { ToolError, resolveClient } from "./mcp-tools";
import { allowChange, type Who } from "./mcp-write";
import { generateReport } from "./jobs/reports";
import { cleanAlertNote } from "./alert-notes";
import { parseKeywords, cleanGroup } from "./rank-math";
import { addKeywords, MAX_KEYWORDS } from "./rank-tracker";
import { refreshVolumes } from "./keyword-data";

/*
 * Client reports, alerts and rank tracking through the Claude connector. Nothing here emails a client:
 * reports are made as drafts (refused for clients whose reports go out automatically) and sending stays in the Hub.
 */

const appLink = (href: string) => `${process.env.APP_URL || ""}${href}`;
const uuid = (id: string, what: string) => { if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ToolError(`That ${what} id is not valid.`); return id; };

/** Reports for a client (or all clients): newest first. With an id, that report's full summary. */
export async function listReports(a: { client?: string; id?: string; limit?: number }) {
  if (a.id) {
    const r = await db.query.reports.findFirst({ where: eq(reports.id, uuid(a.id, "report")) });
    if (!r) throw new ToolError("No report with that id. Get ids from list_reports.");
    const c = await db.query.clients.findFirst({ where: eq(clients.id, r.clientId) });
    return { id: r.id, client: c?.name, type: r.type, period: { start: r.periodStart, end: r.periodEnd }, status: r.status, sentAt: r.sentAt, sentTo: r.sentTo, error: r.error, createdAt: r.createdAt, summary: r.summary ?? "", link: appLink(`/reports/${r.id}`) };
  }
  const c = a.client ? await resolveClient(a.client) : null;
  const rows = await db.select({ id: reports.id, clientId: reports.clientId, type: reports.type, start: reports.periodStart, end: reports.periodEnd, status: reports.status, sentAt: reports.sentAt, sentTo: reports.sentTo, error: reports.error, createdAt: reports.createdAt, summary: reports.summary })
    .from(reports).where(c ? eq(reports.clientId, c.id) : undefined).orderBy(desc(reports.createdAt)).limit(Math.min(Math.max(a.limit ?? 20, 1), 100));
  const names = new Map((await db.select({ id: clients.id, name: clients.name }).from(clients)).map((x) => [x.id, x.name]));
  return rows.map((r) => ({ id: r.id, client: names.get(r.clientId), type: r.type, period: { start: r.start, end: r.end }, status: r.status, sentAt: r.sentAt, sentTo: r.sentTo, error: r.error, createdAt: r.createdAt, summaryStart: (r.summary ?? "").replace(/\s+/g, " ").slice(0, 200), link: appLink(`/reports/${r.id}`) }));
}

/** Make a client report as a draft (data for the last full week or month, plus an AI summary). Never sends it. */
export async function createReport(w: Who, a: { client: string; type?: "weekly" | "monthly" }) {
  await allowChange(w, "drafts", "generate_reports");
  const c = await resolveClient(a.client);
  if (c.autoSendReports) throw new ToolError(`${c.name}'s reports are emailed automatically as soon as they're made, so Claude can't create one. Create it in the Hub (Reports), or turn off automatic sending for this client first.`);
  let r;
  try { r = await generateReport(c.id, a.type ?? "monthly"); }
  catch (e) { throw new ToolError(e instanceof Error ? e.message : "The report could not be made."); }
  if (r.status !== "draft") throw new ToolError("The report was made but is not a draft. Check it in the Hub.");
  return { id: r.id, client: c.name, type: r.type, period: { start: r.periodStart, end: r.periodEnd }, status: r.status, summary: r.summary ?? "", note: "Draft only: review it and send it from the Hub.", link: appLink(`/reports/${r.id}`) };
}

/** Replace the written summary of a report that hasn't been sent. */
export async function updateReportSummary(w: Who, a: { id: string; summary: string }) {
  await allowChange(w, "drafts", "edit_content");
  const r = await db.query.reports.findFirst({ where: eq(reports.id, uuid(a.id, "report")) });
  if (!r) throw new ToolError("No report with that id. Get ids from list_reports.");
  if (r.status === "sent") throw new ToolError("That report has already been sent, so its summary can't change.");
  const summary = a.summary.trim();
  if (!summary) throw new ToolError("The summary is empty.");
  await db.update(reports).set({ summary: summary.slice(0, 20000) }).where(eq(reports.id, r.id));
  return { id: r.id, status: r.status, saved: true, link: appLink(`/reports/${r.id}`) };
}

/** Resolve an alert, or save the reason for it (e.g. "client paused ads for Diwali"), or both. */
export async function resolveAlertTool(w: Who, a: { id: string; reason?: string; resolve?: boolean }) {
  await allowChange(w, "drafts", "edit_content");
  const al = await db.query.alerts.findFirst({ where: eq(alerts.id, uuid(a.id, "alert")) });
  if (!al) throw new ToolError("No alert with that id. Get ids from open_alerts.");
  const resolve = a.resolve ?? true;
  const set = { ...(a.reason !== undefined ? { note: cleanAlertNote(a.reason) } : {}), ...(resolve ? { resolved: true } : {}) };
  if (!Object.keys(set).length) throw new ToolError("Nothing to change: give a reason or resolve: true.");
  await db.update(alerts).set(set).where(and(eq(alerts.id, al.id)));
  return { id: al.id, message: al.message, resolved: resolve || al.resolved, reason: "note" in set ? set.note : al.note };
}

/** Start tracking keywords in the rank tracker (positions from Search Console; search volumes filled in). */
export async function trackKeywordsTool(w: Who, a: { client: string; keywords: string[]; group?: string }) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client);
  const group = cleanGroup(a.group);
  const list = parseKeywords(a.keywords.join("\n")).map((keyword) => ({ keyword, group }));
  if (!list.length) throw new ToolError("Give at least one keyword.");
  const r = await addKeywords(c, list);
  if (r.added) await refreshVolumes(c, list.map((k) => k.keyword)).catch(() => null);
  return { client: c.name, added: r.added, movedToGroup: r.moved, skipped: r.skipped, limit: MAX_KEYWORDS, group,
    note: !r.added ? null : !c.gscSiteUrl ? "Connect Search Console to see positions." : r.syncError ? "Positions will load on the next sync." : "Last 90 days of positions loaded from Search Console.", link: appLink(`/seo/rankings?client=${c.id}`) };
}
