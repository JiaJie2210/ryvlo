import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  SESSION_COOKIE,
  verifySession,
  applySecurityHeaders,
  isAllowedOrigin,
} from "@/lib/auth";

/**
 * Auth gate (Next.js "proxy" convention, formerly middleware). Every request
 * that is not explicitly public must carry a valid session cookie, or it is
 * bounced to /login (pages) / 401 (API). This is the wall that makes remote
 * (Tailscale) access safe — without it, anyone who reached the host would have
 * full control of the token-holding agent.
 *
 * On top of the gate this layer adds, on EVERY response:
 *   - hardened security headers (CSP, X-Frame-Options, nosniff, etc.)
 *   - an Origin/Referer check on state-changing methods (CSRF defense-in-depth)
 *
 * Edge-safe: imports only from lib/auth (Web Crypto, no DB).
 */

// PUBLIC paths — each justified in docs/design/11-security.md. These bypass the
// SESSION check only; security headers + origin check still apply to them.
const PUBLIC_PATHS = [
  /^\/login(?:\/|$)/, // the login screen itself (else redirect loop)
  /^\/api\/auth\//, // login/logout/status/change-passcode (login route self-rate-limits)
  /^\/_next\//, // framework assets (build output, no app data)
  /^\/favicon\.ico$/, // icon
  /\.(?:svg|png|jpg|jpeg|gif|ico|webp|txt|woff2?)$/i, // static asset files
];

/** Attach the hardened header bundle to a response and return it. */
function harden(req: NextRequest, res: NextResponse): NextResponse {
  const isHttps =
    req.headers.get("x-forwarded-proto") === "https" ||
    req.nextUrl.protocol === "https:";
  applySecurityHeaders(res.headers, isHttps);
  return res;
}

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // CSRF defense-in-depth: reject cross-site state-changing requests up front,
  // before auth, before routing. Does not touch GET/HEAD (so the SSE chat
  // stream and all reads are unaffected).
  if (!isAllowedOrigin(req.method, req.headers)) {
    return harden(
      req,
      NextResponse.json({ error: "Cross-origin request blocked" }, { status: 403 }),
    );
  }

  if (PUBLIC_PATHS.some((re) => re.test(pathname))) {
    return harden(req, NextResponse.next());
  }

  const ok = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (ok) return harden(req, NextResponse.next());

  if (pathname.startsWith("/api/")) {
    return harden(req, NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
  }
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = `?next=${encodeURIComponent(pathname)}`;
  return harden(req, NextResponse.redirect(url));
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
