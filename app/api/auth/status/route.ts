import { NextResponse } from "next/server";
import { getSetting } from "@/lib/db/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Tells the login page whether to show "create passcode" or "enter passcode". */
export async function GET() {
  const hasPasscode = !!getSetting("auth_passcode_hash");
  const secretConfigured = !!(process.env.RYVLO_AUTH_SECRET && process.env.RYVLO_AUTH_SECRET.length >= 16);
  return NextResponse.json({ hasPasscode, secretConfigured });
}
