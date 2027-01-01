import { canSeeSettingsTab, settingsHref, SETTINGS_TABS, type SettingsTab } from "./settings-navigation";

/** One thing a person may look for in Settings. `words` are other names for it. */
export type SettingEntry = { label: string; tab: SettingsTab; hash?: string; words?: string };

export const SETTING_ENTRIES: SettingEntry[] = [
  { label: "Agency name", tab: "general", hash: "settings-agency", words: "branding company" },
  { label: "Alert digest email", tab: "general", hash: "settings-agency", words: "daily address" },
  { label: "Report footer", tab: "general", hash: "settings-agency", words: "branding line" },
  { label: "Invite a teammate", tab: "team", hash: "invite", words: "add user member staff" },
  { label: "Members and access", tab: "team", hash: "members", words: "role permission owner admin editor viewer remove" },
  { label: "Keyword ranking check", tab: "tools", hash: "rankings", words: "position spending limit dataforseo cost" },
  { label: "Google", tab: "connections", hash: "settings-google", words: "search console analytics ga4 ads business profile merchant oauth client" },
  { label: "Meta", tab: "connections", hash: "settings-meta", words: "facebook instagram pages ads token system user" },
  { label: "Creator login", tab: "connections", hash: "settings-creators", words: "influencer facebook messages token" },
  { label: "Bing", tab: "connections", hash: "settings-bing", words: "webmaster api key" },
  { label: "Keyword data", tab: "connections", hash: "settings-keyword-data", words: "search volume dataforseo planner location language" },
  { label: "YouTube", tab: "connections", hash: "settings-youtube", words: "api key trends video" },
  { label: "LinkedIn", tab: "connections", hash: "linkedin", words: "company page" },
  { label: "Claude", tab: "connections", hash: "settings-claude", words: "mcp connector" },
  { label: "Ads write access", tab: "connections", hash: "ads-write", words: "edit permission paid" },
  { label: "Accounts you can use", tab: "connections", hash: "accounts", words: "properties ga4 search console ad pages instagram list" },
  { label: "Email server", tab: "email", hash: "settings-email", words: "smtp password gmail host port from" },
  { label: "AI providers", tab: "ai", hash: "settings-ai", words: "openai gemini claude model api key priority" },
  { label: "AI features", tab: "ai", hash: "settings-ai-features", words: "alert explainer automatic switch" },
  { label: "AI cost and usage", tab: "ai", hash: "ai-usage", words: "billing spend tokens" },
  { label: "Push on this device", tab: "notifications", hash: "settings-push", words: "phone browser" },
  { label: "What to notify you about", tab: "notifications", hash: "settings-push-features", words: "alerts" },
  { label: "Your name", tab: "account", hash: "settings-account", words: "profile email" },
  { label: "Password", tab: "account", hash: "settings-security", words: "change login security" },
  { label: "Sign out other devices", tab: "account", hash: "settings-sessions", words: "sessions logout" },
];

export type SettingHit = { label: string; where: string; href: string };

/** Pages and single settings that match every word, best first: names that start with the search, then names, then other words. */
export function searchSettings(query: string, manager: boolean, max = 8): SettingHit[] {
  const q = query.trim().toLowerCase(), words = q.split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const all = [
    ...SETTINGS_TABS.map((t) => ({ tab: t.id, label: t.label as string, where: "Page", extra: t.description as string, href: settingsHref(t.id) })),
    ...SETTING_ENTRIES.map((e) => ({ tab: e.tab, label: e.label, where: SETTINGS_TABS.find((t) => t.id === e.tab)!.label as string, extra: e.words ?? "", href: `${settingsHref(e.tab)}${e.hash ? `#${e.hash}` : ""}` })),
  ];
  const starts = (text: string, w: string) => text.toLowerCase().split(/[^a-z0-9]+/).some((x) => x.startsWith(w));
  return all.filter((x) => canSeeSettingsTab(x.tab, manager)).flatMap((x) => {
    if (!words.every((w) => starts(`${x.label} ${x.where} ${x.extra}`, w))) return [];
    return [{ hit: { label: x.label, where: x.where, href: x.href }, rank: x.label.toLowerCase().startsWith(q) ? 0 : words.every((w) => starts(x.label, w)) ? 1 : 2 }];
  }).sort((a, b) => a.rank - b.rank).slice(0, max).map((x) => x.hit);
}
