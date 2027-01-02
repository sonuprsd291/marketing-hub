"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { db, clients, adChanges, seoChanges } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { approveAdChange, rejectAdChange } from "@/lib/ad-actions";
import { approveChange, rejectChange } from "@/lib/onpage/changes";
import { siteAnswer } from "@/lib/onpage/live-rules";
import { isConfigured } from "@/lib/settings";
import { checkGrowth, draftGrowth, draftShownTitle } from "@/lib/product-growth";
import { draftMessage, FILTERS } from "@/lib/product-growth-math";
import { SEO_PAGE } from "@/lib/seo-pages";

const field = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const text = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.").slice(0, 300);
type Msg = { ok?: string; error?: string };
function done(clientId: string, msg: Msg, fd?: FormData): never {
  const q = new URLSearchParams({ client: clientId }), show = FILTERS.find((f) => fd && f.key === field(fd, "show"))?.key;
  if (show && show !== "all") q.set("show", show);
  if (msg.ok) q.set("ok", msg.ok);
  if (msg.error) q.set("error", msg.error);
  revalidatePath("/ads/shopping"); revalidatePath("/inbox");
  redirect(`/ads/shopping?${q}`);
}
async function client(fd: FormData) {
  const c = await db.query.clients.findFirst({ where: eq(clients.id, z.uuid().parse(field(fd, "clientId"))) });
  if (!c) throw new Error("Client not found.");
  return c;
}

export async function checkShoppingProducts(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  let msg: Msg;
  try { const g = await checkGrowth(c); msg = { ok: `Checked ${g.products} products · ${g.rows.filter((r) => r.findings.length).length} need work.` }; } catch (e) { msg = { error: text(e) }; }
  done(c.id, msg);
}

/** AI writes the Google text for one product, or for the first ones on the list. Drafts only. */
export async function writePageText(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  let msg: Msg;
  try { msg = draftMessage(await draftGrowth(c, fd.getAll("product").map(String).slice(0, 15).map((url) => ({ url })), await isConfigured.ai(), "pages")); } catch (e) { msg = { error: text(e) }; }
  done(c.id, msg, fd);
}

/** The button under a new title. Someone who may publish approves exactly what they see; an editor sends it for approval. */
export async function acceptTitle(fd: FormData) {
  const u = await requirePermission("edit_content"), publish = hasPermission(u.role, "publish_content");
  const c = await client(fd), typed = fd.get("title");
  let msg: Msg;
  try {
    let id = field(fd, "id");
    if (id) { const own = await db.query.adChanges.findFirst({ where: and(eq(adChanges.id, z.uuid().parse(id)), eq(adChanges.clientId, c.id), eq(adChanges.action, "shopping_title")) }); if (!own || !publish) throw new Error("This title can't be approved here."); }
    else id = (await draftShownTitle(c, { url: field(fd, "url"), at: field(fd, "at"), typed: typeof typed === "string" ? typed : undefined })).id;
    if (!publish) msg = { ok: "Sent for approval." };
    else { const r = await approveAdChange(id, u.name ?? u.email ?? "Team"); msg = r.status === "live" ? { ok: "New title sent to Google. It can take a few hours to show. Undo is in Ad changes." } : { error: `Not applied: ${r.error}` }; }
  } catch (e) { msg = { error: text(e) }; }
  done(c.id, msg, fd);
}

export async function dropTitle(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  let msg: Msg;
  try {
    const own = await db.query.adChanges.findFirst({ where: and(eq(adChanges.id, z.uuid().parse(field(fd, "id"))), eq(adChanges.clientId, c.id), eq(adChanges.action, "shopping_title")) });
    if (!own) throw new Error("Title not found.");
    await rejectAdChange(own.id); msg = { ok: "Title dropped. Nothing changed." };
  } catch (e) { msg = { error: text(e) }; }
  done(c.id, msg, fd);
}

const pageDrafts = (clientId: string, fd: FormData) => db.select().from(seoChanges).where(and(eq(seoChanges.clientId, clientId), eq(seoChanges.source, "product_seo"), inArray(seoChanges.status, ["draft", "failed"]), inArray(seoChanges.id, z.array(z.uuid()).min(1).max(20).parse(fd.getAll("change").map(String)))));

/** Approves the page text shown on one card. Each part goes through the same checks as in Approvals. */
export async function acceptPageText(fd: FormData) {
  const u = await requirePermission("publish_content"), c = await client(fd);
  let msg: Msg;
  try {
    let live = 0, other = 0; const failed: string[] = [];
    for (const r of await pageDrafts(c.id, fd)) {
      try { const x = await approveChange(r.id, u.email); if (x.status === "failed") failed.push(x.error ?? "The website refused it"); else if (x.status === "live" || x.status === "verified") live++; else other++; } catch (e) { failed.push(text(e)); }
    }
    const good = [live && `${live} change${live === 1 ? "" : "s"} live on the website.`, other && `${other} approved, not live yet: see ${SEO_PAGE.changes}.`].filter(Boolean).join(" ");
    const why = [...new Set(failed.map(siteAnswer))].slice(0, 2).join(" ");
    msg = failed.length ? { error: `${good} ${/^Not /.test(why) ? "" : "Not applied: "}${why}`.trim() } : good ? { ok: good } : { error: "Nothing was waiting." };
  } catch (e) { msg = { error: text(e) }; }
  done(c.id, msg, fd);
}

export async function dropPageText(fd: FormData) {
  const u = await requirePermission("edit_content"), c = await client(fd);
  let msg: Msg;
  try { for (const r of await pageDrafts(c.id, fd)) await rejectChange(r.id, u.email); msg = { ok: "Text dropped. Nothing changed." }; } catch (e) { msg = { error: text(e) }; }
  done(c.id, msg, fd);
}
