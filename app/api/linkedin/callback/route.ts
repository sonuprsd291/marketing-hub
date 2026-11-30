import { NextResponse, type NextRequest } from "next/server";
import { hasPermission } from "@/lib/permissions";
import { getSession } from "@/lib/auth";
import { exchangeLinkedinCode } from "@/lib/integrations/linkedin";

const base = (r: Request) => process.env.APP_URL || r.url;

export async function GET(request: NextRequest) {
  const to = (q: string) => NextResponse.redirect(new URL(`/settings?tab=connections&${q}#linkedin`, base(request)));
  const user = await getSession();
  if (!user) return NextResponse.redirect(new URL("/login", base(request)));
  if (!hasPermission(user.role, "manage_settings")) return new Response("Forbidden", { status: 403 });
  const p = request.nextUrl.searchParams;
  if (p.get("error")) return to(`error=${encodeURIComponent(`LinkedIn: ${p.get("error_description") || p.get("error")}`)}`);
  const state = p.get("state");
  if (!state || state !== request.cookies.get("li_oauth_state")?.value) return to("error=OAuth+state+mismatch+—+please+try+again");
  try { await exchangeLinkedinCode(p.get("code") ?? ""); }
  catch (e) { return to(`error=${encodeURIComponent(e instanceof Error ? e.message : String(e))}`); }
  const res = to("ok=LinkedIn+connected");
  res.cookies.delete("li_oauth_state");
  return res;
}
