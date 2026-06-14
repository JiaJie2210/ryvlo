import { NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Sign out: clear the session cookie. Match the cookie attributes used when it
 * was set (httpOnly, path=/, sameSite=lax) so the browser actually replaces it,
 * and expire it immediately. The client then navigates to /login.
 *
 * Idempotent and safe to call without a body. The proxy treats /api/auth/* as
 * public, so logging out never itself requires a valid session.
 */
export async function POST(req: Request) {
  const isHttps =
    req.headers.get("x-forwarded-proto") === "https" || new URL(req.url).protocol === "https:";
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    maxAge: 0,
  });
  return res;
}
