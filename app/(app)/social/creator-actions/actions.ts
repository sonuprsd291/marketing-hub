"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, clients } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { CollabError, approveMessage, draftMessages, saveCollabs, settleMessage } from "@/lib/creator-collabs";

const f = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
async function finish(fd: FormData, work: () => Promise<{ ok?: string; error?: string }>): Promise<never> {
  let msg: { ok?: string; error?: string };
  try { msg = await work(); } catch (e) { msg = { error: e instanceof CollabError ? e.message : "That didn’t work. Try again." }; }
  const back = f(fd, "back"), u = new URL(back.startsWith("/social/creators") ? back : "/social/creators", "http://x");
  u.searchParams.delete("ok"); u.searchParams.delete("error");
  if (msg.ok) u.searchParams.set("ok", msg.ok);
  if (msg.error) u.searchParams.set("error", msg.error.slice(0, 300));
  revalidatePath("/social/creators");
  redirect(`${u.pathname}${u.search}`);
}
const client = async (fd: FormData) => { const id = z.uuid().safeParse(f(fd, "clientId")), c = id.success ? await db.query.clients.findFirst({ where: eq(clients.id, id.data) }) : null; if (!c) throw new CollabError("Client not found."); return c; };

export async function addCreators(fd: FormData) {
  const user = await requirePermission("edit_content");
  await finish(fd, async () => {
    const names = [...new Set(f(fd, "usernames").split(/[\s,]+/).filter(Boolean))].slice(0, 50);
    if (!names.length) throw new CollabError("Add at least one Instagram username.");
    const saved = await saveCollabs(await client(fd), names.map((username) => ({ username, month: f(fd, "month") })), user.name || user.email), n = saved.filter((s) => s.created).length;
    return { ok: `${n} added${saved.length > n ? `, ${saved.length - n} already in this month` : ""}.` };
  });
}

export async function updateCreator(fd: FormData) {
  const user = await requirePermission("edit_content");
  await finish(fd, async () => {
    const fee = f(fd, "fee");
    if (fee && !Number.isFinite(Number(fee))) throw new CollabError("The fee must be a number.");
    await saveCollabs(await client(fd), [{
      username: f(fd, "username"), month: f(fd, "month"), stage: f(fd, "stage"), fee: fee ? Number(fee) : null, paid: fd.get("paid") === "on", reel_date: f(fd, "reel_date") || null, deliverables: f(fd, "deliverables") || null,
      draft_url: f(fd, "draft_url") || null, post_url: f(fd, "post_url") || null, ad_permission: f(fd, "ad_permission"), note: f(fd, "note") || null,
    }], user.name || user.email);
    return { ok: `Saved @${f(fd, "username")}.` };
  });
}

export async function draftCreatorMessage(fd: FormData) {
  const user = await requirePermission("edit_content");
  await finish(fd, async () => { await draftMessages(await client(fd), [{ username: f(fd, "username"), text: f(fd, "text") }], user.name || user.email); return { ok: "Message saved. It waits for approval." }; });
}

/** Sends the message to the creator. Owners and admins only. */
export async function sendCreatorMessageNow(fd: FormData) {
  const user = await requirePermission("publish_content");
  await finish(fd, async () => { const r = await approveMessage(f(fd, "id"), user.name || user.email); return r.status === "sent" ? { ok: "Message sent." } : { error: r.error ?? "Not sent." }; });
}

export async function settleCreatorMessage(fd: FormData) {
  const user = await requirePermission("edit_content");
  await finish(fd, async () => {
    const what = z.enum(["reject", "sent_by_hand", "back_to_draft"]).parse(f(fd, "what"));
    await settleMessage(f(fd, "id"), what, user.name || user.email);
    return { ok: what === "reject" ? "Message dropped." : what === "sent_by_hand" ? "Marked as sent." : "Back to draft." };
  });
}
