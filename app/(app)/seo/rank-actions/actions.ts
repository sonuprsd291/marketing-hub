"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, clients } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { parseKeywords } from "@/lib/rank-math";
import { addKeywords, removeKeyword, syncRanks, MAX_KEYWORDS } from "@/lib/rank-tracker";

const field = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const text = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.").slice(0, 300);
function done(clientId: string, msg: { ok?: string; error?: string }): never {
  const q = new URLSearchParams({ client: clientId });
  if (msg.ok) q.set("ok", msg.ok);
  if (msg.error) q.set("error", msg.error);
  revalidatePath("/seo/rankings");
  redirect(`/seo/rankings?${q}`);
}
async function client(fd: FormData) {
  const c = await db.query.clients.findFirst({ where: eq(clients.id, z.uuid().parse(field(fd, "clientId"))) });
  if (!c) throw new Error("Client not found.");
  return c;
}

export async function trackKeywords(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  let msg: { ok?: string; error?: string };
  try {
    const list = parseKeywords([field(fd, "keywords"), ...fd.getAll("keyword").map(String)].join("\n"));
    if (!list.length) throw new Error("Type at least one keyword.");
    const r = await addKeywords(c, list);
    msg = r.added
      ? { ok: `Tracking ${r.added} new keyword${r.added === 1 ? "" : "s"}${!c.gscSiteUrl ? " · connect Search Console to see positions" : r.syncError ? "" : " · last 90 days loaded from Search Console"}.${r.skipped ? ` ${r.skipped} already tracked or over the ${MAX_KEYWORDS} limit.` : ""}${r.syncError ? ` Positions couldn't be loaded yet (${r.syncError}); they fill in after the next sync.` : ""}` }
      : { error: `Nothing added: already tracked or over the ${MAX_KEYWORDS}-keyword limit.` };
  } catch (e) { msg = { error: text(e) }; }
  done(c.id, msg);
}

export async function untrackKeyword(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  await removeKeyword(c.id, z.uuid().parse(field(fd, "id")));
  done(c.id, { ok: "Keyword removed." });
}

export async function refreshRanks(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  let msg: { ok?: string; error?: string };
  try { const r = await syncRanks(c, 30); msg = r === null ? { error: "Connect Search Console for this client first." } : { ok: `Positions updated: ${r}.` }; }
  catch (e) { msg = { error: text(e) }; }
  done(c.id, msg);
}
