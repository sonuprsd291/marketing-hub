import "server-only";
import { eq } from "drizzle-orm";
import { db, clients, type SocialPost } from "./db";
import { checkPost, type PostInput, type PostIssue } from "./social-check";
import { socialBanned } from "./social-settings";
import { getLink } from "./client-integrations";
import { fileFacts } from "./post-media";

/** Checks a post against its client's connections and banned words. */
export async function postIssues(post: PostInput & { clientId: string }): Promise<PostIssue[]> {
  const c = await db.query.clients.findFirst({ where: eq(clients.id, post.clientId) });
  if (!c) return [{ level: "block", code: "no_client", message: "Client not found" }];
  return checkPost(post, { facebookPageId: c.facebookPageId, instagramAccountId: c.instagramAccountId, linkedinOrgId: (await getLink(c.id, "linkedin"))?.config.orgId ?? null, banned: await socialBanned(c.id) });
}
export const postIssuesFor = async (p: SocialPost) => postIssues({ clientId: p.clientId, content: p.content, platforms: p.platforms, imageUrl: p.imageUrl, link: p.link, kind: p.kind, files: await fileFacts(p) });
