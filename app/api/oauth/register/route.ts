import { registerClient } from "@/lib/oauth";

// RFC 7591 dynamic client registration (Claude only: redirect URIs are restricted).
export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return Response.json({ error: "invalid_client_metadata", error_description: "Body must be JSON." }, { status: 400 }); }
  try { return Response.json(await registerClient(body), { status: 201, headers: { "Cache-Control": "no-store" } }); }
  catch (e) { return Response.json({ error: "invalid_redirect_uri", error_description: e instanceof Error ? e.message : "Invalid registration." }, { status: 400 }); }
}
