import type { ReactNode } from "react";
import { Sparkles } from "lucide-react";
import Link from "@/components/client-link";
import type { Client } from "@/lib/db";
import { getLink } from "@/lib/client-integrations";
import QRCode from "qrcode";
import { gbpSummary, gbpWaiting, gbpReviewFlow, clientReviewLink, branchReviewLinks } from "@/lib/gbp";
import { reviewsBehind, reviewsLate, reviewsUnread } from "@/lib/gbp-locations-rules";
import { targetProgress, type ReviewFlow } from "@/lib/review-rules";
import { getSetting } from "@/lib/settings";
import { saveReviewTarget } from "@/app/(app)/local/profile-actions/actions";
import { ReviewAsk } from "./review-ask";
import { num } from "@/lib/format";
import { countCell } from "@/lib/screen-number-rules";
import { prettyDate, prettyRange } from "@/lib/dates";
import { draftReply, postReply, saveReplyDraft, syncClientLink } from "@/app/(app)/clients/link-actions/actions";
import { profilePlaces } from "@/lib/gbp-profile";
import { BranchBar, Meter, NotLinked, Reveal, dayOf } from "./local-ui";
import { Badge, Card, Empty, Stat, Table } from "./ui";
import { SubmitButton } from "./client-widgets";
import { Can } from "./permissions";

const stars = (n: number) => "★".repeat(n) + "☆".repeat(Math.max(0, 5 - n));

/** When newer reviews can be missing (reviewsLate): without this line the page would read as if nobody wrote any. */
const Late = ({ why, className }: { why: string; className: string }) => <p className={`rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 ${className}`}>{why}. <Link href="/local" className="link">See Overview</Link></p>;

type Summary = Awaited<ReturnType<typeof gbpSummary>>;
/** Local → Overview: the live numbers, with the daily chart below them. */
export function GbpNumbers({ client: c, range, s, lastError, unread, here, href, children }: { client: Client; here: string; range: { start: string; end: string }; s: Summary; lastError: string | null; /** Why no review is known yet, from reviewsUnread(). */ unread?: string | null; /** Address of another Local page. */ href: (part: string) => string; children?: ReactNode }) {
  const notLoaded = s.branches.filter((b) => b.error).length;
  // With days of data, none at all is a real 0. Without them it is "no data", and nothing to compare with.
  const has = { now: s.cur.days > 0, before: s.old.days > 0 }, tile = (k: "calls" | "websiteClicks" | "directions") => ({ ...countCell(has, s.cur[k], s.old[k], num), hasData: has.now });
  return <Card title={`How the Google profile is going · ${prettyRange(range)}`} className="mb-6" actions={<div className="flex flex-wrap items-center gap-2">{lastError ? <Badge tone="red">Sync error</Badge> : notLoaded ? <Badge tone="amber">{`${notLoaded} not fully loaded`}</Badge> : null}
    <Can permission="sync_data"><form action={syncClientLink}><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="provider" value="gbp" /><input type="hidden" name="returnTo" value={here} /><SubmitButton permission="sync_data" className="btn btn-sm" pendingText="Updating…">Update now</SubmitButton></form></Can></div>}>
    {lastError && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{lastError}</p>}
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <Stat label="Calls" {...tile("calls")} />
      <Stat label="Directions" {...tile("directions")} />
      <Stat label="Website clicks" {...tile("websiteClicks")} />
      <Stat label="Rating" href={href("growth")} value={s.lifetime.n ? `${(s.lifetime.avg ?? 0).toFixed(1)}★` : "—"} hint={(!s.lifetime.n && unread) || `${num(s.lifetime.n)} review${s.lifetime.n === 1 ? "" : "s"}${s.lifetime.fromGoogle ? "" : " synced"}`} />
    </div>
    <p className="mt-4 text-sm text-slate-600">{has.now ? <>Seen {num(s.cur.views)} times: {num(s.cur.searchViews)} on Google Search, {num(s.cur.mapsViews)} on Maps{s.old.views > 0 && `. It was ${num(s.old.views)} before`}.</> : <>Google has not sent any data for these dates. It publishes these numbers a few days late.{s.old.views > 0 && ` Before, the profile was seen ${num(s.old.views)} times.`}</>}</p>
    {children}
  </Card>;
}

/** Local → Overview: every branch on one line, with how much is wrong on its profile. */
export function GbpBranches({ s, synced, fixes, fixHref }: { s: Summary; /** Was the profile ever read? Without reviews, 0 is only known then. */ synced: boolean; /** Things to fix per Google location; missing = not checked yet. */ fixes: Map<string, number>; fixHref: (location: string) => string }) {
  if (!s.branches.length) return null;
  return <Card title="Your branches" className="branch-table mb-6" padded={false}><Table stack head={["Branch", "Calls", "Directions", "Website clicks", "Rating", "Profile"]} align={["left", "right", "right", "right", "right", "right"]}>{s.branches.map((b) => { const n = fixes.get(b.location); return <tr key={b.location}>
    <td data-label="Branch"><span className="font-medium text-slate-900">{b.mapsUri ? <a href={b.mapsUri} target="_blank" rel="noreferrer" className="hover:underline">{b.label}</a> : b.label}</span>{b.error && <span className="block max-w-md break-words text-xs text-red-700">Not fully loaded: {b.error}</span>}</td>
    {(["calls", "directions", "websiteClicks"] as const).map((k, i) => <td key={k} data-label={["Calls", "Directions", "Website clicks"][i]} className="text-right tabular-nums">{b.cur.days ? num(b.cur[k]) : "—"}{b.old.days > 0 && <span className="ml-1.5 text-xs text-slate-500">was {num(b.old[k])}</span>}</td>)}
    <td data-label="Rating" className="whitespace-nowrap text-right tabular-nums">{b.rating === null ? "—" : `${b.rating.toFixed(1)}★`} <span className="text-xs text-slate-500">({b.reviews || (synced && !b.error) ? num(b.reviews) : "not read"})</span></td>
    <td data-label="Profile" className="text-right">{n === undefined ? <span className="text-slate-500">Not checked</span> : <Link href={fixHref(b.location)} className={n ? "link" : "text-emerald-700 hover:underline"}>{n ? `${n} to fix` : "Good"}</Link>}</td>
  </tr>; })}</Table></Card>;
}

/** Local → Reviews: the ones waiting for a reply (drafted here, posted only on click). */
export async function GbpReviews({ client: c, here }: { client: Client; here: string }) {
  const gbp = await getLink(c.id, "gbp");
  if (!gbp?.config.location) return <NotLinked c={c} />;
  const unread = reviewsUnread(gbp), late = reviewsLate(gbp), waiting = await gbpWaiting(c.id), low = waiting.filter((r) => r.rating <= 3).length, ready = waiting.filter((r) => r.draft).length;
  if (!waiting.length) return <Card className="mb-6">{!unread && late && <Late why={late} className="mb-4" />}<Empty title={unread ?? "Every review has a reply"}>{unread ? <Link href="/local" className="link">See Overview</Link> : <Link href="/local?part=growth" className="link">Get more reviews</Link>}</Empty></Card>;
  return <Card id="gbp-reviews" title={`${waiting.length === 10 ? "10 or more" : waiting.length} ${waiting.length === 1 ? "review" : "reviews"} without a reply`} className="mb-6 scroll-mt-24" padded={false} actions={<>{low > 0 && <Badge tone="red">{`${low} low rating${low === 1 ? "" : "s"}`}</Badge>}{ready > 0 && <Badge tone="blue">{`${ready} ready to post`}</Badge>}</>}>
    {late && <Late why={late} className="mx-5 mt-5" />}
    <ul className="divide-y divide-slate-100">{waiting.map((r) => {
      const ids = <><input type="hidden" name="returnTo" value={here} /><input type="hidden" name="review" value={r.name} /></>, who = r.reviewer ?? "Anonymous";
      const write = <form className="space-y-3">{ids}
        <textarea name="text" rows={4} maxLength={4000} defaultValue={r.draft ?? ""} className="input" placeholder="Thank them, and answer what they said" aria-label={`Reply to ${who}`} /><small className="field-note">Everyone on Google can read it. Up to 4,000 characters.</small>
        {r.draft && r.draftedBy === "ai" && <p className="flex items-center gap-1.5 text-xs text-slate-500"><Sparkles size={13} aria-hidden /> Written by AI. Check names and facts first.</p>}
        <div className="flex flex-wrap gap-2">
          <SubmitButton formAction={postReply} permission="publish_content" className="btn-primary btn-sm" pendingText="Posting…" confirm="Post this reply publicly on Google?">Post reply</SubmitButton>
          <SubmitButton formAction={saveReplyDraft} permission="edit_content" className="btn btn-sm" pendingText="Saving…">Save draft</SubmitButton>
          {r.draft && <SubmitButton formAction={draftReply} permission="edit_content" className="btn btn-sm" pendingText="Writing…">Write again with AI</SubmitButton>}
        </div></form>;
      return <li key={r.name} className="flex gap-4 p-5 text-sm">
        <span className="hidden size-10 shrink-0 place-items-center rounded-full bg-slate-100 font-semibold text-slate-600 sm:grid" aria-hidden>{who.slice(0, 1).toUpperCase()}</span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-baseline gap-x-2"><strong className="text-slate-900">{who}</strong><span className={r.rating <= 3 ? "text-red-600" : "text-amber-500"} aria-label={`${r.rating} stars`}>{stars(r.rating)}</span></p>
          <p className="text-xs text-slate-500">{dayOf(r.createdAt)}{r.branch && ` · ${r.branch.split(" · ").pop()}`}</p>
          <p className="mt-2 whitespace-pre-line break-words leading-relaxed text-slate-800">{r.comment || <span className="text-slate-500">Only stars, no text</span>}</p>
          <div className="mt-3">{r.draft ? <div className="rounded-xl bg-slate-50 p-4"><p className="mb-2 text-xs font-semibold text-slate-600">Reply to check</p>{write}</div>
            : <div className="flex flex-wrap items-start gap-2"><form action={draftReply}>{ids}<SubmitButton permission="edit_content" className="btn-primary btn-sm" pendingText="Writing…"><Sparkles size={14} aria-hidden /> Draft a reply</SubmitButton></form><Reveal label="Write it myself">{write}</Reveal></div>}</div>
        </div></li>; })}</ul>
  </Card>;
}

const FLOW_TONE: Record<ReviewFlow["status"], "green" | "amber" | "red" | "gray"> = { growing: "green", steady: "gray", slowing: "amber", stalled: "red", none: "amber" };
const FLOW_LABEL: Record<ReviewFlow["status"], string> = { growing: "Growing", steady: "Steady", slowing: "Slowing", stalled: "Stalled", none: "No reviews yet" };
const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleString("en-IN", { month: "short", timeZone: "UTC" });

/** Local → Get more reviews: the link, message and poster of one branch, and how steadily reviews arrive. */
export async function ReviewGrowth({ client: c, location }: { client: Client; location?: string }) {
  const [main, gbp, branches, places, saved] = await Promise.all([clientReviewLink(c), getLink(c.id, "gbp"), branchReviewLinks(c.id), profilePlaces(c.id), getSetting(`review_target:${c.id}`)]);
  // Customers should rate the branch they visited, so the link, message, QR code and poster all follow the chosen one.
  const place = places.find((p) => p.id === location) ?? places[0], own = branches.find((b) => b.id === place?.id), link = branches.length ? own?.link ?? null : main.link, business = own ? place.title : main.business;
  const linked = !!gbp?.config.location, toNow = linked ? await gbpReviewFlow(c.id) : null;
  // Without any review it may be that nobody read them. And counted to today, the days after the last full sync would read as reviews that stopped.
  const unread = linked && toNow?.daysSinceLast === null ? reviewsUnread(gbp) : null, late = linked && !unread ? reviewsLate(gbp) : null, behind = late && reviewsBehind(gbp!), flow = unread ? null : behind ? await gbpReviewFlow(c.id, gbp!.lastSyncAt!) : toNow;
  const qrSvg = link ? await QRCode.toString(link, { type: "svg", margin: 1, errorCorrectionLevel: "M" }).catch(() => null) : null;
  const target = Number(saved) || 0, got = flow?.months.at(-1)?.n ?? 0, goal = target && !behind ? targetProgress(got, target, new Date()) : null;
  const last = toNow?.daysSinceLast ?? null, max = Math.max(1, ...(flow?.months.map((m) => m.n) ?? [0]));
  return <div id="gbp-review-growth" className="scroll-mt-24">
    <BranchBar c={c} places={places} id={place?.id ?? ""} part="growth" />
    <Card title="Ask every customer" className="mb-6">
      {link ? <ReviewAsk key={link} link={link} business={business} qrSvg={qrSvg} posterHref={`/api/gbp-poster?client=${c.id}${own ? `&loc=${own.id}` : ""}`} />
        : <p className="text-sm text-slate-600">No review link yet{branches.length ? " for this branch" : ""}. In Google Business Profile, open <strong>Ask for reviews</strong>, copy the link and paste it into <strong>Review link</strong> under Posts → Business details{linked ? "" : <>, or link the profile in <Link href={`/clients/${c.id}/edit#lead-sources`} className="link">Client setup → Leads & listings</Link> and the Hub picks it up</>}.</p>}
    </Card>
    <Card title={`How reviews arrive${places.length > 1 ? " · all branches" : ""}`} className="mb-6" actions={flow && <Badge tone={FLOW_TONE[flow.status]}>{FLOW_LABEL[flow.status]}</Badge>}>
      {late && <Late why={`${late}${behind ? ", so this counts up to that day" : ""}`} className="mb-5" />}
      {unread ? <p className="text-sm text-slate-600">{unread}. <Link href="/local" className="link">See Overview</Link></p> : !flow ? <p className="text-sm text-slate-600">Link the Google Business Profile to see how many reviews arrive each month and get an alert when they stop.</p> : <div className="grid gap-8 lg:grid-cols-[1fr_1fr]">
        <div>
          <p className="text-sm text-slate-800">{flow.message}</p>
          <dl className="mt-4 divide-y divide-slate-100 text-sm">{[[behind ? `30 days to ${prettyDate(behind)}` : "Last 30 days", num(flow.last30)], [behind ? "Last review read" : "Last review", last === null ? "None yet" : last === 0 ? "Today" : `${last} day${last === 1 ? "" : "s"} ago`], ...(flow.typicalGap ? [["Usual gap", `${flow.typicalGap} day${flow.typicalGap === 1 ? "" : "s"}`]] : [])].map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2"><dt className="text-slate-600">{k}</dt><dd className="font-semibold tabular-nums text-slate-900">{v}</dd></div>)}</dl>
          <div className="mt-4 rounded-xl bg-slate-50 p-4">{goal && <><div className="mb-2 flex items-baseline justify-between gap-2 text-sm"><strong className="text-slate-900">{got} of {target} this month</strong><span className={goal.onTrack ? "text-emerald-700" : "text-amber-800"}>{goal.text}</span></div><Meter done={got} of={target} tone={goal.onTrack ? "green" : "amber"} /></>}
            <Can permission="edit_content"><form action={saveReviewTarget} className={`flex flex-wrap items-center gap-2 text-sm${goal ? " mt-3" : ""}`}><input type="hidden" name="clientId" value={c.id} />{place && <input type="hidden" name="location" value={place.id} />}<label htmlFor="review-target" className="text-slate-700">Monthly target</label><input id="review-target" name="target" type="number" min={0} max={1000} defaultValue={target || ""} placeholder={String(Math.max(1, Math.round(flow.last90 / 3)))} className="input w-24!" /><SubmitButton permission="edit_content" className="btn btn-sm" pendingText="Saving…">Save</SubmitButton><small className="field-note is-row">How many new reviews you want each month. Empty means no target.</small></form></Can></div>
        </div>
        <div><p className="text-xs text-slate-500">New reviews per month</p><div className="mt-3 flex h-44 items-end gap-1 sm:gap-1.5" role="img" aria-label={`New reviews per month: ${flow.months.map((m) => `${monthName(m.month)} ${m.n}`).join(", ")}`}>
          {flow.months.map((m) => <div key={m.month} className="flex min-w-0 flex-1 flex-col items-center gap-1">
            <span className="text-xs tabular-nums text-slate-600">{m.n || ""}</span>
            <div className={`w-full rounded-t ${m.n ? "bg-blue-600" : "bg-slate-100"}`} style={{ height: `${Math.max(3, (m.n / max) * 130)}px` }} />
            <span className="text-[10px] text-slate-500 sm:text-[11px]">{monthName(m.month).slice(0, 3)}</span>
          </div>)}
        </div></div>
      </div>}
    </Card>
  </div>;
}
