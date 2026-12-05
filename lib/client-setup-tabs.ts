/** Client setup tabs: which tab each section lives on. Pure (no server imports) so scripts/test-client-setup-tabs.mjs can import it. */

export const SETUP_TABS = [
  { id: "profile", label: "Profile" },
  { id: "connections", label: "Connections" },
  { id: "automation", label: "Automation" },
  { id: "delete", label: "Delete client" },
] as const;
export type SetupTab = typeof SETUP_TABS[number]["id"];

/** [section id, menu label, tab]. Section ids are the old #anchors, so every existing link still lands in the right place. */
export const SETUP_SECTIONS: [string, string, SetupTab][] = [
  ["onboarding", "Onboarding form", "profile"],
  ["business", "Business & services", "profile"],
  ["ai-profile", "AI profile", "profile"],
  ["reporting", "Reporting", "profile"],
  ["channels", "Analytics & ads", "connections"],
  ["auto-link", "Auto-link accounts", "connections"],
  ["site-connections", "Website & store", "connections"],
  ["onpage-routes", "SEO publishing", "connections"],
  ["lead-sources", "Leads & listings", "connections"],
  ["automation", "Approval & alerts", "automation"],
  ["alert-thresholds", "Alert thresholds", "automation"],
  ["autopilot", "SEO autopilot", "automation"],
  ["paid-autopilot", "Paid autopilot", "automation"],
  ["paid-limits", "Paid limits", "automation"],
  ["danger", "Delete client", "delete"],
];

/** The tab a #hash opens: a tab id, or the tab that holds that section. Unknown hashes open Profile. */
export function setupTabFor(hash: string): SetupTab {
  const h = hash.replace(/^#/, "");
  const tab = SETUP_TABS.find((t) => t.id === h)?.id ?? SETUP_SECTIONS.find((s) => s[0] === h)?.[2];
  return tab ?? "profile";
}
