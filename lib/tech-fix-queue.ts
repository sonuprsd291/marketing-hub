import "server-only";
import { and, count, eq, inArray } from "drizzle-orm";
import { batchWait, FIX_BATCH, nextBatch } from "./fix-batch-rules";
import { db, clients, seoChanges, seoIssues } from "./db";
import { getSetting, setSetting } from "./settings";
import { PROPOSABLE, NOT_AUTO, canPropose, proposeFromIssue, proposeTitleMetaBatch, isTitleMeta } from "./onpage/proposals";
import { advanceChanges, draftsFor } from "./autopilot-advance";
import { plannedPages } from "./planned-removals";
import { removedOnPurpose } from "./planned-removals-rules";
import { targetKeywords } from "./target-keywords";
import { targetsFirst, pageLevel } from "./target-keywords-math";

/**
 * Automatic fixes: one small batch of one problem type at a time (fix-batch-rules), worked through by the background worker
 * every 15 minutes. Results follow the Technical fixes autopilot switches (wait in To approve, auto-approve, or auto go-live).
 */
const key = (clientId: string) => `tech_fix_queue:${clientId}`;
export async function fixQueue(clientId: string): Promise<string[]> { try { const v = JSON.parse((await getSetting(key(clientId))) ?? "[]"); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } }
const saveQueue = (clientId: string, ids: string[]) => setSetting(key(clientId), JSON.stringify([...new Set(ids)]));

/** Website fixes from site problems that nobody has decided on yet. */
const undecided = async (clientId: string) => (await db.select({ n: count() }).from(seoChanges).where(and(eq(seoChanges.clientId, clientId), eq(seoChanges.source, "technical"), eq(seoChanges.status, "draft"))))[0].n;

/** Queues the next batch of open fixable issues (optionally of one kind). Nothing is added while the last batch is unfinished; `wait` says why. */
export async function queueNextFixes(clientId: string, filter?: { source?: string; kind?: string }): Promise<{ added: number; kind: string | null; left: number; wait: string | null }> {
  const wait = batchWait({ queued: (await fixQueue(clientId)).length, undecided: await undecided(clientId) });
  if (wait) return { added: 0, kind: null, left: 0, wait };
  const planned = await plannedPages(clientId);
  const rows = (await db.select({ id: seoIssues.id, kind: seoIssues.kind, detail: seoIssues.detail, url: seoIssues.url, severity: seoIssues.severity }).from(seoIssues).where(and(eq(seoIssues.clientId, clientId), eq(seoIssues.status, "open"), inArray(seoIssues.kind, filter?.kind ? [filter.kind].filter((k) => PROPOSABLE.includes(k)) : PROPOSABLE), filter?.source ? eq(seoIssues.source, filter.source) : undefined))).filter(canPropose).filter((r) => !NOT_AUTO.includes(r.kind) && !removedOnPurpose(r, planned));
  // Pages that rank for main keywords are fixed first, then other target keyword pages.
  const targets = await targetKeywords(clientId), batch = nextBatch(targetsFirst(rows, (r) => pageLevel(r.url, targets)));
  await saveQueue(clientId, batch.map((r) => r.id));
  return { added: batch.length, kind: batch[0]?.kind ?? null, left: batch.length ? rows.filter((r) => r.kind === batch[0].kind).length - batch.length : 0, wait: null };
}

/** One worker tick: prepares queued fixes until the time budget is used. Titles and descriptions go 8 pages per AI call. */
export async function runFixQueues(budgetMs = 70_000) {
  const started = Date.now();
  const list = await db.select().from(clients).where(eq(clients.active, true));
  const waiting: typeof list = [];
  for (const c of list) if ((await fixQueue(c.id)).length) waiting.push(c);
  // Up to 3 clients in parallel, each with the same time budget.
  let made = 0;
  for (let i = 0; i < waiting.length && Date.now() - started < budgetMs; i += 3) {
    const got = await Promise.all(waiting.slice(i, i + 3).map((c) => runClientQueue(c, started, budgetMs)));
    made += got.reduce((a, b) => a + b, 0);
  }
  return made;
}

async function runClientQueue(c: typeof clients.$inferSelect, started: number, budgetMs: number) {
  let made = 0;
  let queue = await fixQueue(c.id);
  const planned = await plannedPages(c.id);
  const open = new Map((await db.select().from(seoIssues).where(and(inArray(seoIssues.id, queue.slice(0, 500)), eq(seoIssues.status, "open")))).filter((i) => !removedOnPurpose(i, planned)).map((i) => [i.id, i]));
  queue = queue.filter((id) => open.has(id));
  // A long queue from before batches were small is cut to one batch; the rest stays open under Site problems.
  if (queue.length > FIX_BATCH) queue = nextBatch(queue.map((id) => open.get(id)!)).map((i) => i.id);
  if (!queue.length) { await saveQueue(c.id, []); return 0; }
  while (queue.length && Date.now() - started < budgetMs) {
    const first = open.get(queue[0])!;
    const batch = isTitleMeta(first.kind) ? queue.filter((id) => isTitleMeta(open.get(id)!.kind)).slice(0, 8) : [queue[0]];
    try {
      if (isTitleMeta(first.kind)) made += (await proposeTitleMetaBatch(batch)).made;
      else made += await proposeFromIssue(first.id);
    } catch { /* one failed issue never blocks the rest; it stays open for a manual look */ }
    // Whatever this step drafted follows the Technical fixes switches.
    await advanceChanges(c, "technical", await draftsFor(c.id, "technical", batch)).catch(() => {});
    queue = queue.filter((id) => !batch.includes(id));
    await saveQueue(c.id, queue);
  }
  return made;
}
