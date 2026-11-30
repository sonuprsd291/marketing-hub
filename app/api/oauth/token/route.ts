import { exchange, OAuthError } from "@/lib/oauth";

const headers = { "Cache-Control": "no-store", Pragma: "no-cache" };
export async function POST(req: Request) {
  let p: URLSearchParams;
  const type = req.headers.get("content-type") ?? "";
  try { p = type.includes("application/json") ? new URLSearchParams(Object.entries(await req.json() as Record<string, string>)) : new URLSearchParams(await req.text()); }
  catch { return Response.json({ error: "invalid_request", error_description: "Unreadable body." }, { status: 400, headers }); }
  try { return Response.json(await exchange(p), { headers }); }
  catch (e) {
    if (e instanceof OAuthError) return Response.json({ error: e.code, error_description: e.message }, { status: e.status, headers });
    console.error("oauth token", e);
    return Response.json({ error: "server_error" }, { status: 500, headers });
  }
}
