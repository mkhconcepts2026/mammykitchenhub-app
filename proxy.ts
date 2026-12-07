import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export function proxy(request: NextRequest) {
  if (request.nextUrl.pathname === "/rider/signup") { return NextResponse.next(); }

  const authCookie = request.cookies
    .getAll()
    .find((cookie) =>
      cookie.name.includes("auth-token")
    );

  if (!authCookie) {
    return NextResponse.redirect(
      new URL("/login", request.url)
    );
  }

  return NextResponse.next();

}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/vendor/:path*",
    "/vendor-dashboard-v2/:path*",
    "/rider/:path*",
    "/manager/:path*",
    "/admin/:path*",
    "/hr/:path*",
    "/finance/:path*",
    "/support/:path*",
    "/marketing-growth/:path*",
  ],
};
