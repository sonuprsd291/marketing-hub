import { DateToolbar } from "@/components/date-toolbar";
import { selectedRange, rangeQuery, timestampBounds } from "@/lib/date-range";
import Link from "@/components/client-link";
import { ClientField } from "@/components/client-field";
import { and, asc, desc, eq, gte, lt, inArray } from "drizzle-orm";
import { format, addDays, parseISO, isSameDay } from "date-fns";
import { db, socialPosts, clients, type SocialPost } from "@/lib/db";
import { clientOptions, findClient, one, selectedClientId, type SP } from "@/lib/queries";
import { isConfigured } from "@/lib/settings";
import { prettyDate, prettyRange } from "@/lib/dates";
import { PageHeader, Card, Badge, statusTone, Empty, Flash, Field } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { savePost, postAction, aiGeneratePosts } from "@/app/(app)/actions";

const local = (d: Date | null) => (d ? format(d, "yyyy-MM-dd'T'HH:mm") : "");

export async function SocialPlanner({ searchParams, mode }: { searchParams: SP; mode: "calendar"|"create" }) {
  const sp = await searchParams;
  const {current,days}=selectedRange({range:"upcoming",...sp},7,true);
  const bounds=timestampBounds(current);
  const options = await clientOptions();
  const client = await findClient(await selectedClientId(sp));
  const editing = one(sp.edit) && /^[0-9a-f-]{36}$/i.test(one(sp.edit)!) ? await db.query.socialPosts.findFirst({ where: and(eq(socialPosts.id, one(sp.edit)!), client ? eq(socialPosts.clientId, client.id) : undefined) }) : null;
  const filter = client ? eq(socialPosts.clientId, client.id) : undefined;
  const here = `/social/${mode}?client=${client?.id??""}&${rangeQuery(sp)}`;

  const select = db
    .select({ post: socialPosts, clientName: clients.name })
    .from(socialPosts)
    .innerJoin(clients, eq(socialPosts.clientId, clients.id));
  const [drafts, scheduled, recent] = await Promise.all([
    select.where(and(filter,inArray(socialPosts.status, ["draft", "failed"]))).orderBy(desc(socialPosts.createdAt)),
    db.select({ post: socialPosts, clientName: clients.name }).from(socialPosts).innerJoin(clients, eq(socialPosts.clientId, clients.id))
      .where(and(filter,gte(socialPosts.scheduledAt,bounds.start),lt(socialPosts.scheduledAt,bounds.end), eq(socialPosts.status, "scheduled"))).orderBy(asc(socialPosts.scheduledAt)),
    db.select({ post: socialPosts, clientName: clients.name }).from(socialPosts).innerJoin(clients, eq(socialPosts.clientId, clients.id))
      .where(and(filter, eq(socialPosts.status, "published"), gte(socialPosts.publishedAt,bounds.start),lt(socialPosts.publishedAt,bounds.end)))
      .orderBy(desc(socialPosts.publishedAt)),
  ]);

  const week = Array.from({ length: Math.min(days,31) }, (_, i) => addDays(parseISO(current.start), i));
  const defaultClient = editing?.clientId ?? client?.id ?? "";

  return (
    <>
      <PageHeader title={mode==="calendar"?"Social Media · Content Calendar":"Social Media · Content Creation"} description={mode==="calendar"?"Review your calendar, schedule content and manage approvals.":"Create posts, captions, hashtags and visual briefs with AI. Review every draft before publishing."} actions={<Link href={mode==="calendar"?"/social/create":"/social/calendar"} className="btn">{mode==="calendar"?"Create content ↗":"Open calendar ↗"}</Link>}/>
      {mode==="calendar"&&<DateToolbar allowFuture description="Scheduled and published posts use these dates · approval queue includes all pending drafts" compare={false}/>}
      <Flash sp={sp} />

      {mode==="calendar"&&<><div className="planner-summary"><div><span className="planner-dot"/>Content pipeline</div><span><strong>{drafts.length}</strong> need approval</span><span><strong>{scheduled.length}</strong> scheduled</span><span><strong>{recent.length}</strong> published</span><span className="ml-auto">{prettyRange(current)}</span></div>
      {days>31&&<p className="mb-3 text-xs text-slate-500">Calendar shows the first 31 days. Lists below use the full selected range.</p>}
      <div className="planner-week mb-6 grid grid-cols-7 gap-2">
        {week.map((d) => {
          const items = scheduled.filter((s) => s.post.scheduledAt && isSameDay(s.post.scheduledAt, d));
          return (
            <div key={d.toISOString()} className="calendar-day min-h-28 rounded-2xl border border-slate-200/70 bg-white/80 p-3">
              <div className="text-xs font-semibold text-gray-500"><span className="block text-[10px] uppercase tracking-wider">{format(d, "EEE")}</span><span className="mt-1 block text-xl font-semibold text-slate-800">{format(d, "d")}</span></div>
              <ul className="mt-1.5 space-y-1">
                {items.map(({ post, clientName }) => (
                  <li key={post.id} className="truncate rounded bg-blue-50 px-1.5 py-0.5 text-[11px] text-blue-800" title={post.content}>
                    {format(post.scheduledAt!, "HH:mm")} · {clientName}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      </>}
      {(mode==="create"||editing)&&<div className="grid gap-6 xl:grid-cols-2">
        <Card title={editing ? "Edit post" : "Compose post"}>
          <form key={`${client?.id ?? "all"}:${editing?.id ?? "new"}`} action={savePost} className="space-y-3">
            {editing && <input type="hidden" name="id" value={editing.id} />}
            <input type="hidden" name="returnTo" value={here} />
            <ClientField options={options} clientId={client?.id} value={defaultClient} />
            <Field label="Post text">
              <textarea name="content" rows={6} required defaultValue={editing?.content} className="input" placeholder="Hook line…" />
            </Field>
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Image URL" hint="Public https URL. Required for Instagram.">
                <input name="imageUrl" type="url" defaultValue={editing?.imageUrl ?? ""} className="input" />
              </Field>
              <Field label="Link (optional)">
                <input name="link" type="url" defaultValue={editing?.link ?? ""} className="input" />
              </Field>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <PlatformChecks selected={editing?.platforms ?? ["facebook"]} />
              <Field label="Publish at">
                <input name="scheduledAt" type="datetime-local" defaultValue={local(editing?.scheduledAt ?? null)} className="input" />
              </Field>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <SubmitButton permission="publish_content" name="intent" value="schedule" className="btn-primary">Approve & schedule</SubmitButton>
              <SubmitButton permission="publish_content" name="intent" value="publish" className="btn" confirm="Publish this post right now?">Publish now</SubmitButton>
              <SubmitButton name="intent" value="draft" className="btn">Save draft</SubmitButton>
            </div>
          </form>
        </Card>

        <Card title="AI writing studio">
          {!(await isConfigured.ai()) ? (
            <Empty title="AI not configured">Add your AI API key in Settings to generate posts.</Empty>
          ) : (
            <form action={aiGeneratePosts} className="space-y-3">
              <input type="hidden" name="returnTo" value={here} />
              <ClientField options={options} clientId={client?.id} />
              <Field label="Repurpose a URL" hint="Blog post, product page, case study — AI reads it and writes posts.">
                <input name="url" type="url" className="input" placeholder="https://client.com/blog/new-article" />
              </Field>
              <Field label="…or describe a topic / campaign">
                <textarea name="topic" rows={3} className="input" placeholder="Diwali offer: 20% off all moisturisers until 5 Nov" />
              </Field>
              <div className="grid gap-3 md:grid-cols-2">
                <PlatformChecks selected={["facebook", "instagram"]} />
                <Field label="How many posts">
                  <input name="count" type="number" min={1} max={10} defaultValue={5} className="input" />
                </Field>
              </div>
              <SubmitButton className="btn-primary" pendingText="Writing posts…">Generate posts</SubmitButton>
              <p className="text-xs text-gray-500">Posts land in “Needs approval” unless the client has auto-scheduling on.</p>
            </form>
          )}
        </Card>
      </div>}

      <PostSection title="Needs approval" posts={drafts} here={here} empty="Nothing waiting for approval." />
      {mode==="calendar"&&<PostSection title="Scheduled" posts={scheduled} here={here} empty="Nothing scheduled." />}
      {mode==="calendar"&&<PostSection title="Published · selected dates" posts={recent} here={here} empty="Nothing published yet." />}
    </>
  );
}

function PlatformChecks({ selected }: { selected: string[] }) {
  return (
    <div>
      <span className="label">Platforms</span>
      <div className="flex gap-4 pt-1.5 text-sm">
        {(["facebook", "instagram"] as const).map((p) => (
          <label key={p} className="flex items-center gap-1.5 capitalize">
            <input type="checkbox" name="platforms" value={p} defaultChecked={selected.includes(p)} className="size-4 rounded border-gray-300" /> {p}
          </label>
        ))}
      </div>
    </div>
  );
}

function PostSection({ title, posts, here, empty }: { title: string; posts: { post: SocialPost; clientName: string }[]; here: string; empty: string }) {
  return (
    <Card title={`${title} (${posts.length})`} className="mt-6">
      {!posts.length ? (
        <p className="text-sm text-gray-500">{empty}</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
          {posts.map(({ post, clientName }) => (
            <article key={post.id} className="flex flex-col rounded-lg border border-gray-200 p-4">
              <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-semibold text-gray-800">{clientName}</span>
                <Badge tone={statusTone(post.status)}>{post.status}</Badge>
                {post.platforms.map((p) => <Badge key={p}>{p}</Badge>)}
                {post.source === "ai" && <Badge tone="indigo">AI</Badge>}
              </div>
              {post.imageUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={post.imageUrl} alt="" className="mb-2 h-36 w-full rounded-md object-cover" />
              )}
              <p className="line-clamp-6 whitespace-pre-line text-sm text-gray-700">{post.content}</p>
              {typeof post.results.visualBrief==="string"&&<details className="mt-3 rounded-lg bg-violet-50/60 p-3"><summary className="cursor-pointer text-xs font-medium text-violet-700">AI visual brief</summary><p className="mt-2 whitespace-pre-line text-xs leading-6 text-slate-600">{post.results.visualBrief}</p></details>}
              {post.error && <p className="mt-2 rounded bg-red-50 px-2 py-1 text-xs text-red-700">{post.error}</p>}
              <div className="mt-auto pt-3 text-xs text-gray-500">
                {post.status === "published" ? `Published ${prettyDate(post.publishedAt)}` : post.scheduledAt ? `Scheduled ${prettyDate(post.scheduledAt)}` : "Not scheduled"}
              </div>
              {post.status !== "published" && (
                <form action={postAction} className="mt-2 flex flex-wrap items-center gap-1.5">
                  <input type="hidden" name="id" value={post.id} />
                  <input type="hidden" name="returnTo" value={here} />
                  {post.status !== "scheduled" && (
                    <>
                      <input type="datetime-local" name="scheduledAt" defaultValue={local(post.scheduledAt)} className="input w-auto py-1 text-xs" />
                      <SubmitButton permission="publish_content" name="action" value="approve" className="btn-primary btn-sm">Approve</SubmitButton>
                    </>
                  )}
                  {post.status === "scheduled" && <SubmitButton permission="publish_content" name="action" value="unschedule" className="btn btn-sm">Unschedule</SubmitButton>}
                  <SubmitButton permission="publish_content" name="action" value="publish" className="btn btn-sm" confirm="Publish now?">Publish now</SubmitButton>
                  <Link href={`${here}${here.includes("?") ? "&" : "?"}edit=${post.id}`} className="btn btn-sm">Edit</Link>
                  <SubmitButton permission="delete_content" name="action" value="delete" className="btn-danger btn-sm" confirm="Delete this post?">Delete</SubmitButton>
                </form>
              )}
            </article>
          ))}
        </div>
      )}
    </Card>
  );
}
