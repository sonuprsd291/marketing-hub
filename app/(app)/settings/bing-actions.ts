"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth";
import { getBingKey, saveBingKey } from "@/lib/service-config";
import { bingSites } from "@/lib/integrations/bing";
import { db, clients } from "@/lib/db";
import { eq } from "drizzle-orm";
import { hostOf } from "@/lib/integrations/bing";

function done(msg: { ok?: string; error?: string }): never {
  const p = new URLSearchParams({ tab: "connections" });
  if (msg.ok) p.set("ok", msg.ok);
  if (msg.error) p.set("error", msg.error.slice(0, 300));
  revalidatePath("/settings");
  redirect(`/settings?${p}#settings-bing`);
}
async function summary(key: string) {
  const [sites, list] = await Promise.all([bingSites(key), db.select().from(clients).where(eq(clients.active, true))]);
  const hosts = new Set(sites.filter((s) => s.verified).map((s) => hostOf(s.url)));
  const matched = list.filter((c) => c.website && hosts.has(hostOf(c.website))).length;
  return `${sites.length} Bing site${sites.length === 1 ? "" : "s"} found; ${matched} of ${list.length} clients matched by website.`;
}
const safe = (e: unknown) => (e instanceof Error ? e.message.replace(/apikey=[^&\s]+/gi, "apikey=***") : "Bing could not be reached.");

export async function saveBingSettings(fd: FormData) {
  await requirePermission("manage_settings");
  let msg: { ok?: string; error?: string };
  try {
    const key = String(fd.get("apiKey") ?? "").trim();
    if (!key) throw new Error("Paste the API key from Bing Webmaster Tools > Settings > API access.");
    if (!/^[A-Za-z0-9]{20,64}$/.test(key)) throw new Error("That does not look like a Bing Webmaster API key.");
    const info = await summary(key);
    await saveBingKey(key);
    msg = { ok: `Bing Webmaster connected. ${info} Data syncs with the next daily sync.` };
  } catch (e) { msg = { error: safe(e) }; }
  done(msg);
}
export async function testBingSettings() {
  await requirePermission("manage_settings");
  let msg: { ok?: string; error?: string };
  try {
    const key = await getBingKey();
    if (!key) throw new Error("Save the API key first.");
    msg = { ok: await summary(key) };
  } catch (e) { msg = { error: safe(e) }; }
  done(msg);
}
export async function removeBingSettings() {
  await requirePermission("manage_settings");
  await saveBingKey("");
  done({ ok: "Bing Webmaster disconnected." });
}
