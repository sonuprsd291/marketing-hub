"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, oauthTokens } from "@/lib/db";
import { requireUser } from "@/lib/auth";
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
