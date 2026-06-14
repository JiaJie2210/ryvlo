// GET /api/sync/status → sync_state rows verbatim. Powers the SyncBadge
// staleness UI (fresh / amber / red from last_success_at, interval, failures).

import { NextResponse } from "next/server";
import { syncStates } from "@/lib/db/queries";

export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({ sources: syncStates() });
}
