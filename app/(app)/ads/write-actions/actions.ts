"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth";
import { checkAdsWriteAccess } from "@/lib/ads-write-check";

/** Read-only test of whether the connected Meta / Google logins could change each client's ads. Changes nothing. */
export async function runAdsWriteCheck() {
  await requirePermission("manage_settings");
  let q: string;
  try {
    const r = await checkAdsWriteAccess();
    const all = r.clients.flatMap((c) => c.checks), ok = all.filter((x) => x.canWrite).length;
    q = `ok=${encodeURIComponent(`Checked ${all.length} ad account${all.length === 1 ? "" : "s"}: ${ok} can be changed by the app, ${all.length - ok} read-only. Nothing was changed.`)}`;
  } catch (e) { q = `error=${encodeURIComponent(e instanceof Error ? e.message.slice(0, 200) : "Check failed")}`; }
  revalidatePath("/settings");
  redirect(`/settings?tab=connections&${q}#ads-write`);
}
