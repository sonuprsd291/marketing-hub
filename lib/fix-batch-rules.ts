/** Automatic site fixes go in small batches of one problem type, so a person can check each batch. Pure, no server imports. */
export const FIX_BATCH = 10;
const RANK: Record<string, number> = { high: 0, medium: 1, low: 2 };
const worst = (xs: { severity: string }[]) => Math.min(...xs.map((x) => RANK[x.severity] ?? 3));

/** The next batch: the worst problem type, then the biggest one, at most `max` pages. Pages keep the order they come in. */
export function nextBatch<T extends { kind: string; severity: string }>(rows: T[], max = FIX_BATCH): T[] {
  const by = new Map<string, T[]>();
  for (const r of rows) by.set(r.kind, [...(by.get(r.kind) ?? []), r]);
  const [first] = [...by.values()].sort((a, b) => worst(a) - worst(b) || b.length - a.length || a[0].kind.localeCompare(b[0].kind));
  return (first ?? []).slice(0, max);
}
/** Why the next batch has to wait, or null. One batch is prepared and decided before another starts. */
export function batchWait(x: { queued: number; undecided: number }, max = FIX_BATCH): string | null {
  if (x.queued) return `${x.queued} fix${x.queued === 1 ? " is" : "es are"} still being prepared. Start the next batch when they are done.`;
  if (x.undecided >= max) return `${x.undecided} fixes are waiting in Approvals. Approve or reject those first, then start the next batch.`;
  return null;
}
