import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { hasPermission } from "@/lib/permissions";
import { getSession } from "@/lib/auth";
import { linkedinAuthUrl } from "@/lib/integrations/linkedin";

const base = (r: Request) => process.env.APP_URL || r.url;

export async function GET(request: Request) {
  const user = await getSession();
  if (!user) return NextResponse.redirect(new URL("/login", base(request)));
  if (!hasPermission(user.role, "manage_settings")) return new Response("Forbidden", { status: 403 });
  const state = randomBytes(16).toString("hex");
  let url: string;
  try { url = await linkedinAuthUrl(state); }
  catch (e) { return NextResponse.redirect(new URL(`/settings?tab=connections&error=${encodeURIComponent(e instanceof Error ? e.message : String(e))}#linkedin`, base(request))); }
  const res = NextResponse.redirect(url);
  res.cookies.set("li_oauth_state", state, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 600, path: "/" });
  return res;
}
