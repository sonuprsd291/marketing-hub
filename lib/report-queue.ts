import "server-only";
import { eq } from "drizzle-orm";
import { db, clients, reports } from "./db";
import { clientOf } from "./client-groups";
import { placeReports } from "./report-queue-rules";

/** Every report without its data, with where it belongs now: the review queue, Sent or Not sent. `ids` null = every client. */
export async function reportPlaces(ids: string[] | null) {
  const rows = await db.select({ id: reports.id, clientId: reports.clientId, type: reports.type, periodStart: reports.periodStart, periodEnd: reports.periodEnd, status: reports.status, createdAt: reports.createdAt, name: clients.name, clientGroup: clients.clientGroup })
    .from(reports).innerJoin(clients, eq(reports.clientId, clients.id));
  const place = placeReports(rows.map((r) => ({ ...r, client: clientOf({ name: r.name, clientGroup: r.clientGroup }) })));
  return rows.filter((r) => !ids || ids.includes(r.clientId)).map((r) => ({ ...r, client: clientOf({ name: r.name, clientGroup: r.clientGroup }), place: place.get(r.id)! })).sort((a, b) => b.periodEnd.localeCompare(a.periodEnd) || b.createdAt.getTime() - a.createdAt.getTime());
}
/** The latest unsent report per client and type: what a person should review and send. */
export const waitingReports = async (ids: string[] | null) => (await reportPlaces(ids)).filter((r) => r.place === "queue");
