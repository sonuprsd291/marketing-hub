import type { ReactNode } from "react";
import { ThumbsDown, ThumbsUp, TriangleAlert } from "lucide-react";
import Link from "@/components/client-link";
import type { Client } from "@/lib/db";
import { getLink } from "@/lib/client-integrations";
import { reviewsUnread } from "@/lib/gbp-locations-rules";
import { addLocalCompetitor, complaintToTask, readReviewThemes, removeLocalCompetitor, saveCompetitorFigures } from "@/app/(app)/local/profile-actions/actions";
import { competitorNotes, complaintTask, localSearches, reviewInsights } from "@/lib/local-growth";
import { prettyDate, prettyRange } from "@/lib/dates";
import { num } from "@/lib/format";
import { INSIGHTS } from "@/lib/review-insight-rules";
import { positionText } from "@/lib/seo-number-rules";
import { SubmitButton } from "./client-widgets";
import { BranchBar, Meter, NotLinked, Reveal, dayOf } from "./local-ui";
import { OutArrow } from "./move-arrow";
import { Can } from "./permissions";
import { Badge, Card, Delta, Field } from "./ui";

const path = (u: string) => { const p = u.replace(/^https?:\/\/[^/]+/, "") || "/"; return p === "/" ? "Home page" : p; };
const Page = ({ url }: { url: string }) => <a href={url} target="_blank" rel="noreferrer" className="link break-all">{path(url)}</a>;
type Range = { start: string; end: string };

/** Local → Local searches: "near me" and city searches on Google, how high the site ranks and with which page. */
export async function LocalSearches({ client: c, range, prev, pagesHref }: { client: Client; range: Range; prev: Range; pagesHref: string }) {
  if (!c.gscSiteUrl) return <Card className="mb-6"><p className="text-sm text-slate-600">Connect {c.name}&apos;s Search Console in <Link href={`/clients/${c.id}/edit#channels`} className="link">Client setup</Link> to see the &ldquo;near me&rdquo; and city searches people use.</p></Card>;
  const r = await localSearches(c, range, prev);
  if (!r.fair) return <Card className="mb-6"><p className="text-sm text-slate-600">No Search Console data for these dates{r.lastDay ? `. The latest day is ${prettyDate(r.lastDay)}` : " yet. It loads with the daily update"}.</p></Card>;
  const compared = r.compared ? `${prettyRange(r.fair.cur)}, compared with ${prettyRange(r.fair.prev)}` : `${prettyRange(r.fair.cur)}. Too few days of ${prettyRange(r.fair.prev)} are stored to compare clicks`;
  return <Card title="Near me and city searches" className="mb-6" padded={false}>
    <p className="px-5 py-3 text-xs text-slate-500">{compared}. Website results, not the map. Position 1 is the top.</p>
    {!r.groups.length ? <p className="p-5 text-sm text-slate-600">{r.places ? "No local searches showed the website in these dates." : "No places to look for yet."}</p> : <ul className="divide-y divide-slate-100 border-t border-slate-100">{r.groups.map((g) => <li key={g.place || "near"} className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0"><p className="text-sm font-semibold text-slate-900">{g.place || "Near me"}</p>{g.page && <p className="mt-0.5 text-sm text-slate-600">Ranks with <Page url={g.page} /></p>}</div>
        <dl className="flex gap-6 text-right text-sm">{([["Clicks", num(g.clicks), <Delta key="c" cur={g.clicks} prev={g.prevClicks ?? undefined} />], ["Times shown", num(g.impressions), null], ["Position", positionText(g.position, g.impressions), g.before === null ? null : <Delta key="p" cur={g.position} prev={g.before} places />]] as const).map(([k, v, d]) => <div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd className="font-semibold tabular-nums text-slate-900">{v}</dd>{d && <dd>{d}</dd>}</div>)}</dl>
      </div>
      {(g.better || !g.hasPage) && <p className="mt-3 flex items-start gap-2 text-sm text-amber-800"><TriangleAlert size={16} className="mt-0.5 shrink-0" aria-hidden /><span>{g.better ? <>Google shows a different page than the {g.place} one. Add links to <Page url={g.better} /> from the page that ranks.</> : <>No page for {g.place} yet. <Link href={pagesHref} className="link">Write one</Link></>}</span></p>}
      <Reveal className="mt-3" label={<>{g.total === 1 ? "See the search" : g.total > g.searches.length ? `See the top ${g.searches.length} of ${num(g.total)} searches` : `See ${g.total} searches`}{g.close > 0 && <span className="font-normal text-slate-500"> · {g.close} close to the top 3</span>}</>}>
        <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-sm">
          <thead><tr className="border-b border-slate-200 text-left text-xs text-slate-500"><th scope="col" className="py-2 pr-3 font-medium">Search</th>{["Clicks", "Times shown", "Position"].map((h) => <th key={h} scope="col" className="px-3 py-2 text-right font-medium">{h}</th>)}<th scope="col" className="py-2 pl-3 font-medium">Page that ranks</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{g.searches.map((s) => <tr key={s.query} className="align-top"><th scope="row" className="py-2 pr-3 text-left font-normal text-slate-900">{s.query}</th><td className="px-3 py-2 text-right tabular-nums">{num(s.clicks)}</td><td className="px-3 py-2 text-right tabular-nums">{num(s.impressions)}</td><td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{positionText(s.position, s.impressions)}{s.before !== null && <span className="block"><Delta cur={s.position} prev={s.before} places /></span>}</td><td className="py-2 pl-3">{s.page ? <Page url={s.page} /> : <span className="text-slate-400">—</span>}</td></tr>)}</tbody>
        </table></div>
      </Reveal>
    </li>)}</ul>}
    {(r.unseen.length > 0 || !r.places) && <div className="border-t border-slate-100 p-5 text-sm">{r.unseen.length > 0 && <><p className="font-semibold text-slate-900">Not shown at all for</p><p className="mt-2 flex flex-wrap gap-2">{r.unseen.slice(0, 12).map((x) => <Badge key={x} tone="amber">{x}</Badge>)}{r.unseen.length > 12 && <span className="text-slate-500">and {r.unseen.length - 12} more</span>}</p><p className="mt-3"><Link href={pagesHref} className="link">Write pages for these places</Link></p></>}<p className="mt-3 text-xs text-slate-500">Places come from the linked Google profiles and the areas in <Link href={`/clients/${c.id}/edit`} className="link">Client setup</Link>.</p></div>}
  </Card>;
}

/** Local → What customers say: what they praise and complain about. Read by AI only when someone asks. */
export async function ReviewInsights({ client: c }: { client: Client }) {
  const [r, gbp] = await Promise.all([reviewInsights(c.id), getLink(c.id, "gbp")]), d = r.data;
  if (!d && !gbp?.config.location) return <NotLinked c={c} />;
  const unread = !d && !r.written && reviewsUnread(gbp!);
  if (unread) return <Card className="mb-6"><p className="text-sm text-slate-600">{unread}. <Link href="/local" className="link">See Overview</Link></p></Card>;
  if (!d && r.written < INSIGHTS.min) return <Card className="mb-6"><p className="text-sm text-slate-600">{r.written ? `Only ${num(r.written)} written review${r.written === 1 ? "" : "s"} in the last year. ` : "No written reviews in the last year. "}At least {INSIGHTS.min} are needed to see a pattern. <Link href="/local?part=growth" className="link">Get more reviews</Link></p></Card>;
  const id = <input type="hidden" name="clientId" value={c.id} />;
  const read = <Can permission="edit_content"><form action={readReviewThemes}>{id}<SubmitButton permission="edit_content" className={d ? "btn btn-sm" : "btn-primary btn-sm"} pendingText="Reading, about a minute…">{d ? "Read again" : "Read the reviews with AI"}</SubmitButton></form></Can>;
  if (!d) return <Card id="review-insights" title="Themes in the reviews" className="mb-6 scroll-mt-24" actions={read}><p className="text-sm text-slate-600">See what customers praise and what they complain about, from {num(r.written)} written reviews in the last year.</p></Card>;
  const top = Math.max(1, ...[...d.praise, ...d.complaints].map((t) => t.count));
  return <div id="review-insights" className="scroll-mt-24">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-slate-600">From {num(d.read)} reviews, read on {dayOf(r.at!)}{r.added > 0 && <>. <strong className="text-slate-900">{r.added} new since</strong></>}.</p>{read}</div>
    <div className="mb-6 grid items-start gap-6 lg:grid-cols-2">
      {([["What they like", d.praise, false], ["What they complain about", d.complaints, true]] as const).map(([title, list, bad]) => <Card key={title} title={<span className="inline-flex items-center gap-2">{bad ? <ThumbsDown size={16} className="text-red-600" aria-hidden /> : <ThumbsUp size={16} className="text-emerald-600" aria-hidden />}{title}</span>} padded={false}>
        {!list.length ? <p className="p-5 text-sm text-slate-500">{bad ? "No complaints found." : "No clear pattern yet."}</p> : <ul className="divide-y divide-slate-100">{list.map((t) => <li key={t.theme} className="p-5 text-sm">
          <p className="mb-2 flex items-baseline justify-between gap-3"><span className="font-semibold text-slate-900">{t.theme}</span><span className="shrink-0 text-xs tabular-nums text-slate-500">{t.count} review{t.count === 1 ? "" : "s"}</span></p>
          <Meter done={t.count} of={top} tone={bad ? "amber" : "green"} />
          <p className="mt-2.5 text-slate-600">&ldquo;{t.quote}&rdquo;{t.branch && <span className="text-slate-500"> · Mostly {t.branch}</span>}</p>
          {bad && <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-3">{t.fix && <p className="min-w-0 flex-1 basis-48 text-slate-800">{t.fix}</p>}{r.taskTitles.has(complaintTask(t.theme)) ? <Badge tone="blue">In Tasks</Badge> : <Can permission="edit_content"><form action={complaintToTask}>{id}<input type="hidden" name="theme" value={t.theme} /><SubmitButton permission="edit_content" className="btn btn-sm" pendingText="Adding…">Add to Tasks</SubmitButton></form></Can>}</div>}
        </li>)}</ul>}
      </Card>)}
    </div>
    {d.phrases.length > 0 && <Card title="Words customers use" className="mb-6"><p className="flex flex-wrap gap-2">{d.phrases.map((x) => <Badge key={x}>{x}</Badge>)}</p><p className="mt-3 text-xs text-slate-500">AI drafts of posts, products and pages use what customers like. Kept for {INSIGHTS.keepDays} days.</p></Card>}
  </div>;
}

/** Local → Competitors: up to three competitors per branch, with figures typed in once a month. */
export async function LocalCompetitors({ client: c, location }: { client: Client; location?: string }) {
  const r = await competitorNotes(c.id), b = r.branches.find((x) => x.id === location) ?? r.branches[0];
  if (!b) return <NotLinked c={c} />;
  const ids = <><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="location" value={b.id} /></>, month = new Date(`${r.month}-01T00:00:00Z`).toLocaleString("en-IN", { month: "long", timeZone: "UTC" });
  const mapsLink = (x: { name: string; mapsUrl: string }) => x.mapsUrl || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(x.name)}`;
  const top = Math.max(1, b.own?.n ?? 0, ...b.rows.map((x) => x.gap.now?.reviews ?? 0));
  const line = (key: string, name: ReactNode, rating: number | null, reviews: number | null, note: ReactNode, own = false) => <li key={key} className={`grid items-center gap-x-6 gap-y-2 px-5 py-4 text-sm sm:grid-cols-[minmax(0,1fr)_4rem_minmax(0,16rem)] ${own ? "bg-blue-50/50" : ""}`}>
    <div className="min-w-0"><p className="font-semibold text-slate-900">{name}</p>{note}</div>
    <p className="text-base font-semibold tabular-nums text-slate-900">{rating === null ? "—" : `${rating.toFixed(1)}★`}</p>
    <div><p className="mb-1.5 tabular-nums text-slate-700">{reviews === null ? (own ? "Not read yet" : "Not entered yet") : `${num(reviews)} reviews`}</p><div className="meter bg-slate-200/70!" aria-hidden><div className={own ? "bg-blue-600" : "bg-slate-400"} style={{ width: `${((reviews ?? 0) / top) * 100}%` }} /></div></div></li>;
  const figures = <form key={b.id} action={saveCompetitorFigures}>{ids}<ul className="space-y-3">{b.rows.map((x) => { const now = x.gap.now?.month === r.month ? x.gap.now : null; return <li key={x.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm"><input type="hidden" name="id" value={x.id} /><span className="min-w-0 flex-1 basis-full sm:basis-40"><span className="font-medium text-slate-900">{x.name}</span> <a href={mapsLink(x)} target="_blank" rel="noreferrer" className="link whitespace-nowrap">See on Maps <OutArrow /></a></span><label className="flex items-center gap-2 text-slate-600">Rating<input name={`rating:${x.id}`} inputMode="decimal" defaultValue={now?.rating ?? ""} placeholder={String(x.gap.now?.rating ?? "4.6")} className="input w-20!" /></label><label className="flex items-center gap-2 text-slate-600">Reviews<input name={`reviews:${x.id}`} inputMode="numeric" defaultValue={now?.reviews ?? ""} placeholder={String(x.gap.now?.reviews ?? "320")} className="input w-24!" /></label></li>; })}</ul>
    <small className="field-note">Rating from 1 to 5, and the number of reviews, both as Google Maps shows them.</small>
    <SubmitButton permission="edit_content" className="btn-primary btn-sm mt-4" pendingText="Saving…">Save {month} figures</SubmitButton></form>;
  const add = <form action={addLocalCompetitor} className="grid gap-4 sm:grid-cols-2">{ids}
    <Field label="Business name" hint="Exactly as on Google Maps."><input name="name" required maxLength={120} className="input" /></Field><Field label="Google Maps link (optional)" hint="The link behind Share on Google Maps."><input name="mapsUrl" type="url" className="input" placeholder="https://maps.app.goo.gl/…" /></Field>
    <Field label="Rating" hint="From 1 to 5, as on Google Maps."><input name="rating" inputMode="decimal" className="input" placeholder="4.6" /></Field><Field label="Number of reviews" hint="A whole number, as on Google Maps."><input name="reviews" inputMode="numeric" className="input" placeholder="320" /></Field>
    <div className="sm:col-span-2"><SubmitButton permission="edit_content" className="btn-primary" pendingText="Adding…">Add competitor</SubmitButton></div></form>;
  return <>
    <BranchBar c={c} places={r.branches.map((x) => ({ id: x.id, short: x.short }))} id={b.id} part="competitors" badge={Object.fromEntries(r.branches.map((x) => [x.id, x.due ? x.rows.filter((y) => y.gap.now?.month !== r.month).length : 0]))} />
    {!b.rows.length ? <Card title="Add your first competitor" className="mb-6"><p className="mb-4 text-sm text-slate-600">Follow up to three nearby businesses. Copy their rating and number of reviews from Google Maps once a month, and the Hub shows the gap.</p><Can permission="edit_content">{add}</Can></Card> : <>
      {b.due && <Can permission="edit_content"><section className="approvals"><header><div><h2>Enter {month} figures</h2><p>Copy them from Google Maps. Takes a minute.</p></div></header><div className="p-5">{figures}</div></section></Can>}
      <Card title="Rating and reviews" id="competitors" className="mb-6 scroll-mt-24" padded={false}><ul className="divide-y divide-slate-100">
        {line("own", c.name, b.own?.avg ?? null, b.own?.n ?? null, <p className="text-slate-500">You</p>, true)}
        {b.rows.map((x) => line(x.id, <a href={mapsLink(x)} target="_blank" rel="noreferrer" className="hover:underline">{x.name} <OutArrow /></a>, x.gap.now?.rating ?? null, x.gap.now?.reviews ?? null, <><p className={(x.gap.reviewGap ?? 0) < 0 || (x.gap.ratingGap ?? 0) < 0 ? "text-amber-800" : "text-slate-600"}>{x.gap.reviewGap !== null && "You: "}{x.gap.text}</p>{x.gap.now && <p className="text-xs text-slate-500">{x.gap.gained ? `${x.gap.gained.theirs > 0 ? "+" : ""}${num(x.gap.gained.theirs)} reviews since ${dayOf(x.gap.gained.since)}, ${x.gap.gained.mine === null ? "yours were not read" : `you +${num(x.gap.gained.mine)}`}` : `Entered ${dayOf(x.gap.now.checkedAt)}`}</p>}</>))}
      </ul></Card>
      <Can permission="edit_content"><div className="mb-6 flex flex-wrap items-start gap-2">{!b.full && <Reveal label="Add a competitor"><Card>{add}</Card></Reveal>}{!b.due && <Reveal label={`Correct ${month} figures`}><Card>{figures}</Card></Reveal>}
        <Reveal label="Remove a competitor"><Card><div className="flex flex-wrap gap-2">{b.rows.map((x) => <form key={x.id} action={removeLocalCompetitor}>{ids}<input type="hidden" name="id" value={x.id} /><SubmitButton permission="edit_content" className="btn btn-sm" pendingText="…" confirm={`Remove ${x.name} and its past figures?`}>Remove {x.name}</SubmitButton></form>)}</div></Card></Reveal></div></Can>
    </>}
  </>;
}
