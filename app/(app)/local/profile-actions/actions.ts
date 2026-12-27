"use server";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { today } from "@/lib/dates";
import { db, clients, contentIdeas } from "@/lib/db";
import { approveProfileChange, discardProfileChange, draftHolidaysEverywhere, draftProfileChange, draftTracking, undoProfileChange, writeWithAi } from "@/lib/gbp-profile";
import { DAYS, PROFILE_EDITS, cleanDescription, cleanWebsite, periodsOf, servicesOf, specialsOf, type ProfileEdit, type ProfileRaw, type ProfileValue } from "@/lib/gbp-profile-rules";
import { draftLocalPage } from "@/lib/local-pages";
import { setSetting } from "@/lib/settings";

const f = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
type Msg = { ok?: string; error?: string };
const err = (e: unknown): Msg => ({ error: (e instanceof Error ? e.message : "Something went wrong.").replace(/^\[[\w-]+\]\s*/, "").slice(0, 300) });
function done(fd: FormData, part: "profile" | "reviews" | "pages", msg: Msg, hash = ""): never {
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
    } else await draftProfileChange(c, f(fd, "location"), edit, valueFrom(fd, edit));
  } catch (e) { msg = err(e); }
  done(fd, "profile", msg, msg.ok ? "waiting" : "");
}

export async function writeProfileText(fd: FormData) {
  await requirePermission("edit_content");
  let msg: Msg = WAITING;
  try { await writeWithAi(await client(fd), f(fd, "location"), z.enum(["description", "services"]).parse(f(fd, "edit")), f(fd, "notes").slice(0, 1500)); }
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
  done(fd, "reviews", msg, "gbp-review-growth");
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
