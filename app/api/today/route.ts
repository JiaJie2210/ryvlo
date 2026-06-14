// GET /api/today → Mission Control aggregate (due tasks, today's meetings, open
//   alerts, overdue invoices, last agent actions, outstanding total, unlinked
//   count). Delegates to the shared todayOverview() helper, which uses local-
//   timezone day bounds (never SQLite date('now') — CLAUDE.md #3).

import { NextResponse } from "next/server";
import { todayOverview } from "@/lib/db/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(todayOverview());
}
