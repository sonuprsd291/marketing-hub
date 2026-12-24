/** Hacked-site signals from two daily WordPress snapshots. Pure, no server imports. */
import type { HealthAlert } from "./seo-health-rules";

export type WpSnapshot = {
  at: string;
  published: string[] | null;
  leftPublished: { key: string; link: string; status: string }[] | null;
  admins: { id: number; since: string | null }[] | null;
  plugins: { plugin: string; active: boolean; version: string }[] | null;
};

/** More than this many posts/pages unpublished in a day is not normal editing. */
export const UNPUBLISH_ALERT = 5;
const STATUS: Record<string, string> = { draft: "draft", pending: "pending review", private: "private", trash: "trash" };
const list = (xs: string[], n = 4) => xs.slice(0, n).join(", ") + (xs.length > n ? ` and ${xs.length - n} more` : "");
const path = (u: string) => { try { return new URL(u).pathname; } catch { return u; } };

export const adminMessage = (ids: string[]) => { const one = ids.length === 1, it = one ? "it" : "them"; return `${ids.length} new administrator account${one ? "" : "s"} on the website (user id ${ids.join(", ")}). If nobody on the team added ${it}, remove ${it} and change all admin passwords.`; };
export const pluginMessage = (items: string[]) => { const of = (k: string) => items.filter((i) => i.startsWith(`${k}:`)).map((i) => i.slice(k.length + 1)), added = of("added"), stopped = of("stopped"); return [added.length ? `New plugin${added.length === 1 ? "" : "s"} installed: ${list(added)}.` : "", stopped.length ? `Security plugin switched off: ${list(stopped)}.` : "", "Check that someone on the team did this."].filter(Boolean).join(" "); };

export function securityAlerts(prev: WpSnapshot | null, cur: WpSnapshot): HealthAlert[] {
  const out: HealthAlert[] = [];
  if (prev?.published && cur.published) {
    const now = new Set(cur.published), gone = prev.published.filter((k) => !now.has(k));
    if (gone.length >= UNPUBLISH_ALERT) {
      const known = new Map((cur.leftPublished ?? []).map((x) => [x.key, x]));
      const seen = gone.map((k) => known.get(k)).filter((x): x is NonNullable<typeof x> => !!x);
      const by = Object.entries(seen.reduce<Record<string, number>>((m, x) => ({ ...m, [x.status]: (m[x.status] ?? 0) + 1 }), {})).map(([s, n]) => `${n} to ${STATUS[s] ?? s}`).join(", ");
      out.push({ type: "posts_unpublished", severity: "critical", message: `${gone.length} published posts and pages were taken down since the last check${by ? ` (${by})` : ""}: ${list(seen.map((x) => path(x.link)).filter(Boolean)) || list(gone)}. If nobody on the team did this, the site may be hacked: check WordPress users and plugins, then restore them.`, evidence: { items: gone } });
    }
  }
  if (prev?.admins && cur.admins) {
    const before = new Set(prev.admins.map((a) => a.id)), added = cur.admins.filter((a) => !before.has(a.id));
    if (added.length) out.push({ type: "wp_new_admin", severity: "critical", message: adminMessage(added.map((a) => String(a.id))), evidence: { items: added.map((a) => String(a.id)) } });
  }
  if (prev?.plugins && cur.plugins) {
    const before = new Map(prev.plugins.map((p) => [p.plugin, p])), added = cur.plugins.filter((p) => !before.has(p.plugin));
    const stopped = cur.plugins.filter((p) => !p.active && before.get(p.plugin)?.active && /wordfence|sucuri|ithemes|solid-security|all-in-one-wp-security|malcare|jetpack|limit-login/i.test(p.plugin));
    const slug = (p: { plugin: string }) => p.plugin.split("/")[0], items = [...added.map((p) => `added:${slug(p)}`), ...stopped.map((p) => `stopped:${slug(p)}`)];
    if (items.length) out.push({ type: "wp_plugins_changed", severity: stopped.length ? "critical" : "warning", message: pluginMessage(items), evidence: { items } });
  }
  return out;
}

/** What to keep for tomorrow's comparison: a failed part keeps yesterday's value, so one bad read doesn't raise alerts. */
export function mergeSnapshot(prev: WpSnapshot | null, cur: WpSnapshot): WpSnapshot {
  return { at: cur.at, published: cur.published ?? prev?.published ?? null, leftPublished: cur.leftPublished, admins: cur.admins ?? prev?.admins ?? null, plugins: cur.plugins ?? prev?.plugins ?? null };
}
