import { NextResponse, type NextRequest } from "next/server";

/** Optimistic auth check: bounce visitors without a session cookie to /login. */
export function proxy(request: NextRequest) {
  if (!request.cookies.has("mh_session")) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!login|join|api/cron|api/media|_next/static|_next/image|favicon.ico|icon|apple-icon|manifest.webmanifest|icon-).*)"],
};
