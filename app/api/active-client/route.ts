import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { CLIENT_COOKIE } from "@/lib/queries";

/**
 * Remembers the client picked in the sidebar switcher. A plain request rather than a server action:
 * a server action that sets a cookie makes the router re-render the page you are leaving, which
 * doubled the wait when switching clients.
 */
export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (origin && origin !== request.nextUrl.origin) return NextResponse.json({ ok: false }, { status: 403 });
  if (!(await getSession())) return NextResponse.json({ ok: false }, { status: 401 });
  const body = await request.json().catch(() => null) as { id?: unknown } | null;
  const id = typeof body?.id === "string" && /^[0-9a-f-]{36}$/i.test(body.id) ? body.id : null;
  const jar = await cookies();
  if (id) jar.set(CLIENT_COOKIE, id, { path: "/", sameSite: "lax", httpOnly: true, maxAge: 60 * 60 * 24 * 365 });
  else jar.delete(CLIENT_COOKIE);
  return NextResponse.json({ ok: true });
}
