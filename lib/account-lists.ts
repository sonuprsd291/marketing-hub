/** What a connected login can see, ready to show on Settings → Connections → Accounts. */
export type AccountRow = { name: string; id: string; detail: string; warn?: boolean };
export type AccountList = { key: string; label: string; rows: AccountRow[]; error?: string; empty: string };

const LEVEL: Record<string, string> = { siteOwner: "Owner", siteFullUser: "Full access", siteRestrictedUser: "View only", siteUnverifiedUser: "Not verified" };

/** A Search Console property in plain words: the site's name, what kind it is, and what this login may do there. */
export function siteRow(s: { siteUrl: string; permissionLevel: string }): AccountRow {
  const [name, kind] = s.siteUrl.startsWith("sc-domain:") ? [s.siteUrl.slice(10), "Whole domain"]
    : s.siteUrl.startsWith("sc-creator-profile:") ? [s.siteUrl.slice(19), "Social profile"]
    : [s.siteUrl.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, ""), s.siteUrl];
  return { name, id: kind, detail: LEVEL[s.permissionLevel] ?? s.permissionLevel, ...(s.permissionLevel === "siteUnverifiedUser" ? { warn: true } : {}) };
}

/** Every word must be somewhere in the row, so "asus in" finds asusservicecenternearbyme.in. Dashes in IDs don't matter. */
export function filterAccounts(rows: AccountRow[], query: string): AccountRow[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return rows;
  return rows.filter((r) => { const text = `${r.name} ${r.id} ${r.detail}`.toLowerCase(), plain = text.replace(/-/g, ""); return words.every((w) => text.includes(w) || plain.includes(w.replace(/-/g, "") || w)); });
}
