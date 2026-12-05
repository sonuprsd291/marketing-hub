import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { format } from "date-fns";
import Link from "@/components/client-link";
import { db, socialPosts, reports, clients } from "@/lib/db";
import { prettyDate } from "@/lib/dates";
import { Card, Empty, Badge } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { postAction } from "@/app/(app)/actions";
import { postIssuesFor } from "@/lib/social-guard";
import { blockers } from "@/lib/social-check";

const local = (d: Date | null) => (d ? format(d, "yyyy-MM-dd'T'HH:mm") : "");
const scope = (ids: string[] | null) => (ids ? (ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]) : null);

/** Social drafts approved right here: check the text and picture, pick a time, approve. */
export async function SocialDraftsList({ clientIds, back, ideas, ideasHref }: { clientIds: string[] | null; back: string; ideas: number; ideasHref: string }) {
  const ids = scope(clientIds);
  const rows = await db.select({ post: socialPosts, clientName: clients.name }).from(socialPosts).innerJoin(clients, eq(socialPosts.clientId, clients.id))
    .where(and(eq(socialPosts.status, "draft"), ids ? inArray(socialPosts.clientId, ids) : undefined)).orderBy(asc(socialPosts.scheduledAt), desc(socialPosts.createdAt)).limit(50);
  const issues = new Map(await Promise.all(rows.map(async ({ post }) => [post.id, await postIssuesFor(post)] as const)));
  return <div className="space-y-4">
    <Card title={`Posts to approve (${rows.length})`} padded={false}>
      {rows.length ? <ul className="divide-y divide-slate-100">{rows.map(({ post, clientName }) => {
        const blocked = blockers(issues.get(post.id) ?? []).map((i) => i.message).join("; ") || undefined;
        return <li key={post.id} className="flex flex-wrap gap-4 p-5">
          {/* Remote images on any client host; next/image would need every domain listed. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {post.imageUrl && /^https:\/\//.test(post.imageUrl) && <img src={post.imageUrl} alt="" className="size-20 shrink-0 rounded-lg object-cover" />}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500"><span className="font-semibold text-slate-800">{clientName}</span>{post.platforms.map((p) => <Badge key={p} tone="blue">{p}</Badge>)}<span>{post.scheduledAt ? `Planned ${prettyDate(post.scheduledAt)}` : "No time set"}</span></div>
            <p className="mt-1.5 line-clamp-4 whitespace-pre-wrap text-sm text-slate-800">{post.content}</p>
            {blocked && <p className="mt-1.5 text-xs text-amber-700">Fix first: {blocked}</p>}
            <form action={postAction} className="mt-3 flex flex-wrap items-center gap-2">
              <input type="hidden" name="id" value={post.id} /><input type="hidden" name="returnTo" value={back} />
              <input type="datetime-local" name="scheduledAt" aria-label="Publish at" defaultValue={local(post.scheduledAt)} className="input w-auto py-1 text-xs" />
              <SubmitButton permission="publish_content" name="action" value="approve" className="btn-primary btn-sm disabled:opacity-50" blockedReason={blocked}>Approve &amp; schedule</SubmitButton>
              <Link href={`/social/calendar?client=${post.clientId}`} className="btn btn-sm">Edit in calendar</Link>
            </form>
          </div>
        </li>;
      })}</ul> : <div className="p-5"><Empty title="No posts waiting">Drafted posts appear here before they are scheduled.</Empty></div>}
    </Card>
    {ideas > 0 && <p className="text-sm text-slate-600">Plus {ideas} post {ideas === 1 ? "idea" : "ideas"} to look at when you have time. <Link href={ideasHref} className="link">Review ideas</Link></p>}
  </div>;
}

/** Reports waiting to be checked and sent. Opening one shows the full report with Send. */
export async function ReportDraftsList({ clientIds }: { clientIds: string[] | null }) {
  const ids = scope(clientIds);
  const rows = await db.select({ id: reports.id, type: reports.type, periodStart: reports.periodStart, periodEnd: reports.periodEnd, createdAt: reports.createdAt, clientName: clients.name }).from(reports).innerJoin(clients, eq(reports.clientId, clients.id))
    .where(and(eq(reports.status, "draft"), ids ? inArray(reports.clientId, ids) : undefined)).orderBy(desc(reports.createdAt)).limit(50);
  return <Card title={`Reports to check and send (${rows.length})`} padded={false}>
    {rows.length ? <ul className="divide-y divide-slate-100">{rows.map((r) => <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
      <div><p className="text-sm font-semibold text-slate-900">{r.clientName}</p><p className="text-xs text-slate-500">{r.type === "monthly" ? "Monthly" : "Weekly"} report · {prettyDate(r.periodStart)} – {prettyDate(r.periodEnd)}</p></div>
      <Link href={`/reports/${r.id}`} className="btn-primary btn-sm">Check and send</Link>
    </li>)}</ul> : <div className="p-5"><Empty title="No reports waiting">Weekly and monthly reports appear here before they are sent.</Empty></div>}
  </Card>;
}
