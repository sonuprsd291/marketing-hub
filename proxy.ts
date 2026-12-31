import { NextResponse, type NextRequest } from "next/server";
import { jwtVerify } from "jose";

/**
 * First-line auth check: visitors without a valid, unexpired session token are sent to /login.
 * /review is left out: it has its own sign-in for Meta's app reviewers (lib/meta-review.ts).
 * This checks the signature and expiry only. Pages and server actions still load the account from the
 * database (getSession / requireUser / requirePermission), which is what enforces roles and revoked sessions.
 */
async function hasValidToken(token: string | undefined) {
  const secret = process.env.AUTH_SECRET;
  if (!token || !secret || secret.length < 16) return false;
  try {
    await jwtVerify(token, new TextEncoder().encode(secret), { algorithms: ["HS256"] });
    return true;
  } catch {
    return false;
  }
}

export async function proxy(request: NextRequest) {
  if (!(await hasValidToken(request.cookies.get("mh_session")?.value))) {
    const login = new URL("/login", request.url);
    // Claude connector consent: come back to it after signing in.
    if (request.nextUrl.pathname === "/oauth/authorize") login.searchParams.set("next", `${request.nextUrl.pathname}${request.nextUrl.search}`);
    return NextResponse.redirect(login);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!login|\\.well-known|api/mcp|api/oauth|forgot-password|reset-password|join|onboard|review$|api/wp-plugin/update|api/wp-plugin/download|api/cron|api/media|api/sheet-feed|api/suite/|_next/static|_next/image|favicon.ico|icon|apple-icon|manifest.webmanifest|sw.js|icon-).*)"],
};
