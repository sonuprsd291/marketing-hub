import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, clients, seoIssues } from "./db";
import { getSetting, setSetting } from "./settings";
import { PROPOSABLE, proposeFromIssue, proposeTitleMetaBatch, isTitleMeta } from "./onpage/proposals";
import { advanceChanges, draftsFor } from "./autopilot-advance";

/**
 * "Fix all": every open, fixable Technical SEO issue is queued and worked through by the background worker
 * (every 15 minutes, about a minute of work per client each time) instead of 10 at a time by hand.
 * Results follow the Technical fixes autopilot switches (wait in To approve, auto-approve, or auto go-live).
 */
const key = (clientId: string) => `tech_fix_queue:${clientId}`;
export async function fixQueue(clientId: string): Promise<string[]> { try { const v = JSON.parse((await getSetting(key(clientId))) ?? "[]"); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } }
const saveQueue = (clientId: string, ids: string[]) => setSetting(key(clientId), JSON.stringify([...new Set(ids)]));

/** Queues open fixable issues (optionally one kind) for a client. Returns how many are now waiting. */
export async function queueFixAll(clientId: string, filter?: { source?: string; kind?: string }) {
  const rows = await db.select({ id: seoIssues.id }).from(seoIssues).where(and(eq(seoIssues.clientId, clientId), eq(seoIssues.status, "open"), inArray(seoIssues.kind, filter?.kind ? [filter.kind].filter((k) => PROPOSABLE.includes(k)) : PROPOSABLE), filter?.source ? eq(seoIssues.source, filter.source) : undefined));
  const queue = [...new Set([...(await fixQueue(clientId)), ...rows.map((r) => r.id)])];
  await saveQueue(clientId, queue);
  return queue.length;
}

/** One worker tick: prepares queued fixes until the time budget is used. Titles and descriptions go 8 pages per AI call. */
export async function runFixQueues(budgetMs = 70_000) {
  const started = Date.now();
  const list = await db.select().from(clients).where(eq(clients.active, true));
  let made = 0;
  for (const c of list) {
    let queue = await fixQueue(c.id);
    if (!queue.length) continue;
    const open = new Map((await db.select().from(seoIssues).where(and(inArray(seoIssues.id, queue.slice(0, 500)), eq(seoIssues.status, "open")))).map((i) => [i.id, i]));
    queue = queue.filter((id) => open.has(id));
    while (queue.length && Date.now() - started < budgetMs) {
      const first = open.get(queue[0])!;
      const batch = isTitleMeta(first.kind) ? queue.filter((id) => isTitleMeta(open.get(id)!.kind)).slice(0, 8) : [queue[0]];
      const doneIds = batch;
      try {
        if (isTitleMeta(first.kind)) { const r = await proposeTitleMetaBatch(batch); made += r.made; }
        else made += await proposeFromIssue(first.id);
      } catch { /* one failed issue never blocks the rest; it stays open for a manual look */ }
      // Whatever this step drafted follows the Technical fixes switches.
      await advanceChanges(c, "technical", await draftsFor(c.id, "technical", doneIds)).catch(() => {});
      queue = queue.filter((id) => !doneIds.includes(id));
      await saveQueue(c.id, queue);
    }
    if (Date.now() - started >= budgetMs) break;
  }
  return made;
}
