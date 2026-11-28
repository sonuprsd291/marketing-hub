import "server-only";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db, clients, alerts, seoChanges, type Client, type SeoChange } from "./db";
import { getSetting } from "./settings";
import { autopilotKey, modeName, parseAutopilot, shouldAutoUndo, type AutoJob } from "./seo-autopilot-policy";
import { approveChange, holdChange, rollbackChange } from "./onpage/changes";
import { outcomeWindows } from "./seo-outcome-math";
import { pageStats } from "./seo-outcomes";
import { today } from "./dates";
import { gscQuery } from "./integrations/google";

const BY = "Autopilot";

/**
 * After a weekly job drafts website changes: leave them in To approve (review), approve them and hold for Go live (approve),
 * or send them live now (live). Changes that went live this way are marked so the traffic check can undo them.
 */
export async function advanceChanges(c: Pick<Client, "id">, job: AutoJob, rows: (SeoChange | null | undefined)[]) {
  const mode = modeName(parseAutopilot(await getSetting(autopilotKey(c.id))).modes[job]);
  const out = { review: 0, approved: 0, live: 0, failed: 0 };
  for (const row of rows) {
    if (!row || row.status !== "draft") continue;
    if (mode === "review") { out.review++; continue; }
    try {
      if (mode === "approve") { await holdChange(row.id, BY); out.approved++; continue; }
      const done = await approveChange(row.id, BY);
      await db.update(seoChanges).set({ applied: { ...done.applied, auto: { job, at: new Date().toISOString() } } }).where(eq(seoChanges.id, row.id));
      if (["live", "verified", "queued"].includes(done.status)) out.live++; else out.failed++;
    } catch { out.failed++; }
  }
  return out;
}

/** Drafts for these sources/ids that are still waiting, e.g. the fixes a technical run just wrote. */
export const draftsFor = (clientId: string, source: string, sourceIds: string[]) =>
  sourceIds.length ? db.select().from(seoChanges).where(and(eq(seoChanges.clientId, clientId), eq(seoChanges.source, source), eq(seoChanges.status, "draft"), inArray(seoChanges.sourceId, sourceIds))) : Promise.resolve([] as SeoChange[]);

/**
 * Daily safety net. 14 days after a change went live automatically, compare the page's clicks with the 14 days before.
 * A drop of 30% or more (with 20+ clicks before) rolls the change back and raises an alert. Checked once per change.
 */
export async function autoUndoCheck(limit = 30) {
  const rows = (await db.select().from(seoChanges).where(and(inArray(seoChanges.status, ["live", "verified"]), isNotNull(seoChanges.appliedAt), sql`${seoChanges.applied} ? 'auto'`, sql`not (${seoChanges.applied} ? 'autoCheck')`))).slice(0, limit);
  let undone = 0;
  for (const ch of rows) {
    const w = outcomeWindows(ch.appliedAt!.toISOString(), new Date(), 14);
    if (!w) continue;
    const c = await db.query.clients.findFirst({ where: eq(clients.id, ch.clientId) });
    if (!c?.gscSiteUrl) { await db.update(seoChanges).set({ applied: { ...ch.applied, autoCheck: { at: new Date().toISOString(), result: "no Search Console" } } }).where(eq(seoChanges.id, ch.id)); continue; }
    try {
      const page = ch.field === "redirect" ? ch.after : ch.url;
      const site = async (r: { start: string; end: string }) => (await gscQuery(c.gscSiteUrl!, { startDate: r.start, endDate: r.end, dimensions: [], rowLimit: 1 }))[0]?.clicks ?? 0;
      const [before, after, siteBefore, siteAfter] = await Promise.all([pageStats(c.gscSiteUrl, page, w.before), pageStats(c.gscSiteUrl, page, w.after), site(w.before), site(w.after)]);
      const drop = shouldAutoUndo(before, after, { before: siteBefore, after: siteAfter });
      let result = drop ? "undone" : "kept";
      if (drop) {
        try { await rollbackChange(ch.id); undone++; }
        catch (e) { result = `undo failed: ${e instanceof Error ? e.message.slice(0, 120) : "error"}`; }
        await db.insert(alerts).values({ clientId: c.id, type: `auto_undo:${ch.id.slice(0, 8)}`, severity: "warning", day: today(), message: `${result === "undone" ? "Undid" : "Could not undo"} an automatic ${ch.field} change on ${ch.url}: clicks fell from ${before.clicks} to ${after.clicks} in the 14 days after it went live.${result === "undone" ? "" : " Check History & results."}` }).onConflictDoNothing();
      }
      const fresh = await db.query.seoChanges.findFirst({ where: eq(seoChanges.id, ch.id) });
      await db.update(seoChanges).set({ applied: { ...(fresh?.applied ?? ch.applied), autoCheck: { at: new Date().toISOString(), result, before, after } } }).where(eq(seoChanges.id, ch.id));
    } catch { /* Search Console unavailable: retry tomorrow */ }
  }
  return undone;
}
