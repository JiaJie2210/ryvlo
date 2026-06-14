// POST /api/sync/run {source?} → force the source(s) due now and run a tick
// inline (awaited), so the UI can refresh on the response. Also the dev "Sync
// now" / "tick now" button path when RYVLO_SCHEDULER is off.

import { NextResponse } from "next/server";
import { runNow } from "@/lib/sync/engine";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  let source: string | undefined;
  try {
    const body = (await req.json()) as { source?: unknown } | null;
    if (body && typeof body.source === "string" && body.source.length > 0) {
      source = body.source;
    }
  } catch {
    // empty body → run all enabled sources
  }
  try {
    const sources = await runNow(source);
    return NextResponse.json({ ok: true, sources });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
