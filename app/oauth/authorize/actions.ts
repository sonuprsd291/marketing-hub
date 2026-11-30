"use server";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { createCode, getClient, redirectMatches, SCOPE } from "@/lib/oauth";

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
  const code = await createCode({ clientId, userId: session.userId, redirectUri, codeChallenge: challenge, scope: SCOPE, resource: f(fd, "resource") || null });
  back.searchParams.set("code", code);
  back.searchParams.set("iss", process.env.APP_URL?.replace(/\/+$/, "") ?? "");
  if (!back.searchParams.get("iss")) back.searchParams.delete("iss");
  redirect(back.toString());
}
