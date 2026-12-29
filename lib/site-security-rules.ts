/** Hacked-site signals from two daily WordPress snapshots. Pure, no server imports. */
import type { HealthAlert } from "./seo-health-rules";

/** A post or page that is not published now. WordPress gives a draft the address /?page_id=12, so its slug and title are kept to name it. */
export type OffPage = { key: string; link: string; status: string; slug?: string; title?: string };
export type WpSnapshot = {
  at: string;
  published: string[] | null;
  leftPublished: OffPage[] | null;
  admins: { id: number; since: string | null }[] | null;
  plugins: { plugin: string; active: boolean; version: string }[] | null;
};

/** More than this many posts/pages unpublished in a day is not normal editing. */
export const UNPUBLISH_ALERT = 5;
const STATUS: Record<string, string> = { draft: "draft", pending: "pending review", private: "private", trash: "trash" };
const list = (xs: string[], n = 4) => xs.slice(0, n).join(", ") + (xs.length > n ? ` and ${xs.length - n} more` : "");
const pageName = (p: OffPage) => {
  try { const u = new URL(p.link).pathname; if (u !== "/") return u; } catch { /* no address: use the slug */ }
  const slug = (p.slug ?? "").replace(/__trashed(-\d+)?$/, ""), title = (p.title ?? "").replace(/<[^>]+>/g, "").trim();
  return slug ? `/${slug}/` : title ? `“${title}”` : "";
};
const byKey = (k: string) => k.replace(":", " ");
/** `still` = said again on a later day about pages that are not back yet. */
export function unpublishedMessage(keys: string[], off: OffPage[] | null, still = false): string {
  const known = new Map((off ?? []).map((x) => [x.key, x])), seen = keys.map((k) => known.get(k)).filter((x): x is OffPage => !!x);
  const by = Object.entries(seen.reduce<Record<string, number>>((m, x) => ({ ...m, [x.status]: (m[x.status] ?? 0) + 1 }), {})).map(([s, n]) => `${n} to ${STATUS[s] ?? s}`).join(", ");
  // Pages with a name first, so the few that fit in the message say something.
  const names = keys.map((k) => { const p = known.get(k), name = p ? pageName(p) : ""; return { name: name || byKey(k), named: !!name }; }).sort((a, b) => Number(b.named) - Number(a.named)).map((x) => x.name), one = keys.length === 1;
  return `${keys.length} published ${one ? "post or page" : "posts and pages"} ${one ? "was" : "were"} taken down${still ? ` and ${one ? "is" : "are"} not back` : " since the last check"}${by ? ` (${by})` : ""}: ${list(names)}. If your team did this, press “We removed these on purpose”. If nobody did, the site may be hacked: check WordPress users and plugins, then restore them.`;
}

/** How a taken-down page's old address answers now: sent to another page of the site, gone for good (410), or anything else. */
export type OldAddress = "forwards" | "gone" | "other";
/**
 * A clean-up or a hack? Someone who plans a clean-up redirects the old addresses or answers 410; an attacker or a
 * mistake leaves them broken. Needs an answer for at least half of the pages, nearly all of them tidy. Null = can't tell.
 */
export function plannedCleanUp(keys: string[], off: OffPage[] | null, answer: (slug: string) => OldAddress | undefined): string | null {
  const known = new Map((off ?? []).map((x) => [x.key, x])), n = { forwards: 0, gone: 0, other: 0 };
  for (const k of keys) { const slug = (known.get(k)?.slug ?? "").replace(/__trashed(-\d+)?$/, "").toLowerCase(), a = slug ? answer(slug) : undefined; if (a) n[a]++; }
  const tidy = n.forwards + n.gone;
  if (keys.length < UNPUBLISH_ALERT || tidy * 2 < keys.length || tidy < (tidy + n.other) * 0.9) return null;
  const parts = [n.forwards ? `${n.forwards} now lead to another page of the site` : "", n.gone ? `${n.gone} answer “gone for good” (410)` : ""].filter(Boolean).join(" and ");
  return `${keys.length} posts and pages were taken down, and ${parts}. That looks like a planned clean-up, not a hack. If it was your team, press “We removed these on purpose”. If nobody did this, check WordPress users and plugins.`;
}

export const adminMessage = (ids: string[]) => { const one = ids.length === 1, it = one ? "it" : "them"; return `${ids.length} new administrator account${one ? "" : "s"} on the website (user id ${ids.join(", ")}). If nobody on the team added ${it}, remove ${it} and change all admin passwords.`; };
export const pluginMessage = (items: string[]) => { const of = (k: string) => items.filter((i) => i.startsWith(`${k}:`)).map((i) => i.slice(k.length + 1)), added = of("added"), stopped = of("stopped"); return [added.length ? `New plugin${added.length === 1 ? "" : "s"} installed: ${list(added)}.` : "", stopped.length ? `Security plugin switched off: ${list(stopped)}.` : "", "Check that someone on the team did this."].filter(Boolean).join(" "); };

/** `planned` = keys of posts and pages the team removed on purpose: never a sign of a hack. */
export function securityAlerts(prev: WpSnapshot | null, cur: WpSnapshot, planned: ReadonlySet<string> = new Set()): HealthAlert[] {
  const out: HealthAlert[] = [];
  if (prev?.published && cur.published) {
    const now = new Set(cur.published), gone = prev.published.filter((k) => !now.has(k) && !planned.has(k));
    if (gone.length >= UNPUBLISH_ALERT) {
      out.push({ type: "posts_unpublished", severity: "critical", message: unpublishedMessage(gone, cur.leftPublished), evidence: { items: gone } });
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
