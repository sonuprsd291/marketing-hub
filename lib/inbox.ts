import { and, count, eq, inArray, or, sql } from "drizzle-orm";
import { db, reports, socialPosts, contentIdeas, seoChanges, adChanges } from "@/lib/db";
import { channelCondition } from "@/lib/channel-data";
import { pendingApprovals } from "@/lib/seo-autopilot";
import type { ServiceId } from "@/lib/client-services";

export type InboxTab = "website" | "paid-changes" | "reports" | "seo-ideas" | "paid-ideas" | "social";
/** approve = goes live or gets sent once you say yes; idea = optional suggestion, nothing blocked by it. */
export type InboxSection = { tab: InboxTab; label: string; text: string; href: string; action: string; kind: "approve" | "idea"; service?: ServiceId[] };

/** Everything waiting for a person, in the order it should be worked through. */
export const INBOX_SECTIONS: InboxSection[] = [
  { tab: "website", label: "Website changes & content", text: "SEO fixes, new articles, page refreshes and snippets prepared for the website.", href: "/inbox?tab=website", action: "Review here", kind: "approve", service: ["seo"] },
  { tab: "paid-changes", label: "Ad changes", text: "Budget, keyword and ad changes the paid autopilot prepared for Meta and Google Ads.", href: "/ads/changes", action: "Open Ad changes", kind: "approve", service: ["google_ads", "meta_ads"] },
  { tab: "reports", label: "Client reports", text: "Weekly and monthly reports waiting to be checked and sent.", href: "/reports", action: "Review here", kind: "approve" },
  { tab: "seo-ideas", label: "SEO ideas", text: "Opportunities the AI found in Search Console. They are in your SEO to-do list, ranked with everything else.", href: "/seo/queue?kind=idea", action: "Open the to-do list", kind: "idea", service: ["seo"] },
  { tab: "paid-ideas", label: "Ad ideas", text: "Budget, targeting and creative ideas from your ad data.", href: "/ads/opportunities", action: "Review ideas", kind: "idea", service: ["google_ads", "meta_ads"] },
  { tab: "social", label: "Social posts & ideas", text: "Drafted posts to approve before they are scheduled, plus new post ideas.", href: "/social/calendar", action: "Review here", kind: "approve", service: ["social"] },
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
  // Approvals badge: only what goes live or gets sent once someone says yes. Ideas are counted on their own.
  const postsOnly = add(new Map(), posts), ideasOnly = add(new Map(), socialIdeas);
  const sum = (list: Map<string, number>[]) => { const m = new Map<string, number>(); for (const x of list) for (const [id, n] of x) m.set(id, (m.get(id) ?? 0) + n); return [...m].map(([clientId, n]) => ({ clientId, n })); };
  const perClient = sum([maps.website, maps["paid-changes"], maps.reports, postsOnly]);
  const ideasPerClient = sum([maps["seo-ideas"], maps["paid-ideas"], ideasOnly]);
  return { counts, perClient, ideasPerClient, websitePerClient: maps.website, socialPosts: total(postsOnly, ids), socialIdeas: total(ideasOnly, ids) };
}
