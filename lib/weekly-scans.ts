import "server-only";
import { and, eq, isNotNull } from "drizzle-orm";
import { db, clients, type Client } from "./db";
import { offers } from "./client-services";
import { recordScanTry, scanLogs } from "./scan-log";
import { scanOrder } from "./scan-rules";
import { auditBing, auditGoogle, auditSite, inspectionPages } from "./tech-audit";
import { getBingKey } from "./service-config";
import { getSchedule, indiaNow } from "./tool-schedules";
import { dueSince } from "./tool-schedule-rules";

const clean = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/(access_token|token|apikey|key)=[^&\s]+/gi, "$1=***").slice(0, 160);

/** Website, Google and Bing scan of one client. Read-only: nothing on the website changes. */
export async function scanClient(c: Client): Promise<string[]> {
  const errors: string[] = [];
  await recordScanTry(c.id, null);
  try { await auditSite(c); } catch (e) { const why = clean(e); await recordScanTry(c.id, why); return [why]; }
  if (c.gscSiteUrl) await inspectionPages(c, 20).then((p) => auditGoogle(c, p, 20)).catch((e) => errors.push(`Google: ${clean(e)}`));
  // A site that isn't in the connected Bing account is not a fault.
  if (await getBingKey()) await auditBing(c).catch((e) => { const m = clean(e); if (!/not verified|connect bing/i.test(m)) errors.push(`Bing: ${m}`); });
  return errors;
}

/** Every active SEO client is scanned on the schedule in Settings → Tools & schedules (once a week by default), one client per run of the 15-minute job, never-scanned ones first. */
export async function runWeeklyScans(max = 1): Promise<{ scanned: string[]; errors: string[] }> {
  const plan = await getSchedule("site_scan"), { day, hour } = indiaNow();
  if (!plan.on) return { scanned: [], errors: [] };
  const due = (last: string | null) => dueSince("site_scan", plan, last && indiaNow(new Date(last)).day, day, hour);
  const list = (await db.select().from(clients).where(and(eq(clients.active, true), isNotNull(clients.website)))).filter((c) => c.website && offers(c, "seo"));
  const logs = await scanLogs(list.map((c) => c.id)), scanned: string[] = [], errors: string[] = [];
  for (const { c } of scanOrder(list.map((c) => ({ c, log: logs.get(c.id)! })), new Date(), due).slice(0, max)) {
    try { const e = await scanClient(c); if (e.length) errors.push(...e.map((x) => `${c.name}: ${x}`)); else scanned.push(c.name); }
    catch (e) { errors.push(`${c.name}: ${clean(e)}`); }
  }
  return { scanned, errors };
}
