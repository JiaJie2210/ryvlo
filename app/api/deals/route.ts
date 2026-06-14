// GET  /api/deals?stage=...&clientId=...  → non-deleted deals (optional filters)
// POST /api/deals {title, client_id?, contact_id?, value_cents?, currency?, stage?,
//                  next_step?, expected_close?}
//   → create a deal. New deals get stage_changed_at = now.

import { NextResponse } from "next/server";
import { db, uuid } from "@/lib/db";
import { nowIso } from "@/lib/time";
import { getSetting } from "@/lib/db/queries";
import type { DealStage } from "@/lib/db/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEAL_STAGES: DealStage[] = [
  "lead",
  "qualified",
  "proposal",
  "negotiation",
  "won",
  "lost",
];

export function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const stage = sp.get("stage");
  const clientId = sp.get("clientId");
  const where = ["deleted_at IS NULL"];
  const args: unknown[] = [];
  if (stage && DEAL_STAGES.includes(stage as DealStage)) {
    where.push("stage = ?");
    args.push(stage);
  }
  if (clientId) {
    where.push("client_id = ?");
    args.push(clientId);
  }
  const rows = db
    .prepare(`SELECT * FROM deals WHERE ${where.join(" AND ")} ORDER BY created_at DESC`)
    .all(...args);
  return NextResponse.json({ deals: rows });
}

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!title) return NextResponse.json({ error: "title is required" }, { status: 400 });

  const str = (k: string) =>
    typeof body[k] === "string" && (body[k] as string).trim().length > 0
      ? (body[k] as string).trim()
      : null;

  let stage: DealStage = "lead";
  if ("stage" in body) {
    if (!DEAL_STAGES.includes(body.stage as DealStage)) {
      return NextResponse.json({ error: "invalid stage" }, { status: 400 });
    }
    stage = body.stage as DealStage;
  }

  let valueCents: number | null = null;
  if (body.value_cents !== undefined && body.value_cents !== null) {
    const n = Number(body.value_cents);
    if (!Number.isFinite(n) || !Number.isInteger(n)) {
      return NextResponse.json({ error: "value_cents must be an integer" }, { status: 400 });
    }
    valueCents = n;
  }

  const currency =
    typeof body.currency === "string" && body.currency.trim().length > 0
      ? body.currency.trim().toUpperCase()
      : (getSetting("default_currency") ?? "USD");

  const id = uuid();
  const now = nowIso();
  db.prepare(
    `INSERT INTO deals (id, client_id, contact_id, title, value_cents, currency, stage,
                        next_step, expected_close, lost_reason, stage_changed_at,
                        deleted_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, ?, ?)`
  ).run(
    id,
    str("client_id"),
    str("contact_id"),
    title,
    valueCents,
    currency,
    stage,
    str("next_step"),
    str("expected_close"),
    now,
    now,
    now
  );

  const row = db.prepare("SELECT * FROM deals WHERE id = ?").get(id);
  return NextResponse.json({ deal: row }, { status: 201 });
}
