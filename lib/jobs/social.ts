import { and, eq, inArray, lte } from "drizzle-orm";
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
import { publishToFacebook, publishToInstagram } from "../integrations/meta";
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

export async function publishPost(post: SocialPost) {
  const c = await db.query.clients.findFirst({ where: eq(clients.id, post.clientId) });
  if (!c) throw new Error("Client not found");
  const blocked = blockerText(await postIssuesFor(post));
  if (blocked) {
    const [failed] = await db.update(socialPosts).set({ status: "failed", error: blocked }).where(eq(socialPosts.id, post.id)).returning();
    return failed;
  }
  const results: Record<string, unknown> = { ...(post.results ?? {}) };
  const errors: string[] = [];

  for (const platform of post.platforms as Platform[]) {
    if ((results[platform] as { id?: string })?.id) continue; // already published there
    try {
      const id = await publishOne(c, platform, post);
      results[platform] = { id, at: new Date().toISOString() };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      results[platform] = { error: msg };
      errors.push(`${platform}: ${msg}`);
    }
  }
  const ok = errors.length === 0;
  const [updated] = await db
    .update(socialPosts)
    .set({
      results,
      status: ok ? "published" : "failed",
      error: ok ? null : errors.join(" | "),
      publishedAt: ok ? new Date() : post.publishedAt,
    })
    .where(eq(socialPosts.id, post.id))
    .returning();
  // The uploaded image is only needed until the platforms have fetched it.
  const mediaId = mediaIdOf(results);
  if (ok && mediaId) {
    await deleteMedia(mediaId);
    const { mediaId: _gone, ...rest } = results;
    const [clean] = await db.update(socialPosts).set({ imageUrl: null, results: { ...rest, imageRemoved: true } }).where(eq(socialPosts.id, post.id)).returning();
    return clean;
  }
  return updated;
}

async function publishOne(c: Client, platform: Platform, post: SocialPost) {
  if (platform === "linkedin") {
    const org = (await getLink(c.id, "linkedin"))?.config.orgId;
    if (!org) throw new Error("No LinkedIn page linked to this client");
    return publishToLinkedin(org, { text: post.content, link: post.link, imageUrl: post.imageUrl });
  }
  if (platform === "facebook") {
    if (!c.facebookPageId) throw new Error("No Facebook Page ID on this client");
    return publishToFacebook(c.facebookPageId, { message: post.content, link: post.link, imageUrl: post.imageUrl });
  }
  if (!c.instagramAccountId) throw new Error("No Instagram account ID on this client");
  if (!post.imageUrl) throw new Error("Instagram posts need an image URL");
  return publishToInstagram(c.instagramAccountId, c.facebookPageId, { caption: post.content, imageUrl: post.imageUrl });
}

/** Publish every scheduled post whose time has come. */
export async function publishDuePosts() {
  const due = await db
    .select({ post: socialPosts })
    .from(socialPosts)
    .innerJoin(clients, eq(clients.id, socialPosts.clientId))
    .where(and(eq(clients.active, true), eq(socialPosts.status, "scheduled"), lte(socialPosts.scheduledAt, new Date())));
  const out = { published: 0, failed: 0 };
  for (const { post } of due) {
    const r = await publishPost(post);
    if (r.status === "published") out.published++;
    else out.failed++;
  }
  return out;
}

export async function postsByStatus(statuses: SocialPost["status"][]) {
  return db.select().from(socialPosts).where(inArray(socialPosts.status, statuses));
}
