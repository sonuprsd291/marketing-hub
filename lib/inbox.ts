import { and, count, eq, inArray, or, sql } from "drizzle-orm";
import { db, reports, socialPosts, contentIdeas, seoChanges, adChanges } from "@/lib/db";
import { channelCondition } from "@/lib/channel-data";
import { pendingApprovals } from "@/lib/seo-autopilot";
import type { ServiceId } from "@/lib/client-services";

export type InboxTab = "website" | "paid-changes" | "reports" | "seo-ideas" | "paid-ideas" | "social";
export type InboxSection = { tab: InboxTab; label: string; text: string; href: string; action: string; service?: ServiceId[] };

/** Everything waiting for a person, in the order it should be worked through. */
export const INBOX_SECTIONS: InboxSection[] = [
  { tab: "website", label: "Website changes & content", text: "SEO fixes, new articles, page refreshes and snippets prepared for the website.", href: "/seo/approvals", action: "Review here", service: ["seo"] },
  { tab: "paid-changes", label: "Ad account changes", text: "Budget, keyword and ad changes the paid autopilot prepared for Meta and Google Ads.", href: "/ads/changes", action: "Open Paid changes", service: ["google_ads", "meta_ads"] },
  { tab: "reports", label: "Client reports", text: "Weekly and monthly reports waiting to be checked and sent.", href: "/reports", action: "Open reports" },
  { tab: "seo-ideas", label: "SEO ideas", text: "Opportunities the AI found in Search Console. Approve the good ones.", href: "/seo/opportunities", action: "Review ideas", service: ["seo"] },
  { tab: "paid-ideas", label: "Paid ads ideas", text: "Budget, targeting and creative ideas from your ad data.", href: "/ads/opportunities", action: "Review ideas", service: ["google_ads", "meta_ads"] },
  { tab: "social", label: "Social posts & ideas", text: "Drafted posts to approve before they are scheduled, plus new post ideas.", href: "/social/calendar", action: "Open calendar", service: ["social"] },
];

export const sectionOffered = (s: InboxSection, services: ServiceId[] | null) => !services || !s.service || s.service.some((x) => services.includes(x));

type Row = { clientId: string; n: number };
const add = (m: Map<string, number>, rows: Row[]) => { for (const r of rows) m.set(r.clientId, (m.get(r.clientId) ?? 0) + Number(r.n)); return m; };
const total = (m: Map<string, number>, ids: string[] | null) => [...m].reduce((n, [id, v]) => n + (!ids || ids.includes(id) ? v : 0), 0);

/** Counts per inbox tab (and per client, for the menu badge). `ids` null = every client. */
export async function inboxCounts(ids: string[] | null) {
  const scope = ids ? (ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]) : null;
  const [approvals, drafts, adWaiting, rep, seoIdeas, paidIdeas, socialIdeas, posts] = await Promise.all([
    pendingApprovals().then((rows) => rows.map((r) => ({ clientId: r.clientId, n: 1 }))).catch(() => [] as Row[]),
    db.select({ clientId: seoChanges.clientId, n: count() }).from(seoChanges).where(and(or(eq(seoChanges.status, "draft"), and(eq(seoChanges.status, "approved"), sql`${seoChanges.applied} ? 'held'`)), (scope ? inArray(seoChanges.clientId, scope) : undefined))).groupBy(seoChanges.clientId).catch(() => [] as Row[]),
    db.select({ clientId: adChanges.clientId, n: count() }).from(adChanges).where(and(inArray(adChanges.status, ["draft", "approved"]), (scope ? inArray(adChanges.clientId, scope) : undefined))).groupBy(adChanges.clientId).catch(() => [] as Row[]),
    db.select({ clientId: reports.clientId, n: count() }).from(reports).where(and(eq(reports.status, "draft"), (scope ? inArray(reports.clientId, scope) : undefined))).groupBy(reports.clientId),
    db.select({ clientId: contentIdeas.clientId, n: count() }).from(contentIdeas).where(and(channelCondition("seo"), eq(contentIdeas.status, "new"), (scope ? inArray(contentIdeas.clientId, scope) : undefined))).groupBy(contentIdeas.clientId),
    db.select({ clientId: contentIdeas.clientId, n: count() }).from(contentIdeas).where(and(channelCondition("paid"), eq(contentIdeas.status, "new"), (scope ? inArray(contentIdeas.clientId, scope) : undefined))).groupBy(contentIdeas.clientId),
    db.select({ clientId: contentIdeas.clientId, n: count() }).from(contentIdeas).where(and(channelCondition("social"), eq(contentIdeas.status, "new"), (scope ? inArray(contentIdeas.clientId, scope) : undefined))).groupBy(contentIdeas.clientId),
    db.select({ clientId: socialPosts.clientId, n: count() }).from(socialPosts).where(and(eq(socialPosts.status, "draft"), (scope ? inArray(socialPosts.clientId, scope) : undefined))).groupBy(socialPosts.clientId),
  ]);
  const maps: Record<InboxTab, Map<string, number>> = {
    website: add(add(new Map(), approvals), drafts),
    "paid-changes": add(new Map(), adWaiting),
    reports: add(new Map(), rep),
    "seo-ideas": add(new Map(), seoIdeas),
    "paid-ideas": add(new Map(), paidIdeas),
    social: add(add(new Map(), socialIdeas), posts),
  };
  const counts = Object.fromEntries(Object.entries(maps).map(([k, m]) => [k, total(m, ids)])) as Record<InboxTab, number>;
  const perClient = new Map<string, number>();
  for (const m of Object.values(maps)) for (const [id, n] of m) perClient.set(id, (perClient.get(id) ?? 0) + n);
  return { counts, perClient: [...perClient].map(([clientId, n]) => ({ clientId, n })) };
}
