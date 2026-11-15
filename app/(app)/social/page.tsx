import { and, asc, desc, eq, gte, inArray } from "drizzle-orm";
import { format, addDays, startOfDay, isSameDay } from "date-fns";
import { db, socialPosts, clients, type SocialPost } from "@/lib/db";
import { clientOptions, findClient, one, type SP } from "@/lib/queries";
import { isConfigured } from "@/lib/settings";
import { prettyDate, sinceDays } from "@/lib/dates";
import { PageHeader, Card, Badge, statusTone, Empty, Flash, Field } from "@/components/ui";
import { ClientPicker, SubmitButton } from "@/components/client-widgets";
import { savePost, postAction, aiGeneratePosts } from "../actions";

const local = (d: Date | null) => (d ? format(d, "yyyy-MM-dd'T'HH:mm") : "");

export default async function SocialPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const options = await clientOptions();
  const client = await findClient(one(sp.client));
  const editing = one(sp.edit) ? await db.query.socialPosts.findFirst({ where: eq(socialPosts.id, one(sp.edit)!) }) : null;
  const filter = client ? eq(socialPosts.clientId, client.id) : undefined;
  const here = client ? `/social?client=${client.id}` : "/social";

  const select = db
    .select({ post: socialPosts, clientName: clients.name })
    .from(socialPosts)
    .innerJoin(clients, eq(socialPosts.clientId, clients.id));
  const [drafts, scheduled, recent] = await Promise.all([
    select.where(and(filter, inArray(socialPosts.status, ["draft", "failed"]))).orderBy(desc(socialPosts.createdAt)),
    db.select({ post: socialPosts, clientName: clients.name }).from(socialPosts).innerJoin(clients, eq(socialPosts.clientId, clients.id))
      .where(and(filter, eq(socialPosts.status, "scheduled"))).orderBy(asc(socialPosts.scheduledAt)),
    db.select({ post: socialPosts, clientName: clients.name }).from(socialPosts).innerJoin(clients, eq(socialPosts.clientId, clients.id))
      .where(and(filter, eq(socialPosts.status, "published"), gte(socialPosts.publishedAt, sinceDays(30))))
      .orderBy(desc(socialPosts.publishedAt)).limit(20),
  ]);

  const week = Array.from({ length: 7 }, (_, i) => addDays(startOfDay(new Date()), i));
  const defaultClient = editing?.clientId ?? client?.id ?? "";

  return (
    <>
      <PageHeader title="Social Planner" description="Write or AI-generate posts, approve them, and they publish to Facebook & Instagram on schedule." actions={<ClientPicker clients={options} />} />
      <Flash sp={sp} />

      <div className="mb-6 grid grid-cols-7 gap-2">
        {week.map((d) => {
          const items = scheduled.filter((s) => s.post.scheduledAt && isSameDay(s.post.scheduledAt, d));
          return (
            <div key={d.toISOString()} className="min-h-24 rounded-xl border border-gray-200 bg-white p-2.5">
              <div className="text-xs font-semibold text-gray-500">{format(d, "EEE d")}</div>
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

      <div className="grid gap-6 xl:grid-cols-2">
        <Card title={editing ? "Edit post" : "Compose post"}>
          <form action={savePost} className="space-y-3">
            {editing && <input type="hidden" name="id" value={editing.id} />}
            <input type="hidden" name="returnTo" value={here} />
            <ClientSelect name="clientId" options={options} value={defaultClient} />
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
              <SubmitButton name="intent" value="schedule" className="btn-primary">Approve & schedule</SubmitButton>
              <SubmitButton name="intent" value="publish" className="btn" confirm="Publish this post right now?">Publish now</SubmitButton>
              <SubmitButton name="intent" value="draft" className="btn">Save draft</SubmitButton>
            </div>
          </form>
        </Card>

        <Card title="✨ AI post generator">
          {!isConfigured.ai() ? (
            <Empty title="AI not configured">Set AI_API_KEY in your environment to generate posts.</Empty>
          ) : (
            <form action={aiGeneratePosts} className="space-y-3">
              <input type="hidden" name="returnTo" value={here} />
              <ClientSelect name="clientId" options={options} value={client?.id ?? ""} />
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
      </div>

      <PostSection title="Needs approval" posts={drafts} here={here} empty="Nothing waiting for approval." />
      <PostSection title="Scheduled" posts={scheduled} here={here} empty="Nothing scheduled." />
      <PostSection title="Published (30 days)" posts={recent} here={here} empty="Nothing published yet." />
    </>
  );
}

function ClientSelect({ name, options, value }: { name: string; options: { id: string; name: string }[]; value: string }) {
  return (
    <Field label="Client">
      <select name={name} defaultValue={value} required className="input">
        <option value="">Select client…</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    </Field>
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
                      <SubmitButton name="action" value="approve" className="btn-primary btn-sm">Approve</SubmitButton>
                    </>
                  )}
                  {post.status === "scheduled" && <SubmitButton name="action" value="unschedule" className="btn btn-sm">Unschedule</SubmitButton>}
                  <SubmitButton name="action" value="publish" className="btn btn-sm" confirm="Publish now?">Publish now</SubmitButton>
                  <a href={`/social?edit=${post.id}`} className="btn btn-sm">Edit</a>
                  <SubmitButton name="action" value="delete" className="btn-danger btn-sm" confirm="Delete this post?">Delete</SubmitButton>
                </form>
              )}
            </article>
          ))}
        </div>
      )}
    </Card>
  );
}
