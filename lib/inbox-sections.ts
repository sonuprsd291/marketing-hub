import type { ServiceId } from "@/lib/client-services";

export type InboxTab = "website" | "paid-changes" | "reports" | "reviews" | "profile" | "seo-ideas" | "paid-ideas" | "social" | "creators";
/** approve = goes live or gets sent once you say yes; idea = optional suggestion, nothing blocked by it. */
export type InboxSection = { tab: InboxTab; label: string; text: string; href: string; action: string; kind: "approve" | "idea"; service?: ServiceId[] };

/** Everything waiting for a person, in the order it should be worked through. */
export const INBOX_SECTIONS: InboxSection[] = [
  { tab: "website", label: "Website changes & content", text: "SEO fixes, new articles, page refreshes and snippets prepared for the website.", href: "/inbox?tab=website", action: "Review here", kind: "approve", service: ["seo"] },
  { tab: "paid-changes", label: "Ad changes", text: "Budget, keyword and ad changes the paid autopilot prepared for Meta and Google Ads.", href: "/ads/changes", action: "Open Ad changes", kind: "approve", service: ["google_ads", "meta_ads"] },
  { tab: "reports", label: "Client reports", text: "The latest weekly and monthly report of each client, waiting to be reviewed and sent.", href: "/reports", action: "Review here", kind: "approve" },
  { tab: "reviews", label: "Review replies", text: "Replies to Google reviews drafted for the business. They are posted only when someone approves them.", href: "/local?part=reviews#gbp-reviews", action: "Open reviews", kind: "approve", service: ["seo"] },
  { tab: "profile", label: "Google profile", text: "Edits to Google Business Profiles: hours, services, description and links. They reach Google only when someone approves them.", href: "/local?part=profile#waiting", action: "Open profile edits", kind: "approve", service: ["seo"] },
  { tab: "social", label: "Social posts", text: "Drafted posts to approve before they are scheduled.", href: "/social/calendar", action: "Review here", kind: "approve", service: ["social"] },
  { tab: "creators", label: "Creator messages", text: "Messages to Instagram creators. They are sent only when someone approves them.", href: "/social/creators", action: "Open Creators", kind: "approve", service: ["social"] },
];

export const sectionOffered = (s: InboxSection, services: ServiceId[] | null) => !services || !s.service || s.service.some((x) => services.includes(x));
