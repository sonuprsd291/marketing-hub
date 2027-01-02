"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, clients } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { addLink, bringBackLinks, dismissLinks, linkChanges, scanInternalLinks, sendLinks } from "@/lib/internal-links";
import { placeOf, readText } from "@/lib/link-view-rules";
import { num, plural } from "@/lib/format";

const field = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const text = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.").slice(0, 300);
/** A same-site page the form came from (the page workbench), or null. */
const backTo = (fd: FormData) => { const raw = String(fd.get("back") ?? ""); return raw.startsWith("/seo/") && !raw.startsWith("//") ? raw : null; };
function done(clientId: string, msg: { ok?: string; error?: string }, fd?: FormData): never {
  const from = fd ? backTo(fd) : null;
  if (from) { const u = new URL(from, "http://x"); u.searchParams.delete("ok"); u.searchParams.delete("error"); if (msg.ok) u.searchParams.set("ok", msg.ok); if (msg.error) u.searchParams.set("error", msg.error); revalidatePath("/seo"); redirect(`${u.pathname}${u.search}`); }
  const q = new URLSearchParams({ client: clientId });
  if (msg.ok) q.set("ok", msg.ok);
  if (msg.error) q.set("error", msg.error);
  revalidatePath("/seo/internal-links");
  redirect(`/seo/internal-links?${q}`);
}
async function client(fd: FormData) {
  const c = await db.query.clients.findFirst({ where: eq(clients.id, z.uuid().parse(field(fd, "clientId"))) });
  if (!c) throw new Error("Client not found.");
  return c;
}
const ids = (fd: FormData) => fd.getAll("link").map(String).filter((x) => /^[a-z0-9]{1,16}$/.test(x)).slice(0, 100);

export async function scanLinks(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  let msg: { ok?: string; error?: string };
  try { const s = await scanInternalLinks(c), changes = await linkChanges(c.id), open = s.items.filter((i) => placeOf(i, s, changes) === "open").length; msg = { ok: readText(s.checked, open, s.items.length - open) }; }
  catch (e) { msg = { error: text(e) }; }
  done(c.id, msg);
}

export async function sendLinksToApprovals(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  let msg: { ok?: string; error?: string };
  try {
    const r = await sendLinks(c, ids(fd));
    const sent = [r.auto && `new links on ${num(r.auto)} ${plural(r.auto, "page")}`, r.manual && `${num(r.manual)} ${plural(r.manual, "task")} to add by hand`].filter(Boolean).join(" and ");
    msg = { ok: [`Sent to Approvals: ${sent}.`, r.left ? `${num(r.left)} ${plural(r.left, "link")} stayed on the list: the words are not in a paragraph the Hub can change.` : "", r.notes[0]].filter(Boolean).join(" ") };
  } catch (e) { msg = { error: text(e) }; }
  done(c.id, msg, fd);
}

export async function dismissLinkIdeas(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  let msg: { ok?: string; error?: string };
  try { const n = await dismissLinks(c.id, ids(fd)); msg = { ok: `${num(n)} ${plural(n, "link")} dismissed. You can bring ${n === 1 ? "it" : "them"} back at the bottom of this page.` }; }
  catch (e) { msg = { error: text(e) }; }
  done(c.id, msg);
}

/** A dismissed, rejected or undone link goes back on the list. */
export async function bringBackLinkIdeas(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  let msg: { ok?: string; error?: string };
  try { const n = await bringBackLinks(c.id, ids(fd)); msg = { ok: `${num(n)} ${plural(n, "link")} back on the list.` }; }
  catch (e) { msg = { error: text(e) }; }
  done(c.id, msg);
}

/** A link a person chose by hand, saved to Approvals. */
export async function addLinkByHand(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  let msg: { ok?: string; error?: string };
  try { const r = await addLink(c, { source: field(fd, "source"), words: field(fd, "words"), target: field(fd, "target") }); msg = { ok: r.auto ? "Link saved to Approvals. It goes live when someone approves it." : "Link saved to Approvals as a manual task." }; }
  catch (e) { msg = { error: text(e) }; }
  done(c.id, msg, fd);
}
