"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, clients } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { syncSocialMedia } from "@/lib/social-media-sync";

const safeBack = (v: string) => (v.startsWith("/social") ? v : "/social");
export async function refreshPostResults(fd: FormData) {
  await requirePermission("run_automation");
  const back = safeBack(String(fd.get("back") ?? ""));
  let msg: string;
  try {
    const c = await db.query.clients.findFirst({ where: eq(clients.id, z.uuid().parse(String(fd.get("clientId")))) });
    if (!c) throw new Error("Client not found.");
    const r = await syncSocialMedia(c);
    msg = r.errors.length ? `error=${encodeURIComponent(`${r.saved} posts updated. ${r.errors.join(" ")}`)}` : `ok=${encodeURIComponent(`${r.saved} posts updated from Meta.`)}`;
  } catch (e) { msg = `error=${encodeURIComponent(e instanceof Error ? e.message.slice(0, 200) : "Failed")}`; }
  revalidatePath("/social");
  redirect(`${back}${back.includes("?") ? "&" : "?"}${msg}#what-works`);
}
