import "server-only";
import { assertPublicUrl } from "../safe-fetch";
import type { FeedLead } from "../crm-attribution-math";

/** DBS Easy Business Suite: the read-only lead feed (GET /api/marketing/leads, admin's personal token). */

export function normalizeSuiteUrl(raw: string): string {
  const u = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
  if (u.protocol !== "https:") throw new Error("Use the https:// address of the Business Suite.");
  return u.origin;
}

export type FeedPage = { currency: string; stages: { name: string; type: string }[]; leads: FeedLead[]; next: string | null };

async function page(base: string, token: string, since: string, after: string | null): Promise<FeedPage> {
  const url = new URL("/api/marketing/leads", base);
  url.searchParams.set("since", since);
  if (after) url.searchParams.set("after", after);
  await assertPublicUrl(url);
  // No redirects: the token must never be sent to another address.
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(30_000) });
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!res.ok) {
    const msg = (data as { error?: string } | null)?.error;
    if (res.status === 404 && !msg) throw new Error("This Business Suite doesn't have the Marketing Hub feed yet. Update it (Settings → Updates) and try again.");
    throw new Error(msg ? `Business Suite: ${msg}` : `Business Suite answered ${res.status}.`);
  }
  if (!data || typeof data !== "object" || !Array.isArray((data as FeedPage).leads)) throw new Error("That address didn't answer like a DBS Business Suite.");
  return data as FeedPage;
}

/** Every lead created on or after `since` (YYYY-MM-DD). Stops at `max` leads. */
export async function suiteLeads(base: string, token: string, since: string, max = 20_000): Promise<{ leads: FeedLead[]; stages: FeedPage["stages"] }> {
  const leads: FeedLead[] = [];
  let after: string | null = null, stages: FeedPage["stages"] = [];
  for (let i = 0; i < 100; i++) {
    const p: FeedPage = await page(base, token, since, after);
    stages = p.stages ?? stages;
    leads.push(...p.leads);
    if (!p.next || leads.length >= max) break;
    after = p.next;
  }
  return { leads, stages };
}

/** Connection test: one page from the last week. */
export async function testSuite(base: string, token: string) {
  const since = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
  const p = await page(base, token, since, null);
  return { stages: p.stages?.length ?? 0, recent: p.leads.length };
}
