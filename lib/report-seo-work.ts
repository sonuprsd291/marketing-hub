/** "SEO work this period" for client reports: fixes that went live, their measured results, site health and Bing. */
import { and, eq, gte, inArray, isNotNull, lt, ne, or, isNull } from "drizzle-orm";
import { db, seoChanges, seoIssues, type Client } from "./db";
import { FIELDS } from "./onpage/fields";
import { parsePlan, textOf } from "./onpage/blocks";
import { healthScore, changeResults } from "./onpage/scores";
import { totalsFor, type Totals } from "./metrics";
import type { Range } from "./dates";

export type SeoWorkItem = { page: string; what: string; before: string; after: string };
export type SeoWork = {
  verified: number; inProgress: number; items: SeoWorkItem[];
  results: { pages: number; compared: number; clicks: number; improved: number; worse: number; unclear: number };
  health: { now: number; before: number; fixed: number; open: number };
  bing?: { cur: Totals; prev: Totals };
};

const path = (u: string) => u.replace(/^https?:\/\/[^/]+/, "") || "/";
const short = (s: string, n = 140) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const startOf = (r: Range) => new Date(`${r.start}T00:00:00Z`);
const endOf = (r: Range) => new Date(`${r.end}T23:59:59Z`);

/** Client-friendly description of one change (no JSON, no code). */
export function describeChange(field: string, before: string, after: string, target: Record<string, string>): Omit<SeoWorkItem, "page"> {
  const plan = field === "content" ? parsePlan(after) : null;
  if (plan) return { what: "Page text improved", before: `${plan.edits.length} section${plan.edits.length === 1 ? "" : "s"} rewritten${plan.insert ? ", 1 new section added" : ""}`, after: short(textOf(plan.edits[0]?.html ?? plan.insert?.items[0]?.html ?? "")) };
  if (field === "content") return { what: "Page text improved", before: "", after: short(after.replace(/<[^>]+>/g, " ")) };
  if (field === "redirect") return { what: "Broken address redirected", before: path(target.from ?? ""), after: path(after) };
  if (field === "schema") return { what: "Structured data added", before: "", after: "Helps Google show richer results" };
  if (field === "noindex") return { what: "Search indexing setting", before: before || "—", after };
  return { what: FIELDS[field as keyof typeof FIELDS]?.label ?? field, before: short(before), after: short(after) };
}

export async function seoWorkFor(c: Client, period: Range, seoCur: Range, seoPrev: Range): Promise<SeoWork> {
  const start = startOf(period), end = endOf(period);
  const [done, moving, measured, openIssues, atStart, fixed, bingCur, bingPrev] = await Promise.all([
    db.select().from(seoChanges).where(and(eq(seoChanges.clientId, c.id), eq(seoChanges.status, "verified"), gte(seoChanges.verifiedAt, start), lt(seoChanges.verifiedAt, end))).orderBy(seoChanges.verifiedAt),
    db.select({ id: seoChanges.id }).from(seoChanges).where(and(eq(seoChanges.clientId, c.id), inArray(seoChanges.status, ["approved", "queued", "live", "manual"]))),
    db.select().from(seoChanges).where(and(eq(seoChanges.clientId, c.id), eq(seoChanges.status, "verified"), isNotNull(seoChanges.verifiedAt), gte(seoChanges.verifiedAt, new Date(start.getTime() - 180 * 86400000)))),
    db.select({ kind: seoIssues.kind, source: seoIssues.source, severity: seoIssues.severity }).from(seoIssues).where(and(eq(seoIssues.clientId, c.id), inArray(seoIssues.status, ["open", "awaiting_approval"]))),
    db.select({ kind: seoIssues.kind, source: seoIssues.source, severity: seoIssues.severity }).from(seoIssues).where(and(eq(seoIssues.clientId, c.id), ne(seoIssues.status, "ignored"), lt(seoIssues.firstSeen, start), or(isNull(seoIssues.resolvedAt), gte(seoIssues.resolvedAt, start)))),
    db.select({ id: seoIssues.id }).from(seoIssues).where(and(eq(seoIssues.clientId, c.id), eq(seoIssues.status, "fixed"), gte(seoIssues.resolvedAt, start), lt(seoIssues.resolvedAt, end))),
    totalsFor(c.id, "bing", seoCur).catch(() => null),
    totalsFor(c.id, "bing", seoPrev).catch(() => null),
  ]);
  const items = done.slice(-12).map((ch) => ({ page: path(ch.url), ...describeChange(ch.field, ch.before, ch.after, ch.target) }));
  const bing = bingCur && (bingCur.clicks || bingCur.impressions) && bingPrev ? { cur: bingCur, prev: bingPrev } : undefined;
  return {
    verified: done.length, inProgress: moving.length, items,
    results: changeResults(measured),
    health: { now: healthScore(openIssues).score, before: healthScore(atStart).score, fixed: fixed.length, open: openIssues.length },
    ...(bing ? { bing } : {}),
  };
}
