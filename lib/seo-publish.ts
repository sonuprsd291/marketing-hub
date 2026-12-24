import "server-only";
import { adviceOf } from "./advice";
import { eq } from "drizzle-orm";
import { db, contentIdeas } from "./db";
import { getConnection, shopifyFor } from "./site-connections";

type Applied = { provider: "shopify"; targetId: string; kind: string; at: string; before: { title: string; description: string }; after: { title: string; description: string }; undoneAt?: string };

const clean = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();

/** Pushes an approved title/meta rewrite to the live Shopify page and records before/after so it can be undone. */
export async function applySeoToSite(ideaId: string) {
  const idea = await db.query.contentIdeas.findFirst({ where: eq(contentIdeas.id, ideaId) });
  if (!idea || idea.type !== "ctr_fix") throw new Error("Only title and meta rewrites can be applied to a website.");
  if (idea.status === "new" || idea.status === "dismissed") throw new Error("Approve this item before applying it.");
  const data = idea.data as { page?: string; title?: string; metaDescription?: string; applied?: Applied };
  if (data.applied && !data.applied.undoneAt) throw new Error("This change was already applied.");
  const title = clean(data.title), description = clean(data.metaDescription);
  if (!data.page || !title || !description) throw new Error("This item has no page, title or description to apply.");
  if (title.length > 70 || description.length > 320) throw new Error("The title (max 70) or description (max 320) is too long. Edit it first.");
  const bad = (await adviceOf(idea.clientId)).check({ title: `${title}\n${description}`, keywords: idea.keywords, page: data.page });
  if (bad.length) throw new Error(`Not applied: this breaks the client's rules. ${bad[0].text}`);
  const conn = await getConnection(idea.clientId, "shopify");
  if (!conn) throw new Error("Direct publishing works for Shopify stores. Connect Shopify for this client, or copy the text to your website manually.");
  const shop = shopifyFor(conn);
  const path = new URL(data.page, `https://${conn.siteUrl}`).pathname;
  const target = await shop.findSeoTarget(path);
  if (!target) throw new Error(`No Shopify product, collection, page or blog article matches ${path}. Copy the text to your website manually.`);
  const before = await shop.getSeo(target.id);
  await shop.setSeo(target.id, { title, description });
  const applied: Applied = { provider: "shopify", targetId: target.id, kind: target.kind, at: new Date().toISOString(), before, after: { title, description } };
  const next: Record<string, unknown> = { ...idea.data, applied, doneAt: applied.at };
  delete next.outcome; delete next.outcome28;
  await db.update(contentIdeas).set({ status: "done", data: next }).where(eq(contentIdeas.id, idea.id));
  return { target: target.title };
}

export async function undoSeoApply(ideaId: string) {
  const idea = await db.query.contentIdeas.findFirst({ where: eq(contentIdeas.id, ideaId) });
  const data = (idea?.data ?? {}) as { applied?: Applied };
  if (!idea || !data.applied || data.applied.undoneAt) throw new Error("Nothing to undo.");
  const conn = await getConnection(idea.clientId, "shopify");
  if (!conn) throw new Error("Shopify is not connected for this client.");
  await shopifyFor(conn).setSeo(data.applied.targetId, data.applied.before);
  const next: Record<string, unknown> = { ...idea.data, applied: { ...data.applied, undoneAt: new Date().toISOString() } };
  delete next.outcome; delete next.outcome28; delete next.doneAt;
  await db.update(contentIdeas).set({ status: "approved", data: next }).where(eq(contentIdeas.id, idea.id));
}
