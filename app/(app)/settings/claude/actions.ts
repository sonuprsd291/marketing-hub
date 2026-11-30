"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, oauthTokens } from "@/lib/db";
import { requireUser, requirePermission } from "@/lib/auth";
import { setSetting } from "@/lib/settings";
import { hasPermission } from "@/lib/permissions";
import { revokeToken } from "@/lib/oauth";

/** Disconnect one Claude connection. Owners and admins can disconnect anyone's; others only their own. */
export async function revokeClaudeConnection(fd: FormData) {
  const u = await requireUser();
  const id = z.uuid().parse(String(fd.get("id")));
  const row = await db.query.oauthTokens.findFirst({ where: eq(oauthTokens.id, id) });
  let msg = "Disconnected. Claude can no longer read the Hub with that connection.";
  if (!row || (row.userId !== u.userId && !hasPermission(u.role, "manage_settings"))) msg = "Connection not found.";
  else await revokeToken(id);
  revalidatePath("/settings");
  redirect(`/settings?tab=connections&ok=${encodeURIComponent(msg)}#settings-claude`);
}

/** Owner/admin: what connections may change through Claude. Turning it down applies immediately to existing connections. */
export async function saveClaudeWriteMode(fd: FormData) {
  await requirePermission("manage_settings");
  const mode = z.enum(["off", "drafts", "approve"]).parse(String(fd.get("mode")));
  await setSetting("claude_write_mode", mode);
  revalidatePath("/settings");
  redirect(`/settings?tab=connections&ok=${encodeURIComponent(mode === "off" ? "Claude is read only." : mode === "drafts" ? "Claude can create drafts (on connections granted write access)." : "Claude can create drafts and approve changes (on connections granted write access).")}#settings-claude`);
}
