import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db, indexStatus, seoPages, type Client } from "./db";
import { tracked } from "./index-coverage";
import { safeFetch } from "./safe-fetch";
import { saveAudit, workflowRow, type PageAudit } from "./seo-sop";
import { byHost, hiddenLinks, savedHealth, type Fine, type Health, type HealthResult } from "./hack-check-rules";
import { findSpam } from "./spam-check";
import { plainUrl } from "./spam-rules";

const UA = { "user-agent": "DBS-MarketingHub-SEO/1.0 (+https://marketingwithdbs.com)" };
/** Pages with a hidden link that are read again in one check, to see whether it was taken out. */
const AGAIN = 40, AT_ONCE = 5;
type Read = { url: string; hosts: string[]; at: number };

/** Hidden links on every page that was read, from the Hub's own page check and Keyword Review. Pages that had one are read again now. */
async function findHidden(c: Client): Promise<Pick<HealthResult, "hidden" | "pagesRead" | "pagesKnown">> {
  const [crawled, review] = await Promise.all([
    db.select({ url: indexStatus.url, hosts: sql<string[] | null>`${indexStatus.crawl}->'hiddenLinks'`, status: sql<number | null>`(${indexStatus.crawl}->>'status')::int`, at: indexStatus.crawledAt }).from(indexStatus).where(and(eq(indexStatus.clientId, c.id), tracked)),
    db.select({ url: seoPages.url, audit: seoPages.audit }).from(seoPages).where(eq(seoPages.clientId, c.id)),
  ]);
  // The newest reading of a page counts.
  const read = new Map<string, Read>(), known = new Set<string>();
  const note = (url: string, hosts: unknown, at: number) => { const k = plainUrl(url); known.add(k); if (Array.isArray(hosts) && at >= (read.get(k)?.at ?? 0)) read.set(k, { url, hosts: hosts.map(String), at }); };
  for (const r of crawled) if (r.status === null || r.status === 200) note(r.url, r.hosts, r.at?.getTime() ?? 0);
  for (const p of review) if (p.url) { const a = p.audit as PageAudit; note(p.url, a.hidden, a.readAt ? Date.parse(a.readAt) : 0); }
  const had = [...read.values()].filter((p) => p.hosts.length), again = had.slice(0, AGAIN), before = new Map(again.map((p) => [p, p.hosts])), opened = new Set<Read>();
  for (let i = 0; i < again.length; i += AT_ONCE) await Promise.all(again.slice(i, i + AT_ONCE).map(async (p) => {
    const html = await safeFetch(p.url, { headers: UA, signal: AbortSignal.timeout(12_000) }).then((r) => (r.status === 200 ? r.text() : r.status === 404 || r.status === 410 ? "" : null)).catch(() => null);
    if (html !== null) { p.hosts = hiddenLinks(html.slice(0, 2_000_000), p.url); opened.add(p); }
  }));
  // Taken out of a footer, it is gone from every page that has the footer: also from the ones not opened now.
  if (had.length > again.length) for (const host of new Set([...before.values()].flat())) {
    const on = again.filter((p) => before.get(p)!.includes(host));
    if (on.length >= 10 && on.every((p) => opened.has(p) && !p.hosts.includes(host))) for (const p of had.slice(AGAIN)) p.hosts = p.hosts.filter((h) => h !== host);
  }
  return { hidden: byHost([...read.values()]), pagesRead: read.size, pagesKnown: known.size };
}

/** Spam pages and hidden links, one judgement for the alert, the screen, the workflow and the connector. Saves the result; changes nothing on the site. */
export async function healthCheck(c: Client): Promise<Health> {
  const [spam, hidden] = await Promise.all([findSpam(c), findHidden(c)]);
  await saveAudit(c.id, "health", { at: new Date().toISOString(), spam, ...hidden } satisfies HealthResult);
  return savedHealth((await workflowRow(c.id)).audits as Record<string, unknown>)!;
}

/** A person says this page or this link is the client's own, or takes that back. */
export async function markFine(clientId: string, key: string, why: string, by: string, on: boolean) {
  const { audits } = await workflowRow(clientId), rest = ((audits as { healthFine?: Fine[] }).healthFine ?? []).filter((f) => f.key !== key);
  await saveAudit(clientId, "healthFine", on ? [...rest, { key, why: why.slice(0, 500), at: new Date().toISOString(), by: by.slice(0, 60) } satisfies Fine].slice(-500) : rest);
}
