"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, clients } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { isConfigured } from "@/lib/settings";
import { checkGrowth, draftGrowth } from "@/lib/product-growth";
import { draftMessage } from "@/lib/product-growth-math";

const field = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const text = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.").slice(0, 300);
type Msg = { ok?: string; error?: string };
function done(clientId: string, msg: Msg): never {
  const q = new URLSearchParams({ client: clientId });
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

export async function draftShoppingFixes(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  let msg: Msg;
  try {
    const picks = fd.getAll("product").map(String).filter((u) => /^https?:\/\//.test(u)).slice(0, 15).map((url) => ({ url, words: field(fd, `words:${url}`) }));
    msg = draftMessage(await draftGrowth(c, picks, await isConfigured.ai()));
  } catch (e) { msg = { error: text(e) }; }
  done(c.id, msg);
}
