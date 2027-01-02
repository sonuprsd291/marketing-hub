import "server-only";
import { customerNotes } from "./local-growth";
import { and, asc, desc, eq, gte, inArray, lt, lte, max, ne, or, sql } from "drizzle-orm";
import { aiJson, brandContext } from "./ai";
import { learnedContext } from "./ai-learning";
import { today } from "./dates";
import { db, gbpItems, gbpProducts, mediaUploads, type Client, type GbpItem } from "./db";
import { pageFor, profileKeywordPlan, keywordNotes, savedServices } from "./gbp-keywords";
import { BUTTONS, checkPhoto, cleanPost, cleanProduct, postBody, weeklySlots, type Button, type ItemData, type PhotoCategory, type PhotoData, type PostData, type ProductInput } from "./gbp-items-rules";
import { FACTS, placeOf, plainError, profilePlaces } from "./gbp-profile";
import { serviceTitle, valuesOf } from "./gbp-profile-rules";
import { gbpAddPhoto, gbpAddPost, gbpDelete, gbpEditable } from "./integrations/google-business";
import { mediaUrl, sniffImage } from "./media";

/** Posts and photos for a Google Business Profile, and products to add by hand. Nothing reaches Google before a person approves it. */

/** Keeps an uploaded picture in the Hub until Google has fetched it. */
export async function savePhoto(clientId: string, file: unknown): Promise<string | null> {
  if (!(file instanceof File) || !file.size) return null;
  const data = Buffer.from(await file.arrayBuffer()), type = sniffImage(data);
  if (!type) throw new Error("Only JPG and PNG photos work on Google.");
  checkPhoto(data);
  const [row] = await db.insert(mediaUploads).values({ clientId, filename: file.name.slice(0, 120), contentType: type, size: file.size, data }).returning({ id: mediaUploads.id });
  return row.id;
}

export async function draftItem(c: Client, locations: string[], kind: GbpItem["kind"], data: ItemData, o: { mediaId?: string | null; at?: Date | null; source?: string } = {}) {
  const linked = new Set((await profilePlaces(c.id)).map((p) => p.id)), ids = [...new Set(locations)];
  if (!ids.length || ids.some((id) => !linked.has(id))) throw new Error("That location isn't linked to this client any more.");
  await db.insert(gbpItems).values(ids.map((location) => ({ clientId: c.id, location, kind, data, mediaId: o.mediaId ?? null, scheduledAt: o.at ?? null, source: o.source ?? "person" })));
  return ids.length;
}

/** Waiting for approval, approved for later, and sent in the last 60 days, for branches still linked. */
export async function itemsOf(clientId: string, kind?: GbpItem["kind"]) {
  const [rows, places] = await Promise.all([
    db.select().from(gbpItems).where(and(eq(gbpItems.clientId, clientId), kind ? eq(gbpItems.kind, kind) : undefined, or(ne(gbpItems.status, "live"), gte(gbpItems.sentAt, new Date(Date.now() - 60 * 86400000))))).orderBy(asc(gbpItems.scheduledAt), desc(gbpItems.createdAt)).limit(300),
    profilePlaces(clientId),
  ]);
  const named = rows.flatMap((r) => { const p = places.find((x) => x.id === r.location); return p ? [{ ...r, later: !!r.scheduledAt && r.scheduledAt.getTime() > Date.now(), label: places.length > 1 ? p.short : null }] : []; });
  return { waiting: named.filter((r) => r.status === "draft"), planned: named.filter((r) => r.status === "approved" || r.status === "sending"), sent: named.filter((r) => r.status === "live").sort((a, b) => b.sentAt!.getTime() - a.sentAt!.getTime()) };
}
export type NamedItem = Awaited<ReturnType<typeof itemsOf>>["waiting"][number];

/** Sends one approved item. The status is claimed first, so two runs can never post it twice. */
async function send(id: string) {
  const [row] = await db.update(gbpItems).set({ status: "sending", sentAt: new Date() }).where(and(eq(gbpItems.id, id), eq(gbpItems.status, "approved"))).returning();
  if (!row) throw new Error("This is no longer waiting to be sent.");
  try {
    const { place, all } = await placeOf(row.clientId, row.location), url = row.mediaId ? mediaUrl(row.mediaId) : null;
    if (url && !url.startsWith("https://")) throw new Error("Google can't fetch photos from this Hub: its address (APP_URL) must start with https://.");
    // Dates may have passed while it waited.
    const made = row.kind === "photo" ? await gbpAddPhoto(place.location, (row.data as PhotoData).category, url!) : await gbpAddPost(place.location, postBody(cleanPost(row.data as PostData, today()), all.length > 1 ? place.short : null, url));
    await db.update(gbpItems).set({ status: "live", error: null, googleName: made.name ?? null }).where(eq(gbpItems.id, id));
  } catch (e) {
    // Back to the approval list with the reason, so nobody has to look for it.
    await db.update(gbpItems).set({ status: "draft", sentAt: null, error: plainError(e) }).where(eq(gbpItems.id, id));
    throw new Error(`Google refused it: ${plainError(e)}`);
  }
}

/** Approves a post or photo: it goes out now, or at its time. */
export async function approveItem(clientId: string, id: string, by: string): Promise<{ later: Date | null; kind: GbpItem["kind"] }> {
  const [row] = await db.update(gbpItems).set({ status: "approved", approvedBy: by, error: null }).where(and(eq(gbpItems.id, id), eq(gbpItems.clientId, clientId), eq(gbpItems.status, "draft"))).returning();
  if (!row) throw new Error("This draft is no longer waiting.");
  if (row.scheduledAt && row.scheduledAt.getTime() > Date.now()) return { later: row.scheduledAt, kind: row.kind };
  await send(id);
  return { later: null, kind: row.kind };
}
/** Approved posts whose time has come. Runs with the other scheduled posts. */
export async function publishDueItems(now = new Date()) {
  // Cut off mid-send: Google may or may not have it, so a person looks before it is sent again.
  await db.update(gbpItems).set({ status: "draft", error: "Sending was cut off. Check Google before you approve it again." }).where(and(eq(gbpItems.status, "sending"), lt(gbpItems.sentAt, new Date(now.getTime() - 15 * 60000))));
  const due = await db.select({ id: gbpItems.id }).from(gbpItems).where(and(eq(gbpItems.status, "approved"), or(sql`${gbpItems.scheduledAt} is null`, lte(gbpItems.scheduledAt, now)))).orderBy(asc(gbpItems.scheduledAt)).limit(20);
  let sent = 0; const errors: string[] = [];
  for (const d of due) try { await send(d.id); sent++; } catch (e) { errors.push(plainError(e)); }
  return { sent, errors };
}

const own = (clientId: string, id: string) => and(eq(gbpItems.id, id), eq(gbpItems.clientId, clientId));
export async function savePost(clientId: string, id: string, data: PostData, at: Date | null, mediaId: string | null) {
  const r = await db.update(gbpItems).set({ data, scheduledAt: at, error: null, ...(mediaId ? { mediaId } : {}) }).where(and(own(clientId, id), eq(gbpItems.kind, "post"), eq(gbpItems.status, "draft"))).returning({ id: gbpItems.id });
  if (!r.length) throw new Error("This draft is no longer waiting.");
}
/** Adds, changes or (with null) removes a post's image. An approved post goes back to the approval list: what was approved has changed. */
export async function setPostImage(clientId: string, id: string, mediaId: string | null) {
  const r = await db.update(gbpItems).set({ mediaId, status: "draft", approvedBy: null, error: null }).where(and(own(clientId, id), eq(gbpItems.kind, "post"), inArray(gbpItems.status, ["draft", "approved"]))).returning({ id: gbpItems.id });
  if (!r.length) throw new Error("This post is no longer waiting, so its image can't change here.");
}
/** Drafts and posts planned for later: nothing on Google changes. */
export const discardItem = (clientId: string, id: string) => db.delete(gbpItems).where(and(own(clientId, id), inArray(gbpItems.status, ["draft", "approved"])));

/** Takes a photo or post off Google. Only ones on a linked branch of this client. */
export async function removeFromGoogle(clientId: string, name: string) {
  const place = (await profilePlaces(clientId)).find((p) => name.startsWith(`${p.location}/`));
  if (!place || !/\/(media|localPosts)\/[\w-]+$/.test(name) || name.slice(place.location.length + 1).split("/").length !== 2) throw new Error("That isn't on a location linked to this client.");
  await gbpDelete(name);
  await db.delete(gbpItems).where(and(eq(gbpItems.clientId, clientId), eq(gbpItems.googleName, name)));
}
export const tidyItems = () => db.delete(gbpItems).where(and(eq(gbpItems.status, "live"), lt(gbpItems.sentAt, new Date(Date.now() - 365 * 86400000))));

async function context(c: Client, id: string) {
  const { place } = await placeOf(c.id, id), raw = await gbpEditable(id), values = valuesOf(raw, today()), [plan, saved] = await Promise.all([profileKeywordPlan(c, id, values), savedServices(c.id)]);
  return { raw, plan, facts: `${brandContext(c)}\nBranch: ${place.title}, ${place.address}\nMain category: ${values.categories.primary?.displayName ?? "not set"}\nServices: ${[...new Set([...values.services.map(serviceTitle), ...saved.map((s) => s.name)])].slice(0, 60).join(", ") || "none"}${await customerNotes(c.id)}` };
}

/** AI writes posts from the client's saved facts and keywords, one a week. All of them wait for approval. */
export async function writePosts(c: Client, id: string, n: number, notes: string) {
  const { raw, plan, facts } = await context(c, id), used = await db.select({ data: gbpItems.data }).from(gbpItems).where(and(eq(gbpItems.clientId, c.id), eq(gbpItems.kind, "post"))).orderBy(desc(gbpItems.createdAt)).limit(12);
  const [last] = await db.select({ at: max(gbpItems.scheduledAt) }).from(gbpItems).where(and(eq(gbpItems.clientId, c.id), eq(gbpItems.location, id), eq(gbpItems.kind, "post")));
  const out = await aiJson<{ posts?: { text?: unknown; button?: unknown; keyword?: unknown }[] }>(
    `Write ${n} Google Business Profile posts, each about a different service or customer question. ${FACTS} 300 to 900 characters each. The first sentence must say what the post is about, because only that shows at first. Short paragraphs, no hashtags, no greeting. Choose "button" from LEARN_MORE, CALL${raw.phoneNumbers?.primaryPhone ? "" : " (not available here)"} and "keyword" from the searches listed, the one the post answers, or "". Return {"posts":[{"text":"...","button":"LEARN_MORE","keyword":"..."}]}.`,
    `${facts}\nNotes from the team: ${notes || "none"}${keywordNotes(plan)}\nPosts already written, don't repeat them:\n${used.map((u) => `- ${(u.data as PostData).text.slice(0, 120)}`).join("\n") || "none"}${await learnedContext(c.id, "gmb_post")}`, 900 * n + 400, { timeoutMs: 150000, feature: "Google Business" });
  const posts = (out.posts ?? []).flatMap((p) => {
    const url = pageFor(c, plan, String(p.keyword ?? "")) ?? raw.websiteUri ?? c.website ?? "", want = String(p.button ?? "") as Button;
    const button: Button = want === "CALL" && raw.phoneNumbers?.primaryPhone ? "CALL" : url && want in BUTTONS && want !== "" && want !== "CALL" ? want : url ? "LEARN_MORE" : "";
    try { return [cleanPost({ text: String(p.text ?? ""), button, url }, today())]; } catch { return []; }
  }).slice(0, n);
  if (!posts.length) throw new Error("AI returned no post Google would accept. Try again.");
  const slots = weeklySlots(posts.length, last?.at ?? null);
  for (const [i, p] of posts.entries()) await draftItem(c, [id], "post", p, { at: slots[i], source: "ai" });
  return posts.length;
}

// ── Products (added on Google by hand) ───────────────────────────────────────
export const productsOf = (clientId: string) => db.select().from(gbpProducts).where(eq(gbpProducts.clientId, clientId)).orderBy(asc(gbpProducts.createdAt)).limit(200);
export async function saveProduct(clientId: string, id: string | null, p: ProductInput, mediaId: string | null) {
  // Changed text has to be copied to Google again.
  if (id) { const r = await db.update(gbpProducts).set({ ...p, doneAt: null, ...(mediaId ? { mediaId } : {}) }).where(and(eq(gbpProducts.id, id), eq(gbpProducts.clientId, clientId))).returning({ id: gbpProducts.id }); if (!r.length) throw new Error("This product is gone."); }
  else await db.insert(gbpProducts).values({ clientId, ...p, mediaId });
}
export const markProduct = (clientId: string, id: string, done: boolean) => db.update(gbpProducts).set({ doneAt: done ? new Date() : null }).where(and(eq(gbpProducts.id, id), eq(gbpProducts.clientId, clientId)));
export const deleteProduct = (clientId: string, id: string) => db.delete(gbpProducts).where(and(eq(gbpProducts.id, id), eq(gbpProducts.clientId, clientId)));

export async function writeProducts(c: Client, id: string, notes: string) {
  const { raw, plan, facts } = await context(c, id), have = await productsOf(c.id), names = new Set(have.map((p) => p.name.toLowerCase()));
  const out = await aiJson<{ products?: { name?: unknown; category?: unknown; description?: unknown; keyword?: unknown }[] }>(
    `Prepare products for the Products section of a Google Business Profile: up to 8 things this business truly sells, most important first. ${FACTS} "name": up to 58 characters, what a customer would call it. "category": two or three words that group products, the same words for related ones. "description": 200 to 600 characters: what it is, sizes or options from the facts, who it is for, how to order. No price. "keyword": the search it answers from the list, or "". Return {"products":[{"name":"...","category":"...","description":"...","keyword":"..."}]}.`,
    `${facts}\nNotes from the team: ${notes || "none"}${keywordNotes(plan)}\nAlready prepared, leave these out: ${have.map((p) => p.name).join(", ") || "none"}`, 4000, { timeoutMs: 150000, feature: "Google Business" });
  const made = (out.products ?? []).flatMap((p) => { try { const x = cleanProduct({ name: String(p.name ?? ""), category: String(p.category ?? ""), description: String(p.description ?? ""), link: pageFor(c, plan, String(p.keyword ?? "")) ?? raw.websiteUri ?? c.website ?? "" }); return names.has(x.name.toLowerCase()) || !names.add(x.name.toLowerCase()) ? [] : [x]; } catch { return []; } }).slice(0, 8);
  if (!made.length) throw new Error("AI found no further products in the client's details. Add what they sell to the client profile, or type it as a note.");
  await db.insert(gbpProducts).values(made.map((p) => ({ clientId: c.id, ...p, source: "ai" })));
  return made.length;
}
/** A product as a post and as a product photo: the two ways the Hub itself can show it on Google. */
export async function productToGoogle(c: Client, productId: string, location: string, as: "post" | "photo") {
  const p = (await productsOf(c.id)).find((x) => x.id === productId);
  if (!p) throw new Error("This product is gone.");
  if (as === "photo") { if (!p.mediaId) throw new Error("Add a photo to the product first."); return draftItem(c, [location], "photo", { category: "PRODUCT" satisfies PhotoCategory }, { mediaId: p.mediaId }); }
  return draftItem(c, [location], "post", cleanPost({ text: `${p.name}\n\n${p.description}`, button: p.link ? "LEARN_MORE" : "", url: p.link }, today()), { mediaId: p.mediaId });
}
