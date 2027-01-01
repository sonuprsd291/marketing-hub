/** Pure maths for "What works": which posts, formats, days and times beat the account's usual results. */

export type MediaStat = { platform: "facebook" | "instagram"; format: string; caption: string; permalink: string | null; postedAt: Date; views: number | null; reach: number | null; likes: number; comments: number; shares: number | null; saves: number | null; watchTimeMs?: number | null };

export const median = (xs: number[]) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
/** Likes count once, comments twice, shares and saves three times: sends and saves are the strongest signals. */
export const engagement = (p: MediaStat) => p.likes + 2 * p.comments + 3 * (p.shares ?? 0) + 3 * (p.saves ?? 0);
/** Main result: views where Meta gives them, otherwise reach, otherwise engagement. */
export const result = (p: MediaStat) => p.views ?? p.reach ?? engagement(p);

export type Scored = MediaStat & { score: number; times: number };
/** Each post compared with the median of the same platform: 2 = twice the usual result. */
export function scorePosts(posts: MediaStat[]): Scored[] {
  const out: Scored[] = [];
  for (const pl of ["instagram", "facebook"] as const) {
    const list = posts.filter((p) => p.platform === pl);
    const med = median(list.map(result)) || 1;
    for (const p of list) out.push({ ...p, score: result(p), times: Math.round((result(p) / med) * 10) / 10 });
  }
  return out;
}

export type FormatRow = { platform: string; format: string; posts: number; medianResult: number; vsUsual: number; saveShareRate: number | null };
export function formatStats(posts: MediaStat[]): FormatRow[] {
  const scored = scorePosts(posts), groups = new Map<string, Scored[]>();
  for (const p of scored) { const k = `${p.platform}|${p.format}`; groups.set(k, [...(groups.get(k) ?? []), p]); }
  return [...groups].map(([k, list]) => {
    const [platform, format] = k.split("|");
    const withReach = list.filter((p) => (p.reach ?? 0) > 0 && p.saves !== null);
    return { platform, format, posts: list.length, medianResult: Math.round(median(list.map((p) => p.score))), vsUsual: Math.round(median(list.map((p) => p.times)) * 10) / 10,
      saveShareRate: withReach.length ? Math.round(median(withReach.map((p) => ((p.saves ?? 0) + (p.shares ?? 0)) / (p.reach as number) * 1000))) / 10 : null };
  }).sort((a, b) => b.vsUsual - a.vsUsual);
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** Best weekdays and hours (in the given offset, minutes; IST = 330). A slot needs 3+ posts to count. */
export function bestSlots(posts: MediaStat[], offsetMin = 330) {
  const scored = scorePosts(posts), day = new Map<number, number[]>(), hour = new Map<number, number[]>();
  for (const p of scored) {
    const local = new Date(p.postedAt.getTime() + offsetMin * 60000);
    const d = local.getUTCDay(), h = Math.floor(local.getUTCHours() / 3) * 3;
    day.set(d, [...(day.get(d) ?? []), p.times]); hour.set(h, [...(hour.get(h) ?? []), p.times]);
  }
  const rank = <K,>(m: Map<K, number[]>) => [...m].filter(([, v]) => v.length >= 3).map(([k, v]) => ({ k, vs: Math.round(median(v) * 10) / 10, posts: v.length })).sort((a, b) => b.vs - a.vs);
  return {
    days: rank(day).slice(0, 3).map((x) => ({ label: DAYS[x.k], vs: x.vs, posts: x.posts })),
    hours: rank(hour).slice(0, 3).map((x) => ({ label: `${String(x.k).padStart(2, "0")}:00–${String(x.k + 3).padStart(2, "0")}:00`, vs: x.vs, posts: x.posts })),
  };
}

/** First line of a caption: the hook people saw. */
export const hookOf = (caption: string) => caption.split(/\n|(?<=[.!?])\s/)[0]?.trim().slice(0, 140) ?? "";

/** Short text summary for the AI: best and worst posts with their hooks, formats and results. */
export function whatWorksText(posts: MediaStat[], n = 6) {
  const s = scorePosts(posts).filter((p) => p.format !== "story").sort((a, b) => b.times - a.times);
  if (s.length < 4) return "";
  // Meta gives no saves for Facebook, and now and then no figure at all: then it is left out, because 0 would read as a post nobody saved.
  const figures = (p: Scored) => [p.views != null ? `${p.views} views` : p.reach != null ? `${p.reach} reach` : `${engagement(p)} engagement`, p.saves != null && `${p.saves} saves`, p.shares != null && `${p.shares} shares`].filter(Boolean).join(", ");
  const line = (p: Scored) => `- ${p.platform} ${p.format}, ${p.times}× usual (${figures(p)}): “${hookOf(p.caption)}”`;
  const f = formatStats(posts).slice(0, 4).map((r) => `${r.platform} ${r.format}: ${r.vsUsual}× usual over ${r.posts} posts`).join("; ");
  const slots = bestSlots(posts);
  return [`Best posts:`, ...s.slice(0, n).map(line), `Weakest posts:`, ...s.slice(-Math.min(n, 4)).map(line), `Formats: ${f}`,
    slots.days.length ? `Best days: ${slots.days.map((d) => `${d.label} ${d.vs}×`).join(", ")}. Best times (IST): ${slots.hours.map((h) => `${h.label} ${h.vs}×`).join(", ")}` : ""].filter(Boolean).join("\n");
}
