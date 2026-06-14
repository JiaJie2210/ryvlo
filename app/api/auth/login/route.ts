import { NextResponse } from "next/server";
import { getSetting, setSetting } from "@/lib/db/queries";
import { SESSION_COOKIE, SESSION_MAX_AGE_SECONDS, sha256Hex, signSession } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Single-user login. First run (no passcode stored) sets the passcode; after
 * that it verifies. On success, issues an HMAC-signed httpOnly session cookie.
 */
export async function POST(req: Request) {
  if (!process.env.RYVLO_AUTH_SECRET || process.env.RYVLO_AUTH_SECRET.length < 16) {
    return NextResponse.json(
      { error: "Server auth secret not configured. Set RYVLO_AUTH_SECRET in .env.local and restart." },
      { status: 500 }
    );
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
  const stored = getSetting("auth_passcode_hash");

  let created = false;
  if (!stored) {
    // First run — establish the passcode.
    setSetting("auth_passcode_hash", hash);
    created = true;
  } else if (hash !== stored) {
    return NextResponse.json({ error: "Incorrect passcode." }, { status: 401 });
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
