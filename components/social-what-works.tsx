import { recentMedia } from "@/lib/social-media-sync";
import { scorePosts, formatStats, bestSlots, hookOf } from "@/lib/social-insights-math";
import { Card, Empty } from "./ui";
import { SubmitButton } from "./client-widgets";
import { refreshPostResults } from "@/app/(app)/social/insight-actions/actions";
import type { Client } from "@/lib/db";

const F: Record<string, string> = { reel: "Reels", video: "Videos", carousel: "Carousels", image: "Images", text: "Text posts", story: "Stories" };
const num = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("en-IN"));

/** Which of the client's own posts, formats, days and times beat its usual results (last 120 days). */
export async function SocialWhatWorks({ client: c, back }: { client: Client; back: string }) {
  const media = await recentMedia(c.id);
  const fetched = media.reduce<Date | null>((a, m) => (!a || m.fetchedAt > a ? m.fetchedAt : a), null);
  const refresh = <form action={refreshPostResults}><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="back" value={back} /><SubmitButton className="btn btn-sm" pendingText="Reading posts… (up to a minute)">Refresh post results</SubmitButton></form>;
  if (media.length < 4) return <Card id="what-works" title="What works" className="mb-6"><Empty title="Not enough posts yet">Reads the last 50 posts on each account with views, saves and shares. Updates every day; or {refresh}</Empty></Card>;
  const posts = media.map((m) => ({ ...m, platform: m.platform }));
  const scored = scorePosts(posts).filter((p) => p.format !== "story").sort((a, b) => b.times - a.times);
  const formats = formatStats(posts).filter((f) => f.posts >= 2), slots = bestSlots(posts);
  return <Card id="what-works" title="What works" className="mb-6">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-slate-600">{media.length} posts from the last 120 days, each compared with the account’s usual result (views, or reach where Meta gives no views). Updated {fetched ? fetched.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—"}. Weekly ideas use this.</p>{refresh}</div>
    <div className="grid gap-4 lg:grid-cols-3">
      <section className="rounded-lg border border-slate-200 p-3 lg:col-span-2"><h3 className="mb-2 text-sm font-semibold text-slate-900">Top posts</h3>
        <ul className="divide-y divide-slate-100">{scored.slice(0, 6).map((p, i) => <li key={i} className="flex items-start gap-3 py-2 text-sm">
          <span className="w-12 shrink-0 font-semibold tabular-nums text-green-700">{p.times}×</span>
          <span className="min-w-0 flex-1"><span className="block truncate text-slate-800">{hookOf(p.caption) || "(no caption)"}</span><span className="text-xs text-slate-500">{p.platform === "instagram" ? "Instagram" : "Facebook"} · {F[p.format] ?? p.format} · {num(p.views ?? p.reach)} {p.views != null ? "views" : "reach"} · {num(p.saves)} saves · {num(p.shares)} shares · {p.postedAt.toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span></span>
          {p.permalink && <a href={p.permalink} target="_blank" rel="noopener noreferrer" className="link shrink-0 text-xs">Open</a>}
        </li>)}</ul></section>
      <div className="space-y-4">
        <section className="rounded-lg border border-slate-200 p-3"><h3 className="mb-2 text-sm font-semibold text-slate-900">Formats</h3>
          <ul className="space-y-1 text-sm">{formats.map((f) => <li key={`${f.platform}${f.format}`} className="flex justify-between gap-2"><span className="text-slate-700">{f.platform === "instagram" ? "IG" : "FB"} {F[f.format] ?? f.format} <span className="text-xs text-slate-400">({f.posts})</span></span><span className={`tabular-nums ${f.vsUsual >= 1.2 ? "font-semibold text-green-700" : f.vsUsual < 0.8 ? "text-amber-700" : "text-slate-600"}`}>{f.vsUsual}×</span></li>)}</ul></section>
        <section className="rounded-lg border border-slate-200 p-3"><h3 className="mb-2 text-sm font-semibold text-slate-900">Best days and times (IST)</h3>
          {slots.days.length ? <p className="text-sm text-slate-700">{slots.days.map((d) => `${d.label} ${d.vs}×`).join(" · ")}<br />{slots.hours.map((h) => `${h.label} ${h.vs}×`).join(" · ")}</p> : <p className="text-sm text-slate-500">Needs 3+ posts per day to compare.</p>}</section>
      </div>
    </div>
  </Card>;
}
