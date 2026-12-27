import "server-only";
import { and, eq, inArray, max, sql } from "drizzle-orm";
import { db, gbpChanges, gbpItems, gbpProducts, type Client } from "./db";
import { profileKeywordPlan } from "./gbp-keywords";
import { writePosts, writeProducts } from "./gbp-items";
import { checklist, photoPlan } from "./gbp-items-rules";
import { plainError, suggestCategories, writeWithAi, type ProfilePlace } from "./gbp-profile";
import { isTracked, valuesOf, type AttributeMeta, type ProfileRaw } from "./gbp-profile-rules";
import { gbpAttributeList, gbpAttributes, gbpEditable, gbpPhotos, gbpPosts } from "./integrations/google-business";
import { today } from "./dates";

/** How complete one profile is, read from Google now. A part Google doesn't answer for is left out instead of called missing. */
export async function profileReport(c: Client, place: ProfilePlace) {
  const [raw, attributes, metas, photos, posts, products, sent] = await Promise.all([
    gbpEditable(place.id), gbpAttributes(place.id).catch(() => null), gbpAttributeList(place.id).catch(() => [] as AttributeMeta[]), gbpPhotos(place.location).catch(() => null), gbpPosts(place.location).catch(() => null),
    db.select({ listed: sql<number>`count(${gbpProducts.doneAt})::int`, all: sql<number>`count(*)::int` }).from(gbpProducts).where(eq(gbpProducts.clientId, c.id)).then((r) => r[0]),
    db.select({ at: max(gbpItems.sentAt) }).from(gbpItems).where(and(eq(gbpItems.clientId, c.id), eq(gbpItems.location, place.id), eq(gbpItems.kind, "post"), eq(gbpItems.status, "live"))).then((r) => r[0]?.at ?? null),
  ]);
  const full: ProfileRaw = { ...raw, attributes: attributes ?? [] }, values = valuesOf(full, today()), keywords = await profileKeywordPlan(c, place.id, values);
  const newest = posts?.map((p) => p.createTime ?? "").sort().at(-1), lastPost = posts ? (newest ? new Date(newest) : sent) : sent ?? undefined;
  const items = checklist({
    values, tracked: isTracked(values.website), keywords, attributes: attributes ? values.attributes.filter((a) => a.value !== null) : null,
    photos: photos ? photoPlan(photos.items.map((p) => ({ category: p.locationAssociation?.category, at: p.createTime }))) : null, lastPost, products: { listed: products.listed, prepared: products.all - products.listed },
  });
  return { raw: full, values, metas, keywords, items };
}

/** AI drafts for everything still missing that it can write from known facts. Each one waits for approval; parts already drafted are left alone. */
export async function optimiseProfile(c: Client, place: ProfilePlace, notes: string) {
  const { items, keywords } = await profileReport(c, place), missing = new Set(items.filter((i) => !i.done).map((i) => i.key));
  const waiting = new Set((await db.select({ edit: gbpChanges.edit }).from(gbpChanges).where(and(eq(gbpChanges.clientId, c.id), eq(gbpChanges.location, place.id), eq(gbpChanges.status, "draft")))).map((r) => r.edit));
  const planned = (await db.select({ id: gbpItems.id }).from(gbpItems).where(and(eq(gbpItems.clientId, c.id), eq(gbpItems.location, place.id), eq(gbpItems.kind, "post"), inArray(gbpItems.status, ["draft", "approved"]))).limit(1)).length > 0;
  const jobs: { label: string; run: () => Promise<unknown> }[] = [];
  if (missing.has("categories") && !waiting.has("categories")) jobs.push({ label: "categories", run: () => suggestCategories(c, place.id, keywords) });
  if ((missing.has("description") || (missing.has("keywords") && !keywords.some((k) => k.usedIn.includes("Description")))) && !waiting.has("description")) jobs.push({ label: "description", run: () => writeWithAi(c, place.id, "description", notes, keywords) });
  if (missing.has("services") && !waiting.has("services")) jobs.push({ label: "services", run: () => writeWithAi(c, place.id, "services", notes, keywords) });
  if (missing.has("posts") && !planned) jobs.push({ label: "4 posts", run: () => writePosts(c, place.id, 4, notes) });
  const products = missing.has("products") && !(await db.select({ id: gbpProducts.id }).from(gbpProducts).where(eq(gbpProducts.clientId, c.id)).limit(1)).length;
  if (products) jobs.push({ label: "products", run: () => writeProducts(c, place.id, notes) });
  if (!jobs.length) throw new Error("AI has nothing left to write here. What is still open needs facts or photos from you.");
  const done: string[] = [], failed: string[] = [];
  (await Promise.allSettled(jobs.map((j) => j.run()))).forEach((r, i) => { if (r.status === "fulfilled") done.push(jobs[i].label); else failed.push(`${jobs[i].label}: ${plainError(r.reason)}`); });
  return { done, failed };
}
