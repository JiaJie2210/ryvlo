// GET /api/settings/secrets/status → which providers are configured, their
//   verify status, last4, and last_verified_at. Delegates to secretsStatus(),
//   which NEVER returns the raw token (CLAUDE.md #6; design 04 §4).

import { NextResponse } from "next/server";
import { secretsStatus } from "@/lib/secrets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({ secrets: secretsStatus() });
}
