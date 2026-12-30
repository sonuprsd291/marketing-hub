import type { ServiceId } from "@/lib/client-services";

export type InboxTab = "website" | "paid-changes" | "reports" | "reviews" | "profile" | "seo-ideas" | "paid-ideas" | "social" | "creators";
/** approve = goes live or gets sent once you say yes; idea = optional suggestion, nothing blocked by it. */
export type InboxSection = { tab: InboxTab; label: string; text: string; href: string; action: string; kind: "approve" | "idea"; service?: ServiceId[] };

/** Everything waiting for a person, in the order it should be worked through. */
export const INBOX_SECTIONS: InboxSection[] = [
  { tab: "website", label: "Website changes", text: "SEO fixes, new articles, page refreshes and snippets prepared for the website.", href: "/inbox?tab=website", action: "Review here", kind: "approve", service: ["seo"] },
  { tab: "paid-changes", label: "Ad changes", text: "Budget, keyword and ad changes the paid autopilot prepared for Meta and Google Ads.", href: "/ads/changes", action: "Open Ad changes", kind: "approve", service: ["google_ads", "meta_ads"] },
  { tab: "reports", label: "Client reports", text: "The latest weekly and monthly report of each client, waiting to be reviewed and sent.", href: "/reports", action: "Review here", kind: "approve" },
  { tab: "reviews", label: "Review replies", text: "Replies to Google reviews drafted for the business. They are posted only when someone approves them.", href: "/local?part=reviews#gbp-reviews", action: "Open reviews", kind: "approve", service: ["seo"] },
  { tab: "profile", label: "Profile edits & posts", text: "Edits, posts and photos for Google Business Profiles. They reach Google only when someone approves them.", href: "/local?part=profile#waiting", action: "Open Google profile", kind: "approve", service: ["seo"] },
  { tab: "social", label: "Social posts", text: "Drafted posts to approve before they are scheduled.", href: "/social/calendar", action: "Review here", kind: "approve", service: ["social"] },
  { tab: "creators", label: "Creator messages", text: "Messages to Instagram creators. They are sent only when someone approves them.", href: "/social/creators", action: "Open Creators", kind: "approve", service: ["social"] },
];

export const sectionOffered = (s: InboxSection, services: ServiceId[] | null) => !services || !s.service || s.service.some((x) => services.includes(x));

/** The Approvals page in five plain categories, in the order they are shown. Every section belongs to exactly one. */
export type ApprovalGroup = { key: "website" | "google" | "social" | "ads" | "reports"; label: string; text: string; tabs: InboxTab[] };
export const APPROVAL_GROUPS: ApprovalGroup[] = [
  { key: "website", label: "Website", text: "Page fixes, titles and new articles", tabs: ["website"] },
  { key: "google", label: "Google profile", text: "Review replies, profile edits and posts", tabs: ["reviews", "profile"] },
  { key: "social", label: "Social media", text: "Posts and creator messages", tabs: ["social", "creators"] },
  { key: "ads", label: "Ads", text: "Budget, keyword and ad changes", tabs: ["paid-changes"] },
  { key: "reports", label: "Reports", text: "Client reports to check and send", tabs: ["reports"] },
];

/** The categories offered to a client, with what waits in each and the section each one opens on: the first with something waiting. */
export function approvalGroups(services: ServiceId[] | null, waiting: (t: InboxTab) => number) {
  return APPROVAL_GROUPS.flatMap((g) => {
    const sections = INBOX_SECTIONS.filter((s) => g.tabs.includes(s.tab) && sectionOffered(s, services)).map((s) => ({ ...s, n: waiting(s.tab) }));
    return sections.length ? [{ ...g, sections, n: sections.reduce((n, s) => n + s.n, 0), open: (sections.find((s) => s.n > 0) ?? sections[0]).tab }] : [];
  });
}
