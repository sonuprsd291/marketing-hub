"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth";
import { clearLinkedinSignIn, getLinkedinConfig, saveLinkedinConfig } from "@/lib/service-config";

const f = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
function done(msg: { ok?: string; error?: string }): never {
  const q = new URLSearchParams({ tab: "connections", ...(msg.ok ? { ok: msg.ok } : {}), ...(msg.error ? { error: msg.error } : {}) });
  revalidatePath("/settings");
  redirect(`/settings?${q}#linkedin`);
}

export async function saveLinkedinApp(fd: FormData) {
  await requirePermission("manage_settings");
  const clientId = f(fd, "clientId"), clientSecret = f(fd, "clientSecret");
  if (!/^[A-Za-z0-9]{8,40}$/.test(clientId)) done({ error: "Paste the Client ID from your LinkedIn app (Auth tab)." });
  const saved = await getLinkedinConfig();
  if (!clientSecret && !saved.clientSecret) done({ error: "Paste the Client Secret too." });
  if (clientSecret && clientSecret.length > 200) done({ error: "That Client Secret is too long." });
  // A different app invalidates the old sign-in
  if (saved.clientId && saved.clientId !== clientId) await clearLinkedinSignIn();
  await saveLinkedinConfig({ clientId, ...(clientSecret ? { clientSecret } : {}) });
  done({ ok: "LinkedIn app saved. Now click Connect LinkedIn." });
}

export async function disconnectLinkedin() {
  await requirePermission("manage_settings");
  await clearLinkedinSignIn();
  done({ ok: "LinkedIn signed out. Pages stay linked to clients; reconnect to keep syncing and posting." });
}
