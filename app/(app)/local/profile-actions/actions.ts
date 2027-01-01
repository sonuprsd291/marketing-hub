"use server";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { today } from "@/lib/dates";
import { db, clients, contentIdeas } from "@/lib/db";
import { acceptOutsideEdits } from "@/lib/gbp-check";
import { approveItem, deleteProduct, discardItem, draftItem, markProduct, productToGoogle, removeFromGoogle, savePhoto, savePost, saveProduct, setPostImage, writePosts, writeProducts } from "@/lib/gbp-items";
import { LISTING_SITES, PHOTO_CATEGORIES, cleanPost, cleanProduct, whenOf, type PhotoCategory, type PostData } from "@/lib/gbp-items-rules";
import { profileKeywordPlan } from "@/lib/gbp-keywords";
import { saveListings } from "@/lib/gbp-listings";
import { optimiseProfile } from "@/lib/gbp-optimise";
import { approveProfileChange, discardProfileChange, draftAttributes, draftHolidaysEverywhere, draftProfileChange, draftTracking, placeOf, suggestCategories, undoProfileChange, writeWithAi } from "@/lib/gbp-profile";
import { DAYS, PROFILE_EDITS, categoriesOf, cleanDescription, cleanOpening, cleanPhones, cleanWebsite, periodsOf, servicesOf, specialsOf, valuesOf, type ProfileEdit, type ProfileRaw, type ProfileValue } from "@/lib/gbp-profile-rules";
import { addCompetitor, addComplaintTask, readReviews, removeCompetitor, saveFigures } from "@/lib/local-growth";
import { draftLocalPage } from "@/lib/local-pages";
import type { LocalPartKey } from "@/lib/local-parts";
import { cleanFigures, cleanMapsUrl } from "@/lib/review-insight-rules";
import { gbpEditable } from "@/lib/integrations/google-business";
import { setSetting } from "@/lib/settings";
import { prettyDate } from "@/lib/dates";

const f = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
type Msg = { ok?: string; error?: string };
const err = (e: unknown): Msg => ({ error: (e instanceof Error ? e.message : "Something went wrong.").replace(/^\[[\w-]+\]\s*/, "").slice(0, 300) });
function done(fd: FormData, part: LocalPartKey, msg: Msg, hash = ""): never {
  revalidatePath("/", "layout");
  redirect(`/local?${new URLSearchParams({ client: f(fd, "clientId"), part, ...(f(fd, "location") ? { loc: f(fd, "location") } : {}), ...msg })}${hash ? `#${hash}` : ""}`);
}
async function client(fd: FormData) {
  const c = await db.query.clients.findFirst({ where: eq(clients.id, z.uuid().parse(f(fd, "clientId"))) });
  if (!c) throw new Error("Client not found.");
  return c;
}
const WAITING: Msg = { ok: "Saved as a draft. Check it at the top, then approve it to send it to Google." };

/** Reads the form for one part of the profile. */
function valueFrom(fd: FormData, edit: ProfileEdit): (raw: ProfileRaw) => ProfileValue {
  if (edit === "website") { const url = cleanWebsite(f(fd, "website")); return () => url; }
  if (edit === "description") { const text = cleanDescription(f(fd, "description")); return () => text; }
  if (edit === "services") { const text = f(fd, "services"); return (raw) => servicesOf(text, raw.serviceItems ?? [], raw.categories?.primaryCategory?.name ?? null); }
  if (edit === "hours") {
    const periods = periodsOf(Object.fromEntries(DAYS.map((d) => [d, f(fd, d)])));
    if (!periods.length) throw new Error("Enter hours for at least one day. To close a branch, use Google Business Profile.");
    return () => periods;
  }
  if (edit === "phone") { const p = cleanPhones(f(fd, "phone"), [f(fd, "phone2"), f(fd, "phone3")]); return () => p; }
  if (edit === "opening") { const d = cleanOpening(f(fd, "opening"), today()); return () => d; }
  if (edit === "categories") {
    // Each choice carries Google's id and its name.
    const pair = (v: FormDataEntryValue) => { const [name, ...n] = String(v).split("|"); return { name, displayName: n.join("|").slice(0, 120) }; }, primary = pair(f(fd, "primary")), also = fd.getAll("also").map(pair);
    if ([primary, ...also].some((x) => x.name && !/^categories\/[\w:.-]+$/.test(x.name))) throw new Error("Choose categories from Google's list.");
    return (raw) => { const now = valuesOf(raw, today()).categories; return categoriesOf(primary.name, also.map((x) => x.name), [...(now.primary ? [now.primary] : []), ...now.additional, primary, ...also]); };
  }
  const specials = holidays(fd);
  return () => specials;
}
const holidays = (fd: FormData) => { const hours = fd.getAll("holidayHours").map(String); return specialsOf(fd.getAll("holidayDate").map((d, i) => ({ date: String(d), hours: hours[i] ?? "" })), today()); };

export async function saveProfileEdit(fd: FormData) {
  await requirePermission("edit_content");
  let msg: Msg = WAITING;
  try {
    const c = await client(fd), edit = z.enum(PROFILE_EDITS).parse(f(fd, "edit"));
    if (edit === "holidays" && fd.get("everywhere") === "on") {
      const specials = holidays(fd);
      if (!specials.length) throw new Error("Add at least one date.");
      const r = await draftHolidaysEverywhere(c, specials);
      if (!r.drafted) throw new Error(r.failed[0] ?? "Every location already has these dates.");
      msg = { ok: `Drafted for ${r.drafted} ${r.drafted === 1 ? "location" : "locations"}. Check and approve at the top.`, ...(r.failed.length ? { error: `Not drafted: ${r.failed.join("; ")}`.slice(0, 300) } : {}) };
    } else if (edit === "attributes") await draftAttributes(c, f(fd, "location"), (name) => (fd.has(`set:${name}`) ? fd.getAll(name).map(String) : null));
    else await draftProfileChange(c, f(fd, "location"), edit, valueFrom(fd, edit));
  } catch (e) { msg = err(e); }
  done(fd, "profile", msg, msg.ok ? "waiting" : "");
}

export async function writeProfileText(fd: FormData) {
  await requirePermission("edit_content");
  let msg: Msg = WAITING;
  try {
    const c = await client(fd), id = f(fd, "location"), edit = z.enum(["description", "services", "categories"]).parse(f(fd, "edit")), plan = await profileKeywordPlan(c, id, valuesOf(await gbpEditable(id), today()));
    if (edit === "categories") await suggestCategories(c, id, plan);
    else await writeWithAi(c, id, edit, f(fd, "notes").slice(0, 1500), plan);
  }
  catch (e) { msg = err(e); }
  done(fd, "profile", msg, msg.ok ? "waiting" : "");
}

/** Tags the current link, or points the profile to a page of the site with tags. */
export async function trackProfileLink(fd: FormData) {
  await requirePermission("edit_content");
  let msg: Msg = WAITING;
  try {
    const page = f(fd, "page");
    await draftTracking(await client(fd), f(fd, "location"), page ? cleanWebsite(page) : undefined);
  } catch (e) { msg = err(e); }
  done(fd, "profile", msg, msg.ok ? "waiting" : "");
}

export async function approveProfile(fd: FormData) {
  const user = await requirePermission("publish_content");
  let msg: Msg;
  try { msg = { ok: `${await approveProfileChange(z.uuid().parse(f(fd, "id")), user.email)} sent to Google. It can take a while to show, and Google may review it first.` }; }
  catch (e) { msg = err(e); }
  done(fd, "profile", msg);
}
/** Only the edits that were on the page: one drafted since then still needs its own look. */
export async function approveAllProfile(fd: FormData) {
  const user = await requirePermission("publish_content");
  let sent = 0; const failed: string[] = [];
  for (const id of fd.getAll("id").map(String).slice(0, 100)) { try { await approveProfileChange(z.uuid().parse(id), user.email); sent++; } catch (e) { failed.push(err(e).error!); } }
  done(fd, "profile", { ...(sent ? { ok: `${sent} ${sent === 1 ? "edit" : "edits"} sent to Google. They can take a while to show.` } : {}), ...(failed.length ? { error: `${failed.length} not sent. ${failed[0]}` } : {}) });
}
export async function undoProfile(fd: FormData) {
  await requirePermission("publish_content");
  let msg: Msg;
  try { msg = { ok: `${await undoProfileChange(z.uuid().parse(f(fd, "id")))} put back on Google.` }; }
  catch (e) { msg = err(e); }
  done(fd, "profile", msg);
}
export async function discardProfile(fd: FormData) {
  await requirePermission("edit_content");
  let msg: Msg = { ok: "Draft removed. Nothing changed on Google." };
  try { await discardProfileChange(z.uuid().parse(f(fd, "id"))); } catch (e) { msg = err(e); }
  done(fd, "profile", msg);
}

export async function saveReviewTarget(fd: FormData) {
  await requirePermission("edit_content");
  let msg: Msg;
  try {
    const c = await client(fd), n = Number(f(fd, "target") || 0);
    if (!Number.isInteger(n) || n < 0 || n > 1000) throw new Error("Enter a whole number up to 1,000.");
    await setSetting(`review_target:${c.id}`, n ? String(n) : "");
    msg = { ok: n ? "Monthly target saved." : "Monthly target removed." };
  } catch (e) { msg = err(e); }
  done(fd, "growth", msg);
}

// ── Branch and city pages ────────────────────────────────────────────────────
export async function writeLocalPage(fd: FormData) {
  await requirePermission("edit_content");
  let msg: Msg = { ok: "Page drafted. Check the facts, then send it to the website as a draft." };
  try { await draftLocalPage(await client(fd), f(fd, "city") ? { city: f(fd, "city").slice(0, 60) } : { location: f(fd, "location") }, f(fd, "notes").slice(0, 3000)); }
  catch (e) { msg = err(e); }
  done(fd, "pages", msg);
}
export async function saveLocalPage(fd: FormData) {
  await requirePermission("edit_content");
  let msg: Msg = { ok: "Page saved." };
  try {
    const c = await client(fd), where = and(eq(contentIdeas.id, z.uuid().parse(f(fd, "id"))), eq(contentIdeas.clientId, c.id), eq(contentIdeas.type, "local_page"), eq(contentIdeas.status, "new"));
    const row = await db.query.contentIdeas.findFirst({ where }), title = f(fd, "title").slice(0, 180), article = f(fd, "article").slice(0, 60000);
    if (!row) throw new Error("This draft is no longer waiting.");
    if (!title || !article) throw new Error("The page needs a title and text.");
    await db.update(contentIdeas).set({ title, data: { ...row.data, article, seoTitle: f(fd, "seoTitle").slice(0, 90), metaDescription: f(fd, "metaDescription").slice(0, 200) } }).where(where);
  } catch (e) { msg = err(e); }
  done(fd, "pages", msg);
}

/** AI drafts everything still missing that it can write from known facts. */
export async function optimiseAll(fd: FormData) {
  await requirePermission("edit_content");
  let msg: Msg;
  try {
    const c = await client(fd), { place } = await placeOf(c.id, f(fd, "location")), r = await optimiseProfile(c, place, f(fd, "notes").slice(0, 1500));
    msg = { ...(r.done.length ? { ok: `Drafted: ${r.done.join(", ")}. Check each one before it goes to Google.` } : {}), ...(r.failed.length ? { error: `Not drafted: ${r.failed.join("; ")}`.slice(0, 300) } : {}) };
  } catch (e) { msg = err(e); }
  done(fd, "profile", msg, msg.ok ? "waiting" : "");
}
export async function acceptEdits(fd: FormData) {
  await requirePermission("edit_content");
  let msg: Msg = { ok: "Marked as right." };
  try { const c = await client(fd); await acceptOutsideEdits(c.id, f(fd, "location")); } catch (e) { msg = err(e); }
  done(fd, "profile", msg);
}

// ── Posts and photos ─────────────────────────────────────────────────────────
const itemPart = (fd: FormData) => (f(fd, "back") === "photos" ? "photos" : "posts") as "photos" | "posts";
async function targets(fd: FormData, clientId: string) { const { all } = await placeOf(clientId, f(fd, "location")); return fd.get("everywhere") === "on" ? all.map((p) => p.id) : [f(fd, "location")]; }
const postFrom = (fd: FormData): PostData => cleanPost(Object.fromEntries(["text", "topic", "button", "url", "title", "start", "end", "coupon", "terms"].map((k) => [k, f(fd, k)])), today());

export async function createPost(fd: FormData) {
  await requirePermission("edit_content");
  let msg: Msg;
  try {
    const c = await client(fd), data = postFrom(fd), at = whenOf(f(fd, "at")), ids = await targets(fd, c.id), n = await draftItem(c, ids, "post", data, { at, mediaId: await savePhoto(c.id, fd.get("photo")) });
    msg = { ok: n > 1 ? `Saved for ${n} locations. Approve them below.` : "Saved. Approve it below to send it." };
  } catch (e) { msg = err(e); }
  done(fd, "posts", msg, msg.ok ? "waiting" : "");
}
export async function updatePost(fd: FormData) {
  await requirePermission("edit_content");
  let msg: Msg = { ok: "Post saved." };
  try { const c = await client(fd), data = postFrom(fd), at = whenOf(f(fd, "at")); await savePost(c.id, z.uuid().parse(f(fd, "id")), data, at, await savePhoto(c.id, fd.get("photo"))); } catch (e) { msg = err(e); }
  done(fd, "posts", msg, "waiting");
}
/** The image of one post: a new file, or none. */
export async function changePostImage(fd: FormData) {
  await requirePermission("edit_content");
  let msg: Msg;
  try {
    const c = await client(fd), remove = f(fd, "remove") === "1", mediaId = remove ? null : await savePhoto(c.id, fd.get("photo"));
    if (!remove && !mediaId) throw new Error("Choose an image first.");
    await setPostImage(c.id, z.uuid().parse(f(fd, "id")), mediaId);
    msg = { ok: remove ? "Image removed." : "Image saved. Approve the post to send it." };
  } catch (e) { msg = err(e); }
  done(fd, "posts", msg, "waiting");
}
export async function planPosts(fd: FormData) {
  await requirePermission("edit_content");
  let msg: Msg;
  try { const c = await client(fd), n = await writePosts(c, f(fd, "location"), 4, f(fd, "notes").slice(0, 1500)); msg = { ok: `${n} ${n === 1 ? "post" : "posts"} written, one a week. Check them below; each goes out at its time once approved.` }; } catch (e) { msg = err(e); }
  done(fd, "posts", msg, msg.ok ? "waiting" : "");
}
export async function addPhotos(fd: FormData) {
  await requirePermission("edit_content");
  let msg: Msg;
  try {
    const c = await client(fd), category = z.enum(Object.keys(PHOTO_CATEGORIES) as [PhotoCategory]).parse(f(fd, "category")), ids = await targets(fd, c.id), mediaId = await savePhoto(c.id, fd.get("photo"));
    if (!mediaId) throw new Error("Choose a photo first.");
    await draftItem(c, ids, "photo", { category }, { mediaId });
    msg = { ok: "Photo saved. Approve it here to send it to Google." };
  } catch (e) { msg = err(e); }
  done(fd, "photos", msg, msg.ok ? "waiting" : "");
}
export async function approveItems(fd: FormData) {
  const user = await requirePermission("publish_content");
  let sent = 0; const failed: string[] = [], times: Date[] = [];
  try {
    const c = await client(fd);
    for (const id of fd.getAll("id").map(String).slice(0, 100)) {
      try { const r = await approveItem(c.id, z.uuid().parse(id), user.email); if (r.later) times.push(r.later); else sent++; }
      catch (e) { failed.push(err(e).error!); }
    }
  } catch (e) { failed.push(err(e).error!); }
  const ok = [sent && `${sent} sent to Google.`, times.length > 0 && `${times.length} approved, ${times.length > 1 ? "the first goes" : "it goes"} out on ${prettyDate(times.sort((a, b) => a.getTime() - b.getTime())[0])}.`].filter(Boolean).join(" ");
  done(fd, itemPart(fd), { ...(ok ? { ok } : {}), ...(failed.length ? { error: failed.length > 1 ? `${failed.length} not sent. ${failed[0]}` : failed[0] } : {}) });
}
export async function discardItems(fd: FormData) {
  await requirePermission("edit_content");
  let msg: Msg = { ok: "Removed. Nothing changed on Google." };
  try { await discardItem((await client(fd)).id, z.uuid().parse(f(fd, "id"))); } catch (e) { msg = err(e); }
  done(fd, itemPart(fd), msg);
}
export async function takeOffGoogle(fd: FormData) {
  await requirePermission("publish_content");
  let msg: Msg = { ok: "Taken off Google. It can take a while to disappear." };
  try { await removeFromGoogle((await client(fd)).id, f(fd, "name")); } catch (e) { msg = err(e); }
  done(fd, itemPart(fd), msg);
}

// ── Products and other listing sites ─────────────────────────────────────────
export async function saveProfileProduct(fd: FormData) {
  await requirePermission("edit_content");
  let msg: Msg = { ok: "Product saved." };
  try { const c = await client(fd), p = cleanProduct({ name: f(fd, "name"), category: f(fd, "category"), price: f(fd, "price"), description: f(fd, "description"), link: f(fd, "link") }); await saveProduct(c.id, f(fd, "id") ? z.uuid().parse(f(fd, "id")) : null, p, await savePhoto(c.id, fd.get("photo"))); } catch (e) { msg = err(e); }
  done(fd, "products", msg);
}
export async function writeProfileProducts(fd: FormData) {
  await requirePermission("edit_content");
  let msg: Msg;
  try { const n = await writeProducts(await client(fd), f(fd, "location"), f(fd, "notes").slice(0, 1500)); msg = { ok: `${n} ${n === 1 ? "product" : "products"} prepared. Check the facts, then copy them to Google.` }; } catch (e) { msg = err(e); }
  done(fd, "products", msg);
}
export async function productAction(fd: FormData) {
  await requirePermission("edit_content");
  let msg: Msg;
  try {
    const c = await client(fd), id = z.uuid().parse(f(fd, "id")), act = z.enum(["done", "open", "delete", "post", "photo"]).parse(f(fd, "act"));
    if (act === "delete") { await deleteProduct(c.id, id); msg = { ok: "Removed from this list. Nothing changed on Google." }; }
    else if (act === "post" || act === "photo") { await productToGoogle(c, id, f(fd, "location"), act); msg = { ok: act === "post" ? "Post drafted. Approve it in Posts." : "Photo drafted. Approve it in Photos." }; }
    else { await markProduct(c.id, id, act === "done"); msg = { ok: act === "done" ? "Marked as added on Google." : "Moved back to the list." }; }
  } catch (e) { msg = err(e); }
  done(fd, "products", msg);
}
export async function saveListingLinks(fd: FormData) {
  await requirePermission("edit_content");
  let msg: Msg = { ok: "Saved and checked." };
  try { await saveListings(await client(fd), f(fd, "location"), LISTING_SITES.map((s) => ({ site: s.id, url: f(fd, `url:${s.id}`).slice(0, 500), skip: fd.get(`skip:${s.id}`) === "on" }))); } catch (e) { msg = err(e); }
  done(fd, "listings", msg);
}

// ── What reviews say, and competitor notes ───────────────────────────────────
export async function readReviewThemes(fd: FormData) {
  await requirePermission("edit_content");
  let msg: Msg;
  try { const c = await client(fd), d = await readReviews(c); msg = { ok: `Read ${d.read} reviews.` }; } catch (e) { msg = err(e); }
  done(fd, "insights", msg);
}
export async function complaintToTask(fd: FormData) {
  const user = await requirePermission("edit_content");
  let msg: Msg;
  try { await addComplaintTask(await client(fd), f(fd, "theme"), user.userId); msg = { ok: "Added to Tasks, due in a week." }; } catch (e) { msg = err(e); }
  done(fd, "insights", msg);
}
export async function addLocalCompetitor(fd: FormData) {
  await requirePermission("edit_content");
  let msg: Msg;
  try {
    const c = await client(fd), name = f(fd, "name").replace(/\s+/g, " ").slice(0, 120);
    if (name.length < 2) throw new Error("Enter the competitor's name.");
    await addCompetitor(c.id, f(fd, "location"), name, cleanMapsUrl(f(fd, "mapsUrl")), cleanFigures(f(fd, "rating"), f(fd, "reviews")));
    msg = { ok: `${name} added.` };
  } catch (e) { msg = err(e); }
  done(fd, "competitors", msg);
}
export async function saveCompetitorFigures(fd: FormData) {
  await requirePermission("edit_content");
  let msg: Msg;
  try {
    const c = await client(fd), rows = fd.getAll("id").map(String).flatMap((id) => { const v = cleanFigures(f(fd, `rating:${id}`), f(fd, `reviews:${id}`)); return v ? [{ id: z.uuid().parse(id), ...v }] : []; });
    await saveFigures(c.id, rows);
    msg = { ok: "Figures saved for this month." };
  } catch (e) { msg = err(e); }
  done(fd, "competitors", msg);
}
export async function removeLocalCompetitor(fd: FormData) {
  await requirePermission("edit_content");
  let msg: Msg;
  try { const c = await client(fd); await removeCompetitor(c.id, z.uuid().parse(f(fd, "id"))); msg = { ok: "Competitor removed." }; } catch (e) { msg = err(e); }
  done(fd, "competitors", msg);
}
