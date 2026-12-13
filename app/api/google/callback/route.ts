import { NextResponse, type NextRequest } from "next/server";
import { hasPermission } from "@/lib/permissions";
import { getSession } from "@/lib/auth";
import { exchangeGoogleCode } from "@/lib/integrations/google";
import { connectNote } from "@/lib/google-scopes";

const base=(r:Request)=>process.env.APP_URL||r.url;

export async function GET(request: NextRequest) {
  const to = (q: string) => NextResponse.redirect(new URL(`/settings?tab=connections&${q}`, base(request)));
  const user=await getSession();
  if(!user)return NextResponse.redirect(new URL("/login",base(request)));
  if(!hasPermission(user.role,"manage_settings"))return new Response("Forbidden",{status:403});
  const { searchParams } = request.nextUrl;
  const error = searchParams.get("error");
  if (error) return to(`error=${encodeURIComponent(`Google: ${error}`)}`);
  const state = searchParams.get("state");
  if (!state || state !== request.cookies.get("g_oauth_state")?.value) {
    return to("error=OAuth+state+mismatch+—+please+try+again");
  }
  let note: string | null;
  try {
    note = connectNote(await exchangeGoogleCode(searchParams.get("code") ?? ""));
  } catch (e) {
    return to(`error=${encodeURIComponent(e instanceof Error ? e.message : String(e))}`);
  }
  // Connected either way; unticked permissions are shown as a warning so they're fixed before a sync fails.
  const res = to(note ? `error=${encodeURIComponent(note)}` : "ok=Google+connected");
  res.cookies.delete("g_oauth_state");
  return res;
}
