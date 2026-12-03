import { registerClient } from "@/lib/oauth";
import { clientIp } from "@/lib/client-ip";
import { isThrottled, recordAttempt } from "@/lib/auth-throttle";

// RFC 7591 dynamic client registration (Claude only: redirect URIs are restricted).
// Unauthenticated by protocol, so each address gets a small number of registrations per 15 minutes.
export async function POST(req: Request) {
  const ip = clientIp((n) => req.headers.get(n));
  const keys = [{ key: `ip:${ip ?? "unknown"}`, max: 20 }];
  if (await isThrottled("register", keys)) return Response.json({ error: "invalid_client_metadata", error_description: "Too many registrations. Try again in 15 minutes." }, { status: 429, headers: { "Retry-After": "900" } });
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return Response.json({ error: "invalid_client_metadata", error_description: "Body must be JSON." }, { status: 400 }); }
  try {
    const out = await registerClient(body);
    await recordAttempt("register", keys);
    return Response.json(out, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (e) { return Response.json({ error: "invalid_redirect_uri", error_description: e instanceof Error ? e.message : "Invalid registration." }, { status: 400 }); }
}
