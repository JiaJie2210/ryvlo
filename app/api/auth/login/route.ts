import { NextResponse } from "next/server";
import { getSetting, setSetting } from "@/lib/db/queries";
import { SESSION_COOKIE, SESSION_MAX_AGE_SECONDS, sha256Hex, signSession } from "@/lib/auth";
import { getLockState, recordAttempt } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Single-user login. First run (no passcode stored) sets the passcode; after
 * that it verifies. On success, issues an HMAC-signed httpOnly session cookie.
 *
 * Rate-limited: every verify attempt is logged to `auth_attempts`. After 5
 * failures in 15 min, further attempts are locked for 15 min (HTTP 429 +
 * Retry-After). A correct passcode clears the streak. The first-run "create
 * passcode" path is exempt from lockout (nothing to brute-force yet).
 */
export async function POST(req: Request) {
  if (!process.env.RYVLO_AUTH_SECRET || process.env.RYVLO_AUTH_SECRET.length < 16) {
    return NextResponse.json(
      { error: "Server auth secret not configured. Set RYVLO_AUTH_SECRET in .env.local and restart." },
      { status: 500 }
    );
  }

  const stored = getSetting("auth_passcode_hash");

  // Lockout only applies once a passcode exists (i.e. real login attempts).
  if (stored) {
    const lock = getLockState();
    if (lock.locked) {
      return NextResponse.json(
        {
          error: `Too many attempts. Try again in about ${Math.ceil(
            lock.retryAfterSeconds / 60,
          )} minute(s).`,
          retryAfterSeconds: lock.retryAfterSeconds,
        },
        { status: 429, headers: { "Retry-After": String(lock.retryAfterSeconds) } },
      );
    }
  }

  let body: { passcode?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  const passcode = (body.passcode ?? "").trim();
  if (passcode.length < 6) {
    return NextResponse.json({ error: "Passcode must be at least 6 characters." }, { status: 400 });
  }

  const hash = await sha256Hex(passcode);

  let created = false;
  if (!stored) {
    // First run — establish the passcode. Not a credential check; don't log it
    // as a rate-limited attempt.
    setSetting("auth_passcode_hash", hash);
    created = true;
  } else if (hash !== stored) {
    recordAttempt(false);
    const after = getLockState();
    return NextResponse.json(
      {
        error: "Incorrect passcode.",
        attemptsRemaining: after.remaining,
      },
      { status: 401 },
    );
  } else {
    // Correct passcode — record success (clears the failure streak).
    recordAttempt(true);
  }

  const token = await signSession();
  const isHttps =
    req.headers.get("x-forwarded-proto") === "https" || new URL(req.url).protocol === "https:";
  const res = NextResponse.json({ ok: true, created });
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
  return res;
}
