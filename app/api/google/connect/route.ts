import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { getSession } from "@/lib/auth";
import { googleAuthUrl } from "@/lib/integrations/google";
import { isConfigured } from "@/lib/settings";

export async function GET(request: Request) {
  if (!(await getSession())) return NextResponse.redirect(new URL("/login", request.url));
  if (!isConfigured.googleApp()) {
    return NextResponse.redirect(new URL("/settings?error=Set+GOOGLE_CLIENT_ID+and+GOOGLE_CLIENT_SECRET+first", request.url));
  }
  const state = randomBytes(16).toString("hex");
  const res = NextResponse.redirect(googleAuthUrl(state));
  res.cookies.set("g_oauth_state", state, { httpOnly: true, sameSite: "lax", maxAge: 600, path: "/" });
  return res;
}
