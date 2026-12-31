import { Steps, atStep } from "@/components/steps";
import { DateToolbar } from "@/components/date-toolbar";
import { selectedRange, rangeQuery, timestampBounds } from "@/lib/date-range";
import Link from "@/components/client-link";
import { ClientField } from "@/components/client-field";
import { and, asc, desc, eq, gte, lt, inArray } from "drizzle-orm";
import { format, addDays, parseISO, isSameDay, startOfDay } from "date-fns";
import { db, socialPosts, clients, type SocialPost } from "@/lib/db";
import { clientOptions, findClient, one, selectedClientId, type SP } from "@/lib/queries";
import { isConfigured } from "@/lib/settings";
import { prettyDate } from "@/lib/dates";
import { Fold, PageHeader, Card, Badge, statusTone, Empty, Flash, Field } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { savePost, postAction, aiGeneratePosts } from "@/app/(app)/actions";
import { saveSocialSettings, setPostImage, uploadPostImage } from "@/app/(app)/channels/actions";
import { postIssuesFor } from "@/lib/social-guard";
import { suggestSlot, calendarGaps, blockers, type PostIssue } from "@/lib/social-check";
import { socialAutoOn, socialBannedKey } from "@/lib/social-settings";
import { clientBestHour, engagementScore, type PostOutcome } from "@/lib/social-outcomes";
import { getSetting } from "@/lib/settings";
import { shownFiles, type ShownFile } from "@/lib/post-media";
import { indiaInput, postVersion, timePassed } from "@/lib/post-rules";
import { GoesOut, kindLabel, LiveOn, PostMedia } from "@/components/post-media";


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
      .where(and(filter,gte(socialPosts.scheduledAt,bounds.start),lt(socialPosts.scheduledAt,bounds.end), inArray(socialPosts.status, ["scheduled", "publishing"]))).orderBy(asc(socialPosts.scheduledAt)),
    db.select({ post: socialPosts, clientName: clients.name }).from(socialPosts).innerJoin(clients, eq(socialPosts.clientId, clients.id))
      .where(and(filter, eq(socialPosts.status, "published"), gte(socialPosts.publishedAt,bounds.start),lt(socialPosts.publishedAt,bounds.end)))
      .orderBy(desc(socialPosts.publishedAt)),
  ]);

  const issues = new Map<string, PostIssue[]>();
  await Promise.all([...drafts, ...scheduled].map(async ({ post }) => { issues.set(post.id, await postIssuesFor(post)); }));
  const files = await shownFiles([...drafts, ...scheduled, ...recent].map((r) => r.post));
  const bestHr = client ? await clientBestHour(client.id) : null;
  const slot = suggestSlot(scheduled.map((s) => s.post.scheduledAt!).filter(Boolean), new Date(), bestHr, 330);
  const autoOn = client ? await socialAutoOn(client.id) : false;
  const bannedRaw = client ? (await getSetting(socialBannedKey(client.id))) ?? "" : "";
  const today0 = startOfDay(new Date());
  const rangeStart = parseISO(current.start), rangeEnd = addDays(rangeStart, days);
  const gapStart = rangeStart > today0 ? rangeStart : today0;
  const gapDays = Math.max(0, Math.min(14, Math.ceil((rangeEnd.getTime() - gapStart.getTime()) / 86400000)));
  const gaps = mode === "calendar" ? calendarGaps(scheduled.map((s) => s.post.scheduledAt!).filter(Boolean), gapStart, gapDays) : [];
  const week = Array.from({ length: Math.min(days,31) }, (_, i) => addDays(parseISO(current.start), i));
  const defaultClient = editing?.clientId ?? client?.id ?? "";

  return (
    <>
      <PageHeader title={mode==="calendar"?"Content calendar":"Create posts"} description={mode==="calendar"?"Open a post to check it, then approve.":"Create posts, captions, hashtags and visual briefs with AI. Review every draft before publishing."} actions={<Link href={mode==="calendar"?"/social/create":"/social/calendar"} className="btn">{mode==="calendar"?"Create content":"Open calendar"}</Link>}/>
      {mode==="calendar"&&<DateToolbar allowFuture compare={false}/>}
      <Flash sp={sp} />
      <Steps steps={atStep([
        { title: "Write", text: "Post, caption and hashtags with AI", href: `/social/create${client ? `?client=${client.id}` : ""}` },
        { title: "Approve", text: "Check each draft in the calendar", href: `/social/calendar${client ? `?client=${client.id}` : ""}#approval`, count: drafts.length },
        { title: "Scheduled", text: "Goes out at the chosen time", href: `/social/calendar${client ? `?client=${client.id}` : ""}#scheduled`, count: scheduled.length || undefined },
        { title: "Published", text: "Results in Social overview", href: `/social${client ? `?client=${client.id}` : ""}` },
      ], [false, drafts.length === 0, false, false], mode === "create" ? 1 : 2)} />

      {mode==="calendar"&&<>
      {days>31&&<p className="mb-3 text-xs text-slate-500">Calendar shows the first 31 days. Lists below use the full selected range.</p>}
      <div className="mb-6">
        <div className="mb-1 hidden grid-cols-7 gap-2 text-center text-[11px] font-semibold uppercase tracking-wider text-slate-400 sm:grid">{["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map((w) => <div key={w}>{w}</div>)}</div>
        {/* Phones: one row per day (agenda). Tablets and up: 7-column month grid. */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-7">
          {Array.from({ length: (week[0].getDay() + 6) % 7 }, (_, i) => <div key={`pad${i}`} aria-hidden="true" className="hidden sm:block" />)}
          {week.map((d) => {
            const items = [...scheduled, ...drafts].filter((s) => s.post.scheduledAt && isSameDay(s.post.scheduledAt, d));
            const isToday = isSameDay(d, today0), past = d < today0;
            return (
              <div key={d.toISOString()} className={`${past && !items.length ? "hidden sm:block " : ""}rounded-xl border p-3 sm:min-h-[84px] sm:p-2 ${isToday ? "border-indigo-400 bg-indigo-50 ring-1 ring-indigo-300" : past ? "border-slate-100 bg-slate-50/60" : "border-slate-200 bg-white"}`}>
                <div className={`flex items-center justify-between text-sm font-semibold ${past ? "text-slate-400" : "text-slate-800"}`}>
                  <span><span className="mr-1 font-normal text-slate-500 sm:hidden">{format(d, "EEE")}</span>{format(d, "d")}{d.getDate() === 1 || d === week[0] ? <span className="ml-1 text-xs font-medium uppercase text-slate-400 sm:text-[10px]">{format(d, "MMM")}</span> : <span className="ml-1 text-xs font-medium uppercase text-slate-400 sm:hidden">{format(d, "MMM")}</span>}</span>
                  {isToday && <span className="rounded-full bg-indigo-600 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-white">Today</span>}
                </div>
                <ul className="mt-1 space-y-1">
                  {items.slice(0, 3).map(({ post, clientName }) => (
                    <li key={post.id} className={`truncate rounded px-2 py-1 text-sm sm:px-1.5 sm:py-0.5 sm:text-[11px] ${approved(post) ? "bg-blue-50 text-blue-800" : "border border-dashed border-amber-300 bg-amber-50 text-amber-800"}`} title={`${approved(post) ? "Scheduled" : post.status === "failed" ? "Failed" : "Draft, needs approval"}: ${post.content}`}>{indiaInput(post.scheduledAt).slice(11)} · {approved(post) ? "" : post.status === "failed" ? "Failed · " : "Draft · "}{kindLabel(post) ? `${kindLabel(post)} · ` : typeof post.results?.format === "string" ? `${post.results.format} · ` : ""}{clientName}</li>
                  ))}
                  {items.length > 3 && <li className="px-2 text-xs text-slate-500 sm:px-1.5">+{items.length - 3} more</li>}
                </ul>
                {!items.length && !past && gaps.includes(format(d, "yyyy-MM-dd")) && <p className="mt-1 text-xs text-slate-400 sm:mt-2 sm:text-[10px] sm:text-slate-300">Free</p>}
              </div>
            );
          })}
        </div>
      </div>

      </>}
      {(mode==="create"||editing)&&<div className="grid gap-6 xl:grid-cols-2">
        <Card title={editing ? "Edit post" : "Compose post"}>
          <form key={`${client?.id ?? "all"}:${editing?.id ?? "new"}`} action={savePost} className="space-y-3">
            {editing && <><input type="hidden" name="id" value={editing.id} /><input type="hidden" name="version" value={postVersion(editing)} /></>}
            {editing && <PostMedia post={editing} files={(await shownFiles([editing])).get(editing.id)} />}
            <input type="hidden" name="returnTo" value={here} />
            <ClientField options={options} clientId={client?.id} value={defaultClient} />
            <Field label="Post text" hint="What people will read, hashtags included. Instagram allows 2,200 characters.">
              <textarea name="content" rows={6} required defaultValue={editing?.content} className="input" placeholder="Hook line…" />
            </Field>
            <div className="grid gap-3 md:grid-cols-2">
              {!editing?.media.length && <Field label="Image URL" hint="The full address of a picture anyone can open, starting with https://. Instagram needs one.">
                <input name="imageUrl" type="url" defaultValue={editing?.imageUrl ?? ""} className="input" />
              </Field>}
              <Field label="Link (optional)" hint="One page to send people to, starting with https://. Instagram leaves it out.">
                <input name="link" type="url" defaultValue={editing?.link ?? ""} className="input" />
              </Field>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <PlatformChecks selected={editing?.platforms ?? ["facebook"]} />
              <Field label="Publish at (India time)" hint="Needed to schedule. Leave it empty for a draft or to publish now.">
                <input name="scheduledAt" type="datetime-local" defaultValue={planned(editing?.scheduledAt ?? null)} className="input" />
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
              <Field label="…or describe a topic / campaign" hint="A sentence or two: the offer, event or message, with dates.">
                <textarea name="topic" rows={3} className="input" placeholder="Diwali offer: 20% off every course until 5 Nov" />
              </Field>
              <div className="grid gap-3 md:grid-cols-2">
                <PlatformChecks selected={["facebook", "instagram"]} />
                <Field label="How many posts" hint="A number from 1 to 10.">
                  <input name="count" type="number" min={1} max={10} defaultValue={5} className="input" />
                </Field>
              </div>
              <SubmitButton className="btn-primary" pendingText="Writing posts…">Generate posts</SubmitButton>
              <p className="text-xs text-gray-500">Posts land in “Needs approval” unless the client has auto-scheduling on.</p>
            </form>
          )}
        </Card>
      </div>}

      {mode==="calendar"&&gaps.length>0&&<p className="mb-4 text-sm text-slate-600"><strong className="text-slate-900">{gaps.length} upcoming day{gaps.length===1?"":"s"} with nothing scheduled.</strong> {bestHr!==null?`Suggested time from your past results: ${String(bestHr).padStart(2,"0")}:00 IST.`:"Suggested time: 10:00 IST until there are enough past results."}</p>}
      {mode==="calendar"&&client&&<Fold title="Safety and auto mode" hint={autoOn?"Auto mode is on":"Auto mode is off"} className="mb-6"><form action={saveSocialSettings} className="grid gap-3 md:grid-cols-2"><input type="hidden" name="channel" value="social"/><input type="hidden" name="clientId" value={client.id}/><input type="hidden" name="returnTo" value={here}/><Field label="Words this client never allows" hint="One per line or comma separated. Posts containing them are blocked."><textarea name="banned" rows={3} defaultValue={bannedRaw} className="input" placeholder="skin lightening&#10;guaranteed results"/></Field><div><span className="label">Auto mode</span><label className="mt-1.5 flex items-start gap-2 text-sm"><input type="checkbox" name="auto" value="1" defaultChecked={autoOn} className="mt-1 size-4 rounded border-gray-300"/><span>Schedule AI drafts that pass every check, at the next free time. Off by default. Posts that fail a check stay in “Needs approval”.</span></label><SubmitButton permission="publish_content" className="btn btn-sm mt-3">Save</SubmitButton></div></form></Fold>}
      <PostSection title="Needs approval" posts={drafts} here={here} empty="Nothing waiting for approval." issues={issues} slot={slot} files={files} />
      {mode==="calendar"&&<PostSection title="Scheduled" posts={scheduled} here={here} empty="Nothing scheduled." issues={issues} slot={slot} files={files} />}
      {mode==="calendar"&&<PostSection title="Published" posts={recent} here={here} empty="Nothing published yet." files={files} />}
    </>
  );
}

const approved = (p: SocialPost) => p.status === "scheduled" || p.status === "publishing";
/** The planned time, or empty when it has passed: the approver then picks a new one. */
const planned = (d: Date | null) => (d && !timePassed(d) ? indiaInput(d) : "");

function PlatformChecks({ selected }: { selected: string[] }) {
  return (
    <div>
      <span className="label">Platforms</span>
      <div className="flex flex-wrap gap-4 pt-1.5 text-sm">
        {(["facebook", "instagram", "linkedin"] as const).map((p) => (
          <label key={p} className="flex items-center gap-1.5 capitalize">
            <input type="checkbox" name="platforms" value={p} defaultChecked={selected.includes(p)} className="size-4 rounded border-gray-300" /> {p}
          </label>
        ))}
      </div>
    </div>
  );
}

const SHOWN = 5;
/** One line per post. Its text, picture, date and buttons open on click. */
function PostRow({ post, clientName, issues, children }: { post: SocialPost; clientName: string; issues: PostIssue[]; children: React.ReactNode }) {
  const fixes = blockers(issues).length, when = post.status === "published" ? prettyDate(post.publishedAt) : post.scheduledAt ? prettyDate(post.scheduledAt) : "No date";
  const state = post.status === "failed" ? ["is-bad", "Failed"] : post.status === "published" ? ["", ""] : post.status === "publishing" ? ["", "Publishing"] : fixes ? ["is-warn", `${fixes} to fix`] : ["is-ok", post.status === "scheduled" ? "Scheduled" : "Ready"];
  return <details className="post-row"><summary>
    <span className="post-row-main"><b>{post.content.split("\n").find((l) => l.trim()) ?? "Post without text"}</b><span>{clientName} · {when}{kindLabel(post) ? ` · ${kindLabel(post)}` : ""}</span></span>
    {state[1] && <span className={`post-state ${state[0]}`}>{state[1]}</span>}
  </summary>{children}</details>;
}

function PostSection({ title, posts, here, empty, issues, slot, files }: { title: string; posts: { post: SocialPost; clientName: string }[]; here: string; empty: string; issues?: Map<string, PostIssue[]>; slot?: Date; files: Map<string, ShownFile[]> }) {
  const row = ({ post, clientName }: { post: SocialPost; clientName: string }) => (
            <PostRow key={post.id} post={post} clientName={clientName} issues={issues?.get(post.id) ?? []}>
            <article className="post-body">
              <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-semibold text-gray-800">{clientName}</span>
                <Badge tone={statusTone(post.status)}>{post.status}</Badge>
                {post.platforms.map((p) => <Badge key={p}>{p}</Badge>)}
                {kindLabel(post) && <Badge>{kindLabel(post)}</Badge>}
                {post.source === "ai" && <Badge tone="indigo">AI</Badge>}
              </div>
              {post.imageUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={post.imageUrl} alt="" className="mb-2 h-36 w-full rounded-md object-cover" />
              )}
              <PostMedia post={post} files={files.get(post.id)} />
              <p className={`${post.externalRef && post.status !== "published" ? "" : "line-clamp-6 "}whitespace-pre-line break-words text-sm text-gray-700`}>{post.content}</p>
              <LiveOn post={post} />
              {typeof post.results.visualBrief==="string"&&<details className="mt-3 rounded-lg bg-violet-50/60 p-3"><summary>AI visual brief</summary><p className="mt-2 whitespace-pre-line text-xs leading-6 text-slate-600">{post.results.visualBrief}</p></details>}
              {post.error && <p className="mt-2 rounded bg-red-50 px-2 py-1 text-xs text-red-700">{post.error}</p>}
              {(() => {
                const list = issues?.get(post.id) ?? [];
                if (!list.length) return post.status === "published" || post.status === "publishing" ? null : <p className="mt-2 text-xs text-emerald-700">Ready: passed every check.</p>;
                return <ul className="mt-2 space-y-0.5 text-xs">{list.map((i, n) => <li key={n} className={i.level === "block" ? "text-red-700" : "text-amber-700"}>{i.level === "block" ? "Fix: " : "Check: "}{i.message}</li>)}</ul>;
              })()}
              {post.imageUrl && post.status !== "published" && <img src={post.imageUrl} alt="Post image" className="mt-2 h-24 w-24 rounded-lg border border-slate-200 object-cover" />}
              {post.status !== "published" && post.status !== "publishing" && !post.media.length && (
                <details className="mt-2 text-xs">
                  <summary>{post.imageUrl ? "Replace image" : "Add image"}</summary>
                  <form action={uploadPostImage} className="mt-2 flex flex-wrap items-center gap-1.5">
                    <input type="hidden" name="channel" value="social"/><input type="hidden" name="clientId" value={post.clientId}/><input type="hidden" name="id" value={post.id}/><input type="hidden" name="returnTo" value={here}/>
                    <input name="file" type="file" accept="image/jpeg,image/png" required className="max-w-full text-xs file:mr-2 file:rounded-md file:border file:border-slate-200 file:bg-white file:px-2 file:py-1"/>
                    <SubmitButton className="btn btn-sm" pendingText="Uploading…">Upload</SubmitButton>
                  </form>
                  <p className="mt-1 text-slate-500">JPEG or PNG, up to 8 MB. The file is deleted automatically after the post is published.</p>
                  <form action={setPostImage} className="mt-2 flex gap-1.5"><input type="hidden" name="channel" value="social"/><input type="hidden" name="clientId" value={post.clientId}/><input type="hidden" name="id" value={post.id}/><input type="hidden" name="returnTo" value={here}/><input name="imageUrl" type="url" required placeholder="https:// image link" aria-label="Image link" className="input py-1 text-xs"/><SubmitButton className="btn btn-sm whitespace-nowrap">Use link</SubmitButton></form>
                </details>
              )}
              {post.status === "published" && <OutcomeLine results={post.results} />}
              <div className="mt-auto pt-3 text-xs text-gray-500">
                {post.status === "published" ? `Published ${prettyDate(post.publishedAt)}` : <GoesOut post={post} />}
              </div>
              {post.status !== "published" && post.status !== "publishing" && (() => {
                const blocked = blockers(issues?.get(post.id) ?? []).map((i) => i.message).join("; ") || undefined;
                return (
                <form action={postAction} className="mt-2 flex flex-wrap items-center gap-1.5">
                  <input type="hidden" name="id" value={post.id} />
                  <input type="hidden" name="returnTo" value={here} />
                  <input type="hidden" name="version" value={postVersion(post)} />
                  {post.status !== "scheduled" && (
                    <>
                      <input type="datetime-local" name="scheduledAt" aria-label="Publish at, India time" defaultValue={post.scheduledAt ? planned(post.scheduledAt) : indiaInput(slot ?? null)} className="input w-auto py-1 text-xs" />
                      <SubmitButton permission="publish_content" name="action" value="approve" className="btn-primary btn-sm disabled:opacity-50" blockedReason={blocked}>Approve</SubmitButton>
                    </>
                  )}
                  {post.status === "scheduled" && <SubmitButton permission="publish_content" name="action" value="unschedule" className="btn btn-sm">Unschedule</SubmitButton>}
                  <SubmitButton permission="publish_content" name="action" value="publish" className="btn btn-sm disabled:opacity-50" blockedReason={blocked} confirm="Publish now?">Publish now</SubmitButton>
                  <Link href={`${here}${here.includes("?") ? "&" : "?"}edit=${post.id}`} className="btn btn-sm">Edit</Link>
                  {post.externalRef
                    ? <SubmitButton name="action" value="reject" className="btn-danger btn-sm" confirm="Reject this post? It will not go out.">Reject</SubmitButton>
                    : <SubmitButton permission="delete_content" name="action" value="delete" className="btn-danger btn-sm" confirm="Delete this post?">Delete</SubmitButton>}
                </form>
                );
              })()}
            </article></PostRow>
  );
  const list = !posts.length ? <p className="text-sm text-gray-500">{empty}</p> : <div className="post-list">
    {posts.slice(0, SHOWN).map(row)}
    {posts.length > SHOWN && <details className="post-rest"><summary>Show {posts.length - SHOWN} more</summary>{posts.slice(SHOWN).map(row)}</details>}
  </div>;
  if (title === "Published") return posts.length ? <Fold title={title} hint={`${posts.length} in these dates`} className="mt-4">{list}</Fold> : null;
  return <Card id={title.startsWith("Needs") ? "approval" : "scheduled"} title={posts.length ? `${title} (${posts.length})` : title} className="mt-6">{list}</Card>;
}

function OutcomeLine({ results }: { results: Record<string, unknown> }) {
  const r = results as { outcome3?: Record<string, PostOutcome>; outcome14?: Record<string, PostOutcome> };
  const show = (label: string, o?: Record<string, PostOutcome>) => {
    if (!o) return null;
    const vals = Object.values(o);
    const ok = vals.filter((v) => v.likes !== undefined);
    if (!ok.length) return <p className="mt-1 text-xs text-slate-500">{label}: could not read results{vals[0]?.note ? ` (${vals[0].note})` : ""}</p>;
    const likes = ok.reduce((a, v) => a + (v.likes ?? 0), 0), comments = ok.reduce((a, v) => a + (v.comments ?? 0), 0);
    const reachVals = ok.map((v) => v.reach).filter((v): v is number => typeof v === "number");
    return <p className="mt-1 text-xs text-slate-600">{label}: {likes} likes · {comments} comments · {reachVals.length ? `${reachVals.reduce((a, b) => a + b, 0)} reach` : "reach unavailable"} · score {ok.reduce((a, v) => a + engagementScore(v), 0)}</p>;
  };
  return <>{show("Day 3", r.outcome3)}{show("Day 14", r.outcome14)}</>;
}
