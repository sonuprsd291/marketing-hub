import "server-only";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db, clients, alerts, seoChanges, type Client, type SeoChange } from "./db";
import { getSetting } from "./settings";
import { AUTO_UNDO_DAYS, autopilotKey, modeName, parseAutopilot, shouldAutoUndo, type AutoJob } from "./seo-autopilot-policy";
import { approveChange, AUTOPILOT as BY, holdChange, NewerLive, rollbackChange } from "./onpage/changes";
import { outcomeWindows } from "./seo-outcome-math";
import { changePages, pagesStats, siteTotals } from "./seo-outcomes";
import { today } from "./dates";

/**
 * After a weekly job drafts website changes: leave them in Approvals (review), approve them and hold for Go live (approve),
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
 * Daily safety net. Four weeks after a change went live automatically, compare the page's clicks in days 8-28 with the 3 weeks before.
 * Rolls back only a clear drop: 50+ clicks before, 30% worse than the site's own trend and beyond chance. Checked once per change.
 */
export async function autoUndoCheck(limit = 30) {
  const rows = (await db.select().from(seoChanges).where(and(inArray(seoChanges.status, ["live", "verified"]), isNotNull(seoChanges.appliedAt), sql`${seoChanges.applied} ? 'auto'`, sql`not (${seoChanges.applied} ? 'autoCheck')`))).slice(0, limit);
  let undone = 0;
  for (const ch of rows) {
    const w = outcomeWindows(ch.appliedAt!.toISOString(), new Date(), AUTO_UNDO_DAYS);
    if (!w) continue;
    const c = await db.query.clients.findFirst({ where: eq(clients.id, ch.clientId) });
    if (!c?.gscSiteUrl) { await db.update(seoChanges).set({ applied: { ...ch.applied, autoCheck: { at: new Date().toISOString(), result: "no Search Console" } } }).where(eq(seoChanges.id, ch.id)); continue; }
    try {
      const pages = changePages(ch);
      const [before, after, siteBefore, siteAfter] = await Promise.all([pagesStats(c.gscSiteUrl, pages, w.before), pagesStats(c.gscSiteUrl, pages, w.after), siteTotals(c.gscSiteUrl, w.before), siteTotals(c.gscSiteUrl, w.after)]);
      const drop = shouldAutoUndo(before, after, { before: siteBefore.clicks, after: siteAfter.clicks });
      let result = drop ? "undone" : "kept", why = "";
      if (drop) {
        try { await rollbackChange(ch.id, BY); undone++; }
        catch (e) { why = e instanceof Error ? e.message : "The website refused it."; result = e instanceof NewerLive ? "replaced by a newer change" : `undo failed: ${why.slice(0, 200)}`; }
        // Text that is no longer on the page can't be what costs the clicks now: nothing to undo, nothing to report.
        if (!result.startsWith("replaced")) await db.insert(alerts).values({ clientId: c.id, type: `auto_undo:${ch.id.slice(0, 8)}`, severity: "warning", day: today(), message: `${result === "undone" ? "Undid" : "Could not undo"} an automatic ${ch.field} change on ${ch.url}: clicks fell from ${before.clicks} to ${after.clicks} in the ${AUTO_UNDO_DAYS} days after it went live (counting from a week after), well below the rest of the site.${why && ` ${why}`}` }).onConflictDoNothing();
      }
      const fresh = await db.query.seoChanges.findFirst({ where: eq(seoChanges.id, ch.id) });
      await db.update(seoChanges).set({ applied: { ...(fresh?.applied ?? ch.applied), autoCheck: { at: new Date().toISOString(), result, before, after } } }).where(eq(seoChanges.id, ch.id));
    } catch { /* Search Console unavailable: retry tomorrow */ }
  }
  return undone;
}
