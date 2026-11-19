import "server-only";
import { and, asc, eq, gte } from "drizzle-orm";
import { db, metricsDaily } from "./db";
import { detectImpressionSpike } from "./seo-anomaly";
import { daysAgo } from "./dates";

export async function clientImpressionAnomaly(clientId: string) {
  const rows = await db.select({ date: metricsDaily.date, impressions: metricsDaily.impressions, clicks: metricsDaily.clicks })
    .from(metricsDaily).where(and(eq(metricsDaily.clientId, clientId), eq(metricsDaily.source, "gsc"), gte(metricsDaily.date, daysAgo(60)))).orderBy(asc(metricsDaily.date));
  return detectImpressionSpike(rows);
}
