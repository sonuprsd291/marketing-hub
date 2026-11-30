"use server";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { headers } from "next/headers";
import { baseUrl, createCode, getClient, getWriteMode, redirectMatches, SCOPE, WRITE_SCOPE } from "@/lib/oauth";
import { hasPermission } from "@/lib/permissions";

const f = (fd: FormData, k: string) => String(fd.get(k) ?? "");

/** Consent result: re-validates everything from the form, then sends the browser back to Claude. */
export async function decide(fd: FormData) {
  const session = await getSession();
  if (!session) redirect("/login");
  const clientId = f(fd, "client_id"), redirectUri = f(fd, "redirect_uri"), state = f(fd, "state"), challenge = f(fd, "code_challenge");
  const client = await getClient(clientId);
  if (!client || !redirectMatches(client.redirectUris, redirectUri) || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) redirect("/oauth/authorize?invalid=1");
  const back = new URL(redirectUri);
  if (state) back.searchParams.set("state", state);
  if (fd.get("decision") !== "allow") { back.searchParams.set("error", "access_denied"); redirect(back.toString()); }
  // Changes only when the agency allows them, the person ticked the box, and their role can edit.
  const write = fd.get("write") === "on" && (await getWriteMode()) !== "off" && hasPermission(session.role, "edit_content");
  const code = await createCode({ clientId, userId: session.userId, redirectUri, codeChallenge: challenge, scope: write ? `${SCOPE} ${WRITE_SCOPE}` : SCOPE, resource: f(fd, "resource") || null });
  back.searchParams.set("code", code);
  back.searchParams.set("iss", baseUrl(await headers()));
  redirect(back.toString());
}
