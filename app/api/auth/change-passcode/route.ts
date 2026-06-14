import { NextResponse } from "next/server";
import { getSetting, setSetting } from "@/lib/db/queries";
import { SESSION_COOKIE, sha256Hex, verifySession } from "@/lib/auth";
import { authAttemptStats } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Change the login passcode. Requires a valid session (this route lives under
 * /api/auth/ which the proxy treats as public for the LOGIN flow, so we must
 * re-check the session here — an attacker without a session must never be able
 * to rotate the passcode). Verifies the current passcode, then replaces the
 * stored SHA-256 hash. Existing sessions stay valid (they are signed by
 * RYVLO_AUTH_SECRET, not derived from the passcode); to force re-login on other
 * devices, rotate RYVLO_AUTH_SECRET — see SECURITY.md.
 */
function readSessionCookie(req: Request): string | undefined {
  const raw = req.headers.get("cookie") ?? "";
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === SESSION_COOKIE) return decodeURIComponent(v.join("="));
  }
  return undefined;
}

/**
 * GET → auth health for the Security UI: last successful login, recent failed
 * attempts, current lock state. Session-protected (never leaks to anon). No
 * tokens or passcodes ever cross this boundary.
 */
export async function GET(req: Request) {
  const authed = await verifySession(readSessionCookie(req));
  if (!authed) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({
    hasPasscode: !!getSetting("auth_passcode_hash"),
    isHttps: req.headers.get("x-forwarded-proto") === "https" || new URL(req.url).protocol === "https:",
    ...authAttemptStats(),
  });
}

export async function POST(req: Request) {
  // Must be authenticated to change the passcode.
  const authed = await verifySession(readSessionCookie(req));
  if (!authed) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: { current?: string; next?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }

  const current = (body.current ?? "").trim();
  const next = (body.next ?? "").trim();

  if (next.length < 6) {
    return NextResponse.json(
      { error: "New passcode must be at least 6 characters." },
      { status: 400 },
    );
  }
  if (next === current) {
    return NextResponse.json(
      { error: "New passcode must differ from the current one." },
      { status: 400 },
    );
  }

  const stored = getSetting("auth_passcode_hash");
  if (!stored) {
    return NextResponse.json(
      { error: "No passcode is set yet. Set one from the login screen first." },
      { status: 400 },
    );
  }

  const currentHash = await sha256Hex(current);
  if (currentHash !== stored) {
    return NextResponse.json({ error: "Current passcode is incorrect." }, { status: 401 });
  }

  setSetting("auth_passcode_hash", await sha256Hex(next));
  return NextResponse.json({ ok: true });
}
