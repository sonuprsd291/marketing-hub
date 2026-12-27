import "server-only";
import { eq } from "drizzle-orm";
import { db, socialPosts, type SocialPost } from "./db";
import { postIssuesFor } from "./social-guard";
import { blockerText } from "./social-check";
import { postVersion, timePassed } from "./post-rules";

/** A reason in plain words why the post stays where it is. */
export class ApproveProblem extends Error {}

/**
 * Approves a waiting post for its time. The one way in, for the Hub's buttons and the connector.
 * `version` is what the person looked at; if the post was replaced since, they must look again.
 */
export async function approvePost(id: string, a: { when: Date | null; version?: string | null; by?: string }): Promise<{ post: SocialPost; before: SocialPost }> {
  return db.transaction(async (tx) => {
    const [post] = await tx.select().from(socialPosts).where(eq(socialPosts.id, id)).for("update");
    if (!post || !["draft", "failed"].includes(post.status)) throw new ApproveProblem(post?.status === "published" ? "This post is already published." : post?.status === "publishing" ? "This post is being published right now." : post?.status === "scheduled" ? "This post is already approved." : "This post is no longer waiting for approval.");
    if (a.version && a.version !== postVersion(post)) throw new ApproveProblem("This post was changed after you opened it. Look at the new version, then approve it.");
    const bad = blockerText(await postIssuesFor(post));
    if (bad) throw new ApproveProblem(`Can’t schedule: ${bad}`);
    const when = a.when ?? post.scheduledAt;
    if (!when) throw new ApproveProblem("Pick a date and time first.");
    if (timePassed(when)) throw new ApproveProblem("That time is in the past. Pick a new date and time.");
    const [row] = await tx.update(socialPosts).set({ status: "scheduled", scheduledAt: when, error: null, failedAt: null, retryAt: null, results: { ...freshTries(post.results), ...(a.by ? { approvedBy: a.by } : {}) } }).where(eq(socialPosts.id, id)).returning();
    return { post: row, before: post };
  });
}

/** Forgets failed tries, so a new approval starts with a full set. What is already live, and steps already done, stay. */
export function freshTries(results: Record<string, unknown> | null) {
  const next: Record<string, unknown> = { ...(results ?? {}) };
  delete next.tries; delete next.next;
  for (const p of ["facebook", "instagram", "linkedin"]) if (next[p] && !(next[p] as { id?: string }).id) delete next[p];
  return next;
}

/** After the text or files changed: steps already done belong to the old version. */
export function withoutWork(results: Record<string, unknown> | null) { const { work: _work, ...rest } = freshTries(results); return rest; }

/** Turns a post down. Posts that came from another app are kept as rejected, so that app can see it. */
export async function rejectPost(id: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [post] = await tx.select().from(socialPosts).where(eq(socialPosts.id, id)).for("update");
    if (!post || !["draft", "failed", "scheduled"].includes(post.status)) return false;
    const { mediaId: _picture, ...results } = post.results;
    await tx.update(socialPosts).set({ status: "rejected", error: null, imageUrl: _picture ? null : post.imageUrl, results }).where(eq(socialPosts.id, id));
    return true;
  });
}
