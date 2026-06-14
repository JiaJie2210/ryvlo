// POST /api/alerts/[id]/ack  → acknowledge an alert (status 'new' → 'acked',
//   stamps acked_at). Idempotent: acking an already-acked alert is a no-op 200.

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { nowIso } from "@/lib/time";
import type { Alert } from "@/lib/db/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const row = db.prepare("SELECT * FROM alerts WHERE id = ?").get(id) as Alert | undefined;
  if (!row) return NextResponse.json({ error: "not found" }, { status: 404 });

  if (row.status === "new") {
    db.prepare("UPDATE alerts SET status = 'acked', acked_at = ? WHERE id = ?").run(nowIso(), id);
  }
  const updated = db.prepare("SELECT * FROM alerts WHERE id = ?").get(id) as Alert;
  return NextResponse.json({ alert: updated });
}
