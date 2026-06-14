import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/auth";

/**
 * Auth gate (Next.js "proxy" convention, formerly middleware). Every request
 * that is not explicitly public must carry a valid session cookie, or it is
 * bounced to /login (pages) / 401 (API). This is the wall that makes remote
 * (Tailscale) access safe — without it, anyone who reached the host would have
 * full control of the token-holding agent.
 */

const PUBLIC_PATHS = [
  /^\/login(?:\/|$)/,
  /^\/api\/auth\//,
  /^\/_next\//,
  /^\/favicon\.ico$/,
  /\.(?:svg|png|jpg|jpeg|gif|ico|webp|txt|woff2?)$/i,
];

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC_PATHS.some((re) => re.test(pathname))) return NextResponse.next();

  const ok = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (ok) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = `?next=${encodeURIComponent(pathname)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
