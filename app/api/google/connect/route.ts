import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { getSession } from "@/lib/auth";
import { googleAuthUrl } from "@/lib/integrations/google";
import { getGoogleConfig } from "@/lib/google-config";

export async function GET(request: Request) {
  if (!(await getSession())) return NextResponse.redirect(new URL("/login", request.url));
  const config = await getGoogleConfig();
  if (!config.clientId || !config.clientSecret) {
    return NextResponse.redirect(new URL("/settings?error=Save+your+Google+OAuth+client+ID+and+secret+first", request.url));
  }
  const state = randomBytes(16).toString("hex");
  const res = NextResponse.redirect(await googleAuthUrl(state));
  res.cookies.set("g_oauth_state", state, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 600, path: "/" });
  return res;
}
