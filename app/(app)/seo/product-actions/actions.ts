"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, clients } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { isConfigured } from "@/lib/settings";
import { auditProducts, writeProductFixes } from "@/lib/product-seo";

const field = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const text = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.").slice(0, 300);
function done(clientId: string, msg: { ok?: string; error?: string }): never {
  const q = new URLSearchParams({ client: clientId });
  if (msg.ok) q.set("ok", msg.ok);
  if (msg.error) q.set("error", msg.error);
  revalidatePath("/seo/products");
  redirect(`/seo/products?${q}`);
}
async function client(fd: FormData) {
  const c = await db.query.clients.findFirst({ where: eq(clients.id, z.uuid().parse(field(fd, "clientId"))) });
  if (!c) throw new Error("Client not found.");
  return c;
}

export async function checkProducts(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  let msg: { ok?: string; error?: string };
  try { const a = await auditProducts(c); const bad = a.rows.filter((r) => r.issues.length).length; msg = { ok: `Checked ${a.checked} of ${a.total} products · ${bad} need work.` }; }
  catch (e) { msg = { error: text(e) }; }
  done(c.id, msg);
}

export async function fixProducts(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  let msg: { ok?: string; error?: string };
  try {
    if (!(await isConfigured.ai())) throw new Error("Set up an AI provider in Settings first.");
    const urls = fd.getAll("product").map(String).filter((u) => /^https?:\/\//.test(u)).slice(0, 15);
    const r = await writeProductFixes(c, urls);
    msg = { ok: `${r.made} change${r.made === 1 ? "" : "s"} for ${r.products} product${r.products === 1 ? "" : "s"} sent to To approve.${r.failed.length ? ` ${r.failed.length} skipped (AI gave no answer); try them again.` : ""}` };
  } catch (e) { msg = { error: text(e) }; }
  done(c.id, msg);
}
