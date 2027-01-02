import "server-only";
import { eq } from "drizzle-orm";
import { db, clients, reports, type Client, type Report } from "./db";
import { clientOf } from "./client-groups";
import { madeEarly, placeReports } from "./report-queue-rules";
import { indiaDay, lastMonth } from "./dates";
import { sentDays } from "./search-dates";
import type { ReportData } from "./jobs/reports";

/** Every report without its data, with where it belongs now: the review queue, Sent or Not sent. `ids` null = every client. */
export async function reportPlaces(ids: string[] | null) {
  const rows = await db.select({ id: reports.id, clientId: reports.clientId, type: reports.type, periodStart: reports.periodStart, periodEnd: reports.periodEnd, status: reports.status, createdAt: reports.createdAt, name: clients.name, clientGroup: clients.clientGroup })
    .from(reports).innerJoin(clients, eq(reports.clientId, clients.id));
  const place = placeReports(rows.map((r) => ({ ...r, client: clientOf({ name: r.name, clientGroup: r.clientGroup }) })));
  return rows.filter((r) => !ids || ids.includes(r.clientId)).map((r) => ({ ...r, client: clientOf({ name: r.name, clientGroup: r.clientGroup }), place: place.get(r.id)! })).sort((a, b) => b.periodEnd.localeCompare(a.periodEnd) || b.createdAt.getTime() - a.createdAt.getTime());
}
/** The latest unsent report per client and type: what a person should review and send. */
export const waitingReports = async (ids: string[] | null) => (await reportPlaces(ids)).filter((r) => r.place === "queue");
/** Last month's report was made before Google had sent the whole month, and now it has: worth making again before it is sent. */
export async function completeNow(r: Report, businesses: Client[]): Promise<boolean> {
  const d = r.data as Partial<ReportData>, parts = d.businesses?.length ? d.businesses.map((b) => b.data) : [d], sites = businesses.filter((b) => b.gscSiteUrl);
  if (r.status === "sent" || !sites.length || r.periodStart !== lastMonth().current.start || !madeEarly({ type: r.type, periodEnd: r.periodEnd, madeOn: indiaDay(r.createdAt), until: parts.map((p) => p.seoDates && p.seoDates.until) })) return false;
  const sent = await sentDays(sites.map((b) => b.id), "gsc");
  return sent.size > 0 && [...sent.values()].every((day) => day >= r.periodEnd);
}
