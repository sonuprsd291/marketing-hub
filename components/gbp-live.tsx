import Link from "@/components/client-link";
import type { Client } from "@/lib/db";
import { getLink } from "@/lib/client-integrations";
import { gbpSummary } from "@/lib/gbp";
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
      <Link href={`/clients/${c.id}/edit#lead-sources`} className="link">Client settings → Leads & listings</Link>.
    </div>
  );
  const s = await gbpSummary(c.id, range, prev);
  const back = <input type="hidden" name="returnTo" value={here} />;
  return <>
    <Card title={`${link.config.title} · ${prettyRange(range)}`} className="mb-6" actions={<div className="flex items-center gap-2">{link.lastError ? <Badge tone="red">Sync error</Badge> : <Badge tone="green">Live</Badge>}{link.config.mapsUri && <a href={link.config.mapsUri} target="_blank" rel="noreferrer" className="link text-xs">Maps ↗</a>}</div>}>
      {link.lastError && <p className="mb-3 rounded bg-red-50 px-2 py-1 text-xs text-red-700">{link.lastError}</p>}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Stat label="Calls" value={num(s.cur.calls)} cur={s.cur.calls} prev={s.old.calls} />
        <Stat label="Website clicks" value={num(s.cur.websiteClicks)} cur={s.cur.websiteClicks} prev={s.old.websiteClicks} />
        <Stat label="Directions" value={num(s.cur.directions)} cur={s.cur.directions} prev={s.old.directions} />
        <Stat label="Profile views" value={num(s.cur.views)} cur={s.cur.views} prev={s.old.views} hint={`${num(s.cur.searchViews)} Search · ${num(s.cur.mapsViews)} Maps`} />
        <Stat label="Rating" value={s.rating.n ? `${(s.rating.avg ?? 0).toFixed(1)}★` : "—"} hint={`${num(s.rating.n)} reviews · ${num(s.rating.low)} at 3★ or less`} />
      </div>
      <p className="mt-3 text-xs text-slate-500">Google publishes these 2–3 days late. Synced daily{link.lastSyncAt ? `, last ${prettyDate(link.lastSyncAt.toISOString())}` : ""}.</p>
    </Card>

    <Card id="gbp-reviews" title={`Reviews waiting for a reply${s.waiting.length ? ` · ${s.waiting.length}${s.waiting.length === 10 ? "+" : ""}` : ""}`} className="mb-6 scroll-mt-24" padded={false}>
      {!s.waiting.length ? <p className="p-5 text-sm text-slate-500">Every review has a reply.</p> : <div className="divide-y divide-slate-100">
        {s.waiting.map((r) => <div key={r.name} className="space-y-3 p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm"><span className={r.rating <= 3 ? "text-red-600" : "text-amber-500"} aria-label={`${r.rating} stars`}>{stars(r.rating)}</span> <strong className="ml-1">{r.reviewer ?? "Anonymous"}</strong></p>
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
