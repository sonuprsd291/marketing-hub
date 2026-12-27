import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNull, lt, lte, or } from "drizzle-orm";
import { offers } from "../client-services";
import { addDays } from "date-fns";
import { db, clients, socialPosts, type Client, type SocialPost } from "../db";
import { aiJson, brandContext } from "../ai";
import { learnedContext } from "../ai-learning";
import { deleteMedia, mediaIdOf } from "../media";
import { safeFetch } from "../safe-fetch";
import { postIssuesFor, postIssues } from "../social-guard";
import { blockerText, suggestSlot } from "../social-check";
import { socialAutoOn } from "../social-settings";
import { clientBestHour } from "../social-outcomes";
import { metaPostingApi } from "../integrations/meta";
import { checkMetaPermissions } from "../meta-permissions";
import { publishFacebook, publishInstagram, type Live, type MetaPost, type Work } from "../meta-publish";
import { LOCK_MINUTES, NEEDED_PERMISSIONS, outcomeText, permissionText, PLATFORM_LABEL, Refused, RETRY_MINUTES, StillWorking, verdict } from "../social-publish-rules";
import { freshTries } from "../social-approve";
import { metaPostFor } from "../post-media";
import { publishToLinkedin } from "../integrations/linkedin";
import { getLink } from "../client-integrations";

export const PLATFORMS = ["facebook", "instagram", "linkedin"] as const;
export type Platform = (typeof PLATFORMS)[number];

/** Fetch a page and reduce it to readable text for repurposing. */
export async function fetchPageText(url: string) {
  const res = await safeFetch(url, { headers: { "User-Agent": "MarketingHubBot/1.0" }, cache: "no-store" });
  if (!res.ok) throw new Error(`Could not fetch ${url} (${res.status})`);
  const html = await res.text();
  const title = /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1]?.trim() ?? "";
  const ogImage = /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i.exec(html)?.[1] ?? null;
  const text = html
    .replace(/<(script|style|nav|footer|header|noscript)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 5000);
  return { title, text, ogImage };
}

/** Generate a batch of social posts from a topic or a URL (e.g. a new blog post). */
export async function generateSocialPosts(
  clientId: string,
  input: { topic?: string; url?: string; count: number; platforms: Platform[]; allowScheduling?:boolean },
) {
  const c = await db.query.clients.findFirst({ where: eq(clients.id, clientId) });
  if (!c) throw new Error("Client not found");
  let source = input.topic ?? "";
  let image: string | null = null;
  if (input.url) {
    const page = await fetchPageText(input.url);
    source = `Repurpose this page into social posts.\nURL: ${input.url}\nTitle: ${page.title}\nContent: ${page.text}`;
    image = page.ogImage;
  }
  if (!source.trim()) throw new Error("Give a topic or a URL");
  const count = Math.min(Math.max(input.count, 1), 10);

  const res = await aiJson<{ posts: { content: string; angle?: string; visualBrief?: string }[] }>(
    `You are a social media manager. Write ${count} distinct, ready-to-publish posts for ${input.platforms.join(" and ")}.
Each post: strong hook in the first line, value in the middle, one clear call to action, 3-6 relevant hashtags at the end.
Vary the angle (tip, story, question, stat, behind-the-scenes, offer). Match the brand voice. 60-180 words each.
${input.url ? "Mention that the full article is at the link in bio / below." : ""}
Include a concrete visual brief for each post (subject, composition, suggested overlay text and format). Do not claim an image was generated.
Return JSON {"posts":[{"content","angle","visualBrief"}]}.`,
    `${brandContext(c)}\n\n${source}${await learnedContext(c.id, "social_post")}`,
    3000,
  );

  // Drafts land for approval. With auto mode on (per client, default off) only posts that pass every check are scheduled.
  const auto = offers(c, "social") && (c.autoPublishSocial || (await socialAutoOn(c.id))) && input.allowScheduling !== false;
  const platformsFor = input.platforms.filter((pl) => pl !== "instagram" || image).length ? input.platforms.filter((pl) => pl !== "instagram" || image) : input.platforms;
  const taken = auto
    ? (await db.select({ at: socialPosts.scheduledAt }).from(socialPosts).where(and(eq(socialPosts.clientId, c.id), eq(socialPosts.status, "scheduled")))).flatMap((r) => (r.at ? [r.at] : []))
    : [];
  const hour = auto ? await clientBestHour(c.id) : null;
  const rows = [];
  for (const p of res.posts.slice(0, count)) {
    const row = {
      clientId: c.id,
      // Instagram cannot publish without an image, so AI drafts without one target the other platforms only.
      platforms: platformsFor,
      content: p.content.trim(),
      imageUrl: image,
      link: input.url ?? null,
      source: "ai",
      // aiOriginal: what the AI wrote, so an edit before approval can teach later drafts.
      results: { angle: p.angle ?? "", visualBrief: p.visualBrief ?? "", aiOriginal: p.content.trim() } as Record<string, unknown>,
      status: "draft" as "draft" | "scheduled",
      scheduledAt: null as Date | null,
    };
    if (auto && !blockerText(await postIssues(row))) {
      const slot = suggestSlot(taken, addDays(new Date(), 0), hour, 330);
      taken.push(slot);
      row.status = "scheduled";
      row.scheduledAt = slot;
      row.results = { ...row.results, autoScheduled: true };
    }
    rows.push(row);
  }
  return db.insert(socialPosts).values(rows).returning();
}

type Saved = Record<string, unknown> & {
  work?: Partial<Record<Platform, Work>>; tries?: Partial<Record<Platform, number>>; next?: Partial<Record<Platform, string>>;
};
const lockEnd = () => new Date(Date.now() + LOCK_MINUTES * 60000);
class LockLost extends Error {}

/**
 * Takes a post for this run. One database statement, so of two runs at the same moment only one gets it.
 * `direct` is a person pressing Publish now; otherwise only approved posts whose time has come are taken.
 */
async function claim(id: string, direct: boolean): Promise<SocialPost | null> {
  const now = new Date(), free = or(isNull(socialPosts.lockedUntil), lt(socialPosts.lockedUntil, now));
  const [row] = await db.update(socialPosts)
    .set({ status: "publishing", lockToken: randomUUID(), lockedUntil: lockEnd(), retryAt: null, error: null, ...(direct ? { scheduledAt: now } : {}) })
    .where(and(eq(socialPosts.id, id), direct
      ? or(inArray(socialPosts.status, ["draft", "scheduled", "failed"]), and(eq(socialPosts.status, "publishing"), free))
      : or(and(eq(socialPosts.status, "scheduled"), lte(socialPosts.scheduledAt, now)), and(eq(socialPosts.status, "publishing"), free, or(isNull(socialPosts.retryAt), lte(socialPosts.retryAt, now))))))
    .returning();
  return row ?? null;
}

/** Publishes one post, or carries on where the last run stopped. Each platform keeps its own result; one that is live is never posted again. */
async function publishClaimed(post: SocialPost, waitMs: number): Promise<SocialPost> {
  const saved: Saved = { ...post.results }, mine = and(eq(socialPosts.id, post.id), eq(socialPosts.lockToken, post.lockToken!));
  const work: Partial<Record<Platform, Work>> = { ...saved.work }, tries = { ...saved.tries }, next = { ...saved.next };
  const pack = () => ({ ...saved, work, tries, next });
  const save = async () => {
    const ok = await db.update(socialPosts).set({ results: pack(), lockedUntil: lockEnd() }).where(mine).returning({ id: socialPosts.id });
    if (!ok.length) throw new LockLost();
  };
  const finish = async (set: Partial<typeof socialPosts.$inferInsert>) => (await db.update(socialPosts).set({ lockToken: null, lockedUntil: null, ...set }).where(mine).returning())[0] ?? post;

  const c = await db.query.clients.findFirst({ where: eq(clients.id, post.clientId) });
  const blocked = c ? blockerText(await postIssuesFor(post)) : "Client not found";
  if (!c || blocked) return finish({ status: "failed", error: blocked, failedAt: new Date() });

  const platforms = post.platforms as Platform[], live = (p: Platform) => Boolean((saved[p] as { id?: string } | undefined)?.id);
  const problems: string[] = [];
  const deadline = Date.now() + waitMs;
  let again = false, waiting = false, files: MetaPost | undefined;
  for (const p of platforms) {
    if (live(p)) continue;
    const before = saved[p] as { error?: string; final?: boolean } | undefined;
    if (before?.final) { problems.push(before.error!); continue; }
    if (next[p] && Date.parse(next[p]!) > Date.now()) { again = true; continue; }
    const w: Work = work[p] = work[p] ?? { frames: [] };
    try {
      files ??= await metaPostFor(post);
      const done = await publishOne(c, p, files, post, { work: w, save, deadline });
      saved[p] = { id: done.id, ...(done.ids.length > 1 ? { ids: done.ids } : {}), url: done.url, at: new Date().toISOString(), ...(w.note ? { note: w.note } : {}) };
      delete work[p]; delete tries[p]; delete next[p];
    } catch (e) {
      if (e instanceof LockLost) return (await db.query.socialPosts.findFirst({ where: eq(socialPosts.id, post.id) })) ?? post;
      if (e instanceof StillWorking) { waiting = true; continue; }
      const v = verdict(p, e), n = (tries[p] ?? 0) + 1;
      if (v.kind === "temporary" && n <= RETRY_MINUTES.length) {
        tries[p] = n; next[p] = new Date(Date.now() + RETRY_MINUTES[n - 1] * 60000).toISOString(); saved[p] = { error: v.text };
        again = true;
      } else {
        const unsure = w.frames.some((f) => f.sentAt && !f.id), part = w.frames.filter((f) => f.id).length, total = files?.files.length ?? 0;
        const text = v.kind === "permission" && p !== "linkedin" ? permissionText(p, await missingFor(p))
          : v.kind === "temporary" ? (unsure ? `${PLATFORM_LABEL[p]} did not confirm the post. Look at the page before you approve it again.` : `${v.text} The Hub tried ${n} times.`) : v.text;
        const error = part ? `${PLATFORM_LABEL[p]} posted ${part} of ${total} Story files. ${text}` : text;
        saved[p] = { error, final: true }; problems.push(error);
      }
    }
    await save().catch(() => {});
  }
  if (waiting || again) {
    const soonest = Math.min(...Object.values(next).map((t) => Date.parse(t!)).filter((t) => t > Date.now()));
    return finish({ results: pack(), retryAt: waiting || !Number.isFinite(soonest) ? null : new Date(soonest) });
  }
  const { work: _w, tries: _t, next: _n, ...clean } = pack();
  if (problems.length) return finish({ status: "failed", results: { ...clean, work }, error: outcomeText(platforms.filter(live), problems), failedAt: new Date() });
  // An uploaded picture kept in the database is only needed until the platforms have fetched it.
  const { mediaId: _m, ...rest } = clean as Record<string, unknown>, mediaId = mediaIdOf(clean);
  const row = await finish({ status: "published", error: null, failedAt: null, publishedAt: new Date(), ...(mediaId ? { imageUrl: null, results: { ...rest, imageRemoved: true } } : { results: clean }) });
  if (mediaId) await deleteMedia(mediaId);
  return row;
}

/** Which of the permissions this platform needs are not on the Hub's Meta token. */
async function missingFor(p: "facebook" | "instagram") {
  const { granted } = await checkMetaPermissions().catch(() => ({ granted: null }));
  return granted ? NEEDED_PERMISSIONS[p].filter((x) => !granted.has(x)) : [];
}

async function publishOne(c: Client, platform: Platform, files: MetaPost, post: SocialPost, run: { work: Work; save: () => Promise<void>; deadline: number }): Promise<Live> {
  if (platform === "linkedin") return publishLinkedinOnce(c, post, run);
  if (platform === "facebook") {
    if (!c.facebookPageId) throw new Refused("No Facebook Page is connected for this client.");
    return publishFacebook({ ...run, api: await metaPostingApi(c.facebookPageId), account: c.facebookPageId }, files);
  }
  if (!c.instagramAccountId) throw new Refused("No Instagram account is connected for this client.");
  return publishInstagram({ ...run, api: await metaPostingApi(c.facebookPageId), account: c.instagramAccountId }, files);
}

/** LinkedIn gives no way to ask whether a lost post went out, so it is tried once per approval. */
async function publishLinkedinOnce(c: Client, post: SocialPost, run: { work: Work; save: () => Promise<void> }): Promise<Live> {
  const unsure = "LinkedIn did not confirm the post. Look at the page before you approve it again.";
  const org = (await getLink(c.id, "linkedin"))?.config.orgId;
  if (!org) throw new Refused("No LinkedIn page is linked to this client.");
  const f = run.work.frames[0] ??= {};
  if (f.sentAt) { delete f.sentAt; throw new Refused(unsure); }
  f.sentAt = new Date().toISOString();
  await run.save();
  try { const id = await publishToLinkedin(org, { text: post.content, link: post.link, imageUrl: post.imageUrl }); return { id, ids: [id], url: id.startsWith("urn:") ? `https://www.linkedin.com/feed/update/${id}` : null }; }
  catch (e) { delete f.sentAt; const v = verdict("linkedin", e); throw new Refused(v.kind === "temporary" ? unsure : v.text); }
}

/** A person pressed Publish now. Videos may still be processing when this returns ("publishing"); the job finishes them. */
export async function publishPost(post: Pick<SocialPost, "id">): Promise<SocialPost> {
  const row = await claim(post.id, true);
  if (!row) { const now = await db.query.socialPosts.findFirst({ where: eq(socialPosts.id, post.id) }); if (!now) throw new Error("Post not found"); return now; }
  return publishClaimed({ ...row, results: freshTries(row.results) }, 20000);
}

/** Publishes every approved post whose time has come, and carries on with unfinished ones. Safe to run twice at once. */
export async function publishDuePosts(waitMs = 45000) {
  const now = new Date();
  const due = await db.select({ id: socialPosts.id }).from(socialPosts).innerJoin(clients, eq(clients.id, socialPosts.clientId))
    .where(and(eq(clients.active, true), or(and(eq(socialPosts.status, "scheduled"), lte(socialPosts.scheduledAt, now)), and(eq(socialPosts.status, "publishing"), or(isNull(socialPosts.lockedUntil), lt(socialPosts.lockedUntil, now)), or(isNull(socialPosts.retryAt), lte(socialPosts.retryAt, now))))))
    .orderBy(asc(socialPosts.scheduledAt)).limit(100);
  const out = { published: 0, failed: 0, waiting: 0 }, stop = Date.now() + Math.max(waitMs * 2, 60000);
  // A few at a time, so one video that is still processing does not hold up the others.
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let d = due.shift(); d && Date.now() < stop; d = due.shift()) {
      try {
        const post = await claim(d.id, false);
        if (!post) continue; // another run has it, or it was changed meanwhile
        const r = await publishClaimed(post, waitMs);
        if (r.status === "published") out.published++; else if (r.status === "failed") out.failed++; else out.waiting++;
      } catch { out.failed++; /* the lock runs out and the next run carries on */ }
    }
  }));
  return out;
}

export async function postsByStatus(statuses: SocialPost["status"][]) {
  return db.select().from(socialPosts).where(inArray(socialPosts.status, statuses));
}
