"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, clients } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { addLink, scanInternalLinks, sendLinks, dismissLinks } from "@/lib/internal-links";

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
  try { const s = await scanInternalLinks(c); msg = { ok: `Checked ${s.checked} pages · ${s.items.length} link opportunit${s.items.length === 1 ? "y" : "ies"} found.` }; }
  catch (e) { msg = { error: text(e) }; }
  done(c.id, msg);
}

export async function sendLinksToApprovals(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  let msg: { ok?: string; error?: string };
  try {
    const r = await sendLinks(c, ids(fd));
    msg = { ok: `Sent to To approve: ${r.auto ? `${r.auto} page${r.auto === 1 ? "" : "s"} that go live through the plugin` : ""}${r.auto && r.manual ? " and " : ""}${r.manual ? `${r.manual} manual task${r.manual === 1 ? "" : "s"}` : ""}.${r.notes.length ? ` ${r.notes[0]}` : ""}` };
  } catch (e) { msg = { error: text(e) }; }
  done(c.id, msg, fd);
}

export async function dismissLinkIdeas(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  await dismissLinks(c.id, ids(fd));
  done(c.id, { ok: "Dismissed." });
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
