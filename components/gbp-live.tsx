import { OutArrow } from "./move-arrow";
import Link from "@/components/client-link";
import type { Client } from "@/lib/db";
import { getLink } from "@/lib/client-integrations";
import QRCode from "qrcode";
import { gbpSummary, gbpReviewFlow, clientReviewLink, branchReviewLinks } from "@/lib/gbp";
import type { ReviewFlow } from "@/lib/review-rules";
import { ReviewAsk } from "./review-ask";
import { CopyText } from "./channel-tools";
import { num } from "@/lib/format";
import { prettyDate, prettyRange } from "@/lib/dates";
import { draftReply, postReply, saveReplyDraft } from "@/app/(app)/clients/link-actions/actions";
import { Card, Stat, Badge } from "./ui";
import { SubmitButton } from "./client-widgets";

const stars = (n: number) => "★".repeat(n) + "☆".repeat(Math.max(0, 5 - n));

/** SEO → Google Business Profile: live numbers and reviews waiting for a reply (drafted here, posted only on click). */
export async function GbpLive({ client: c, range, prev, here }: { client: Client; range: { start: string; end: string }; prev: { start: string; end: string }; here: string }) {
  const link = await getLink(c.id, "gbp");
  if (!link?.config.location) return (
    <div className="mb-6 rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
      <strong>See calls, directions and reviews here, and reply from the Hub.</strong> Link {c.name}&apos;s Google Business Profile in{" "}
      <Link href={`/clients/${c.id}/edit#lead-sources`} className="link">Client setup → Leads & listings</Link>.
    </div>
  );
  const s = await gbpSummary(c.id, range, prev), notLoaded = s.branches.filter((b) => b.error).length;
  const back = <input type="hidden" name="returnTo" value={here} />;
  return <>
    <Card title={`${s.branches.length ? `${s.branches.length} locations together` : link.config.title} · ${prettyRange(range)}`} className="mb-6" actions={<div className="flex items-center gap-2">{link.lastError ? <Badge tone="red">Sync error</Badge> : notLoaded ? <Badge tone="amber">{`${notLoaded} not fully loaded`}</Badge> : <Badge tone="green">Live</Badge>}{!s.branches.length && link.config.mapsUri && <a href={link.config.mapsUri} target="_blank" rel="noreferrer" className="link text-xs">Maps <OutArrow /></a>}</div>}>
      {link.lastError && <p className="mb-3 rounded bg-red-50 px-2 py-1 text-xs text-red-700">{link.lastError}</p>}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Stat label="Calls" value={num(s.cur.calls)} cur={s.cur.calls} prev={s.old.calls} />
        <Stat label="Website clicks" value={num(s.cur.websiteClicks)} cur={s.cur.websiteClicks} prev={s.old.websiteClicks} />
        <Stat label="Directions" value={num(s.cur.directions)} cur={s.cur.directions} prev={s.old.directions} />
        <Stat label="Profile views" value={num(s.cur.views)} cur={s.cur.views} prev={s.old.views} hint={`${num(s.cur.searchViews)} Search · ${num(s.cur.mapsViews)} Maps`} />
        <Stat label="Rating on Google" value={s.lifetime.n ? `${(s.lifetime.avg ?? 0).toFixed(1)}★` : "—"} hint={`${num(s.lifetime.n)} reviews in all${s.lifetime.fromGoogle ? "" : " (synced)"} · ${num(s.flow.last90)} in the last 90 days`} />
      </div>
      <p className="mt-3 text-xs text-slate-500">Google publishes these 2–3 days late. Synced daily{link.lastSyncAt ? `, last ${prettyDate(link.lastSyncAt.toISOString())}` : ""}.</p>
    </Card>

    {s.branches.length > 0 && <Card title="Each location" className="mb-6" padded={false}>
      <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-sm">
        <thead><tr className="border-b border-slate-200 text-left text-xs text-slate-500"><th scope="col" className="px-5 py-2 font-medium">Location</th>{["Calls", "Website clicks", "Directions", "Profile views", "Rating"].map((h) => <th key={h} scope="col" className="px-3 py-2 text-right font-medium last:pr-5">{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-slate-100">{s.branches.map((b, i) => <tr key={b.location} className="align-top">
          <th scope="row" className="px-5 py-3 text-left font-medium text-slate-900">{b.mapsUri ? <a href={b.mapsUri} target="_blank" rel="noreferrer" className="hover:underline">{b.label}</a> : b.label}{i === 0 && <span className="ml-2"><Badge tone="blue">Main</Badge></span>}{b.error && <p className="mt-1 max-w-md break-words text-xs font-normal text-red-700">Not fully loaded: {b.error}</p>}</th>
          {(["calls", "websiteClicks", "directions", "views"] as const).map((k) => <td key={k} className="px-3 py-3 text-right tabular-nums">{b.cur.days ? num(b.cur[k]) : "—"}{b.cur.days > 0 && <span className="block text-xs text-slate-500">was {num(b.old[k])}</span>}</td>)}
          <td className="px-3 py-3 pr-5 text-right tabular-nums">{b.rating === null ? "—" : `${b.rating.toFixed(1)}★`}<span className="block text-xs text-slate-500">{num(b.reviews)} reviews</span></td>
        </tr>)}</tbody>
      </table></div>
    </Card>}

    <Card id="gbp-reviews" title={`Reviews waiting for a reply${s.waiting.length ? ` · ${s.waiting.length}${s.waiting.length === 10 ? "+" : ""}` : ""}`} className="mb-6 scroll-mt-24" padded={false}>
      {!s.waiting.length ? <p className="p-5 text-sm text-slate-500">Every review has a reply.</p> : <div className="divide-y divide-slate-100">
        {s.waiting.map((r) => <div key={r.name} className="space-y-3 p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm"><span className={r.rating <= 3 ? "text-red-600" : "text-amber-500"} aria-label={`${r.rating} stars`}>{stars(r.rating)}</span> <strong className="ml-1">{r.reviewer ?? "Anonymous"}</strong>{r.branch && <span className="block text-xs text-slate-500">{r.branch}</span>}</p>
            <span className="text-xs text-slate-500">{prettyDate(r.createdAt.toISOString())}</span>
          </div>
          <p className="whitespace-pre-line text-sm text-slate-700">{r.comment || <em className="text-slate-400">Rating only, no text</em>}</p>
          <form className="space-y-2">{back}<input type="hidden" name="review" value={r.name} />
            <textarea name="text" rows={3} maxLength={4000} defaultValue={r.draft ?? ""} className="input" placeholder="Write a reply, or let AI draft one in the brand's voice" aria-label={`Reply to ${r.reviewer ?? "review"}`} />
            <div className="flex flex-wrap gap-2">
              <SubmitButton formAction={draftReply} permission="edit_content" className="btn btn-sm" pendingText="Drafting…">{r.draft ? "Redraft with AI" : "Draft with AI"}</SubmitButton>
              <SubmitButton formAction={saveReplyDraft} permission="edit_content" className="btn btn-sm">Save draft</SubmitButton>
              <SubmitButton formAction={postReply} permission="publish_content" className="btn-primary btn-sm" pendingText="Posting…" confirm="Post this reply publicly on Google?">Post reply</SubmitButton>
            </div>
            {r.draft && r.draftedBy === "ai" && <p className="text-xs text-slate-500">AI draft. Check names and facts before posting.</p>}
          </form>
        </div>)}
      </div>}
    </Card>
  </>;
}

const FLOW_TONE: Record<ReviewFlow["status"], "green" | "amber" | "red" | "gray"> = { growing: "green", steady: "gray", slowing: "amber", stalled: "red", none: "amber" };
const FLOW_LABEL: Record<ReviewFlow["status"], string> = { growing: "Growing", steady: "Steady", slowing: "Slowing", stalled: "Stalled", none: "No reviews yet" };
const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleString("en-IN", { month: "short", timeZone: "UTC" });

/** SEO → Google Business Profile: the review link and message to send every customer, and how steadily reviews arrive. */
export async function ReviewGrowth({ client: c }: { client: Client }) {
  const [{ link, business }, gbp, branches] = await Promise.all([clientReviewLink(c), getLink(c.id, "gbp"), branchReviewLinks(c.id)]);
  const linked = !!gbp?.config.location;
  const flow = linked ? await gbpReviewFlow(c.id) : null;
  const qrSvg = link ? await QRCode.toString(link, { type: "svg", margin: 1, errorCorrectionLevel: "M" }).catch(() => null) : null;
  const max = Math.max(1, ...(flow?.months.map((m) => m.n) ?? [0]));
  return <div id="gbp-review-growth" className="mb-6 grid scroll-mt-24 gap-6 xl:grid-cols-[3fr_2fr]">
    <Card title="Get more Google reviews">
      {link ? <ReviewAsk link={link} business={business} qrSvg={qrSvg} />
        : <p className="text-sm text-slate-600">No review link yet. In Google Business Profile, open <strong>Ask for reviews</strong>, copy the link and paste it into <strong>Review link</strong> in the local business profile below{linked ? "" : <>, or link the profile in <Link href={`/clients/${c.id}/edit#lead-sources`} className="link">Client setup → Leads & listings</Link> and the Hub picks it up</>}.</p>}
      {branches.length > 0 && <div className="mt-5 border-t border-slate-100 pt-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Review link for each location</p>
        <p className="mt-1 text-xs text-slate-500">Send customers the link of the branch they visited. The message above uses the main location.</p>
        <ul className="mt-2 space-y-2">{branches.map((b) => <li key={b.label} className="flex flex-wrap items-center justify-between gap-2 text-sm"><a href={b.link} target="_blank" rel="noreferrer" className="link min-w-0 break-words">{b.label}</a><CopyText text={b.link} label="Copy link" /></li>)}</ul>
      </div>}
    </Card>
    <Card title="Review flow" actions={flow && <Badge tone={FLOW_TONE[flow.status]}>{FLOW_LABEL[flow.status]}</Badge>}>
      {!flow ? <p className="text-sm text-slate-600">Link the Google Business Profile to see how many reviews arrive each month and get an alert when they stop.</p> : <>
        <dl className="grid grid-cols-3 divide-x divide-slate-100 rounded-lg border border-slate-200">
          {[["Last 30 days", num(flow.last30), null], ["Last 90 days", num(flow.last90), `${num(flow.prev90)} in the 90 before`], ["Since last review", flow.daysSinceLast === null ? "—" : `${flow.daysSinceLast} days`, flow.typicalGap ? `usually ${flow.typicalGap} apart` : null]].map(([k, v, h]) => <div key={k} className="p-3">
            <dt className="text-xs text-slate-500">{k}</dt><dd className="text-xl font-semibold text-slate-900">{v}</dd>{h && <dd className="text-xs text-slate-500">{h}</dd>}
          </div>)}
        </dl>
        <div className="mt-4 flex h-24 items-end gap-1" role="img" aria-label={`New reviews per month: ${flow.months.map((m) => `${monthName(m.month)} ${m.n}`).join(", ")}`}>
          {flow.months.map((m) => <div key={m.month} className="flex flex-1 flex-col items-center gap-1">
            <span className="text-[10px] text-slate-500">{m.n || ""}</span>
            <div className={`w-full rounded-t ${m.n ? "bg-blue-500" : "bg-slate-100"}`} style={{ height: `${Math.max(3, (m.n / max) * 64)}px` }} />
            <span className="text-[10px] text-slate-500">{monthName(m.month)}</span>
          </div>)}
        </div>
        <p className="mt-3 text-sm text-slate-700">{flow.message}</p>
        <p className="mt-1 text-xs text-slate-500">Recent reviews and a steady flow matter more for local rankings than the star average or owner replies. From the latest 300 reviews Google returns.</p>
      </>}
    </Card>
  </div>;
}
