import Link from "@/components/client-link";
import type { Client } from "@/lib/db";
import { addLocalCompetitor, complaintToTask, readReviewThemes, removeLocalCompetitor, saveCompetitorFigures } from "@/app/(app)/local/profile-actions/actions";
import { competitorNotes, complaintTask, localSearches, reviewInsights } from "@/lib/local-growth";
import { prettyDate, prettyRange } from "@/lib/dates";
import { num } from "@/lib/format";
import { INSIGHTS } from "@/lib/review-insight-rules";
import { SubmitButton } from "./client-widgets";
import { NotLinked } from "./gbp-live";
import { OutArrow } from "./move-arrow";
import { Can } from "./permissions";
import { Badge, Card, Delta, Field } from "./ui";

const more = "cursor-pointer text-sm font-medium text-blue-700";
const path = (u: string) => { const p = u.replace(/^https?:\/\/[^/]+/, "") || "/"; return p === "/" ? "Home page" : p; };
const Page = ({ url }: { url: string }) => <a href={url} target="_blank" rel="noreferrer" className="link break-all">{path(url)}</a>;
/** The day in India, without a time. */
const dayOf = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
type Range = { start: string; end: string };

/** Local → Local searches: "near me" and city searches on Google, how high the site ranks and with which page. */
export async function LocalSearches({ client: c, range, prev, pagesHref }: { client: Client; range: Range; prev: Range; pagesHref: string }) {
  if (!c.gscSiteUrl) return <Card className="mb-6"><p className="text-sm text-slate-600">Connect {c.name}&apos;s Search Console in <Link href={`/clients/${c.id}/edit#channels`} className="link">Client setup</Link> to see the &ldquo;near me&rdquo; and city searches people use.</p></Card>;
  const r = await localSearches(c, range, prev);
  if (!r.fair) return <Card className="mb-6"><p className="text-sm text-slate-600">No Search Console data for these dates{r.lastDay ? `. The latest day is ${prettyDate(r.lastDay)}` : " yet. It loads with the daily update"}.</p></Card>;
  const compared = `${prettyRange(r.fair.cur)}, compared with ${prettyRange(r.fair.prev)}`;
  return <Card title="Near me and city searches" className="mb-6" padded={false}>
    <p className="px-5 pt-4 text-xs text-slate-500">{compared}. Website results only, not the map. Position 1 is the top.</p>
    {!r.groups.length ? <p className="p-5 text-sm text-slate-600">{r.places ? "No local searches showed the website in these dates." : "No places to look for yet."}</p> : <ul className="mt-3 divide-y divide-slate-100 border-t border-slate-100">{r.groups.map((g) => <li key={g.place || "near"} className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0"><p className="text-sm font-semibold text-slate-900">{g.place || "Near me"}</p>{g.page && <p className="mt-0.5 text-sm text-slate-600">Ranks with <Page url={g.page} /></p>}</div>
        <dl className="flex gap-6 text-right text-sm">{([["Clicks", num(g.clicks), <Delta key="c" cur={g.clicks} prev={g.prevClicks} />], ["Times shown", num(g.impressions), null], ["Position", g.position.toFixed(1), g.before === null ? null : <Delta key="p" cur={g.position} prev={g.before} places />]] as const).map(([k, v, d]) => <div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd className="font-semibold tabular-nums text-slate-900">{v}</dd>{d && <dd>{d}</dd>}</div>)}</dl>
      </div>
      {g.better ? <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">Google shows a different page than the {g.place} one. Add links to <Page url={g.better} /> from the page that ranks.</p>
        : !g.hasPage ? <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">No page for {g.place} yet. <Link href={pagesHref} className="link">See branch and city pages</Link></p> : null}
      <details className="mt-3"><summary className={more}>{g.total === 1 ? "See the search" : g.total > g.searches.length ? `See the top ${g.searches.length} of ${num(g.total)} searches` : `See ${g.total} searches`}{g.close > 0 && <span className="font-normal text-slate-500"> · {g.close} close to the top 3</span>}</summary>
        <div className="mt-2 overflow-x-auto"><table className="w-full min-w-[560px] text-sm">
          <thead><tr className="border-b border-slate-200 text-left text-xs text-slate-500"><th scope="col" className="py-2 pr-3 font-medium">Search</th>{["Clicks", "Times shown", "Position"].map((h) => <th key={h} scope="col" className="px-3 py-2 text-right font-medium">{h}</th>)}<th scope="col" className="py-2 pl-3 font-medium">Page that ranks</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{g.searches.map((s) => <tr key={s.query} className="align-top"><th scope="row" className="py-2 pr-3 text-left font-normal text-slate-900">{s.query}</th><td className="px-3 py-2 text-right tabular-nums">{num(s.clicks)}</td><td className="px-3 py-2 text-right tabular-nums">{num(s.impressions)}</td><td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{s.position.toFixed(1)}{s.before !== null && <span className="block"><Delta cur={s.position} prev={s.before} places /></span>}</td><td className="py-2 pl-3">{s.page ? <Page url={s.page} /> : <span className="text-slate-400">—</span>}</td></tr>)}</tbody>
        </table></div>
      </details>
    </li>)}</ul>}
    {(r.unseen.length > 0 || !r.places) && <p className="border-t border-slate-100 p-5 text-sm text-slate-600">{r.unseen.length > 0 && <>Not shown at all for: {r.unseen.slice(0, 12).join(", ")}{r.unseen.length > 12 ? ` and ${r.unseen.length - 12} more` : ""}. </>}Places come from the linked Google profiles and the areas in <Link href={`/clients/${c.id}/edit`} className="link">Client setup</Link>.</p>}
  </Card>;
}

/** Local → What customers say: what they praise and complain about. Read by AI only when someone asks. */
export async function ReviewInsights({ client: c }: { client: Client }) {
  const r = await reviewInsights(c.id), d = r.data;
  if (!d && r.written < INSIGHTS.min) return <Card className="mb-6"><p className="text-sm text-slate-600">{r.written ? `Only ${num(r.written)} written review${r.written === 1 ? "" : "s"} in the last year. ` : "No written reviews in the last year. "}At least {INSIGHTS.min} are needed to see a pattern. <Link href="/local?part=growth" className="link">Get more reviews</Link></p></Card>;
  const id = <input type="hidden" name="clientId" value={c.id} />;
  const read = <Can permission="edit_content"><form action={readReviewThemes}>{id}<SubmitButton permission="edit_content" className={d ? "btn btn-sm" : "btn-primary btn-sm"} pendingText="Reading, about a minute…">{d ? "Read again" : "Read the reviews with AI"}</SubmitButton></form></Can>;
  if (!d) return <Card id="review-insights" title="Themes in the reviews" className="mb-6 scroll-mt-24" actions={read}><p className="text-sm text-slate-600">See what customers praise and what they complain about, from {num(r.written)} written reviews in the last year.</p></Card>;
  return <Card id="review-insights" title="Themes in the reviews" className="mb-6 scroll-mt-24" actions={read}>
    <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
      {([["They like", d.praise, false], ["They complain about", d.complaints, true]] as const).map(([title, list, bad]) => <section key={title}>
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        {!list.length ? <p className="mt-2 text-sm text-slate-500">{bad ? "No complaints found." : "No clear pattern yet."}</p> : <ul className="mt-2 space-y-4">{list.map((t) => <li key={t.theme} className="text-sm">
          <p className="flex flex-wrap items-baseline justify-between gap-2"><span className="font-medium text-slate-900">{t.theme}</span><span className="text-xs text-slate-500">{t.count} review{t.count === 1 ? "" : "s"}</span></p>
          <p className="mt-0.5 text-slate-600">&ldquo;{t.quote}&rdquo;</p>
          {t.branch && <p className="mt-0.5 text-xs text-slate-500">Mostly {t.branch}</p>}
          {bad && <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">{t.fix && <p className="min-w-0 flex-1 basis-56 text-slate-700">Idea: {t.fix}</p>}{r.taskTitles.has(complaintTask(t.theme)) ? <Badge tone="blue">In Tasks</Badge> : <Can permission="edit_content"><form action={complaintToTask}>{id}<input type="hidden" name="theme" value={t.theme} /><SubmitButton permission="edit_content" className="btn btn-sm" pendingText="Adding…">Add to Tasks</SubmitButton></form></Can>}</div>}
        </li>)}</ul>}
      </section>)}
    </div>
    {d.phrases.length > 0 && <p className="mt-5 text-sm text-slate-700"><strong className="font-medium text-slate-900">Words they use:</strong> {d.phrases.join(", ")}</p>}
    <p className="mt-4 text-xs text-slate-500">From {num(d.read)} reviews, read on {dayOf(r.at!)}{r.added > 0 ? `. ${r.added} new since` : ""}. AI drafts of posts, products, descriptions and pages use what customers like to choose topics. Kept for {INSIGHTS.keepDays} days.</p>
  </Card>;
}

/** Local → Competitors: up to three competitors per branch, with figures typed in once a month. */
export async function LocalCompetitors({ client: c }: { client: Client }) {
  const r = await competitorNotes(c.id);
  if (!r.branches.length) return <NotLinked c={c} />;
  const many = r.branches.length > 1, shown = r.branches.filter((b) => b.rows.length), open = r.branches.filter((b) => !b.full), due = shown.some((b) => b.due), id = <input type="hidden" name="clientId" value={c.id} />;
  const mapsLink = (x: { name: string; mapsUrl: string }) => x.mapsUrl || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(x.name)}`;
  return <Card id="competitors" title="You and nearby businesses" className="mb-6 scroll-mt-24" actions={due ? <Badge tone="amber">Update due this month</Badge> : undefined}>
    {!shown.length && <p className="text-sm text-slate-600">Pick up to three nearby competitors and enter their Google rating and review count once a month to see the gap.</p>}
    <div className="space-y-8">{shown.map((b) => <section key={b.id}>
      {many && <h3 className="mb-2 text-sm font-semibold text-slate-900">{b.label}</h3>}
      <div className="overflow-x-auto"><table className="w-full min-w-[430px] text-sm">
        <thead><tr className="border-b border-slate-200 text-left text-xs text-slate-500"><th scope="col" className="py-2 pr-3 font-medium">Business</th>{["Rating", "Reviews", "New reviews"].map((h) => <th key={h} scope="col" className="px-3 py-2 text-right font-medium">{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-slate-100">
          <tr className="bg-blue-50/50"><th scope="row" className="py-2.5 pr-3 text-left font-semibold text-slate-900">{c.name}</th><td className="px-3 text-right tabular-nums">{b.own ? `${b.own.avg.toFixed(1)}★` : "—"}</td><td className="px-3 text-right tabular-nums">{b.own ? num(b.own.n) : "—"}</td><td /></tr>
          {b.rows.map((x) => <tr key={x.id} className="align-top"><th scope="row" className="py-2.5 pr-3 text-left font-medium"><a href={mapsLink(x)} target="_blank" rel="noreferrer" className="link">{x.name} <OutArrow /></a><span className={`block text-xs font-normal ${(x.gap.reviewGap ?? 0) < 0 || (x.gap.ratingGap ?? 0) < 0 ? "text-amber-800" : "text-slate-600"}`}>{x.gap.reviewGap !== null && "You: "}{x.gap.text}</span>{x.gap.now && <span className="block text-xs font-normal text-slate-500">Entered {dayOf(x.gap.now.checkedAt)}</span>}</th>
            <td className="px-3 py-2.5 text-right tabular-nums">{x.gap.now ? `${x.gap.now.rating.toFixed(1)}★` : "—"}</td><td className="px-3 py-2.5 text-right tabular-nums">{x.gap.now ? num(x.gap.now.reviews) : "—"}</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{x.gap.gained ? <>{x.gap.gained.theirs > 0 ? "+" : ""}{num(x.gap.gained.theirs)}<span className="block text-xs text-slate-500">you +{num(x.gap.gained.mine)} since {dayOf(x.gap.gained.since)}</span></> : "—"}</td></tr>)}
        </tbody></table></div>
      <Can permission="edit_content"><details className="mt-3" open={b.due}><summary className={more}>Enter this month&apos;s figures</summary>
        <form action={saveCompetitorFigures} className="mt-3 space-y-3">{id}
          <p className="text-xs text-slate-500">Open each one on Google Maps and copy its rating and number of reviews.</p>
          {b.rows.map((x) => { const now = x.gap.now?.month === r.month ? x.gap.now : null; return <div key={x.id} className="flex flex-wrap items-center gap-2 text-sm"><input type="hidden" name="id" value={x.id} /><span className="min-w-0 flex-1 basis-full break-words sm:basis-40">{x.name}</span><input name={`rating:${x.id}`} inputMode="decimal" defaultValue={now?.rating ?? ""} placeholder="4.6" className="input w-20!" aria-label={`Rating of ${x.name}`} /><input name={`reviews:${x.id}`} inputMode="numeric" defaultValue={now?.reviews ?? ""} placeholder="Reviews" className="input w-28!" aria-label={`Number of reviews of ${x.name}`} /></div>; })}
          <SubmitButton permission="edit_content" className="btn-primary btn-sm" pendingText="Saving…">Save figures</SubmitButton></form>
        <details className="mt-4"><summary className="cursor-pointer text-sm text-slate-600">Remove a competitor</summary><div className="mt-2 flex flex-wrap gap-2">{b.rows.map((x) => <form key={x.id} action={removeLocalCompetitor}>{id}<input type="hidden" name="id" value={x.id} /><SubmitButton permission="edit_content" className="btn btn-sm" pendingText="…" confirm={`Remove ${x.name} and its past figures?`}>Remove {x.name}</SubmitButton></form>)}</div></details>
      </details></Can>
    </section>)}</div>
    {open.length > 0 && <Can permission="edit_content"><details className="mt-4" open={!shown.length}><summary className={more}>Add a competitor</summary>
      <form action={addLocalCompetitor} className="mt-3 grid gap-3 sm:grid-cols-2">{id}
        {many ? <Field label="Location"><select name="location" className="input">{open.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></Field> : <input type="hidden" name="location" value={open[0].id} />}
        <Field label="Business name"><input name="name" required maxLength={120} className="input" /></Field>
        <Field label="Google Maps link (optional)"><input name="mapsUrl" type="url" className="input" placeholder="https://maps.app.goo.gl/…" /></Field>
        <div className="grid grid-cols-2 gap-3"><Field label="Rating"><input name="rating" inputMode="decimal" className="input" placeholder="4.6" /></Field><Field label="Reviews"><input name="reviews" inputMode="numeric" className="input" placeholder="320" /></Field></div>
        <div className="sm:col-span-2"><SubmitButton permission="edit_content" className="btn-primary btn-sm" pendingText="Adding…">Add competitor</SubmitButton></div></form></details></Can>}
  </Card>;
}
