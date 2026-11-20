import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { hasPermission } from "@/lib/permissions";
import { getSession } from "@/lib/auth";
import { googleAuthUrl } from "@/lib/integrations/google";
import { getGoogleConfig } from "@/lib/google-config";

const base=(r:Request)=>process.env.APP_URL||r.url;

export async function GET(request: Request) {
  const user=await getSession();
  if(!user)return NextResponse.redirect(new URL("/login",base(request)));
  if(!hasPermission(user.role,"manage_settings"))return new Response("Forbidden",{status:403});
  const config = await getGoogleConfig();
  if (!config.clientId || !config.clientSecret) {
    return NextResponse.redirect(new URL("/settings?error=Save+your+Google+OAuth+client+ID+and+secret+first", base(request)));
  }
  const state = randomBytes(16).toString("hex");
  const res = NextResponse.redirect(await googleAuthUrl(state));
  res.cookies.set("g_oauth_state", state, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 600, path: "/" });
  return res;
}
