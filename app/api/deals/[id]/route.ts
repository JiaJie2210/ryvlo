// GET    /api/deals/[id]
// PATCH  /api/deals/[id]  → update fields. PATCH {stage} (kanban drag) sets
//   stage_changed_at = now whenever the stage actually changes. lost_reason
//   accepted alongside stage='lost'.
// DELETE /api/deals/[id]  → soft delete.

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { nowIso } from "@/lib/time";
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

function getLive(id: string) {
  return db.prepare("SELECT * FROM deals WHERE id = ? AND deleted_at IS NULL").get(id) as
    | { stage: DealStage }
    | undefined;
}

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const row = db.prepare("SELECT * FROM deals WHERE id = ? AND deleted_at IS NULL").get(id);
  if (!row) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ deal: row });
}

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const current = getLive(id);
  if (!current) return NextResponse.json({ error: "not found" }, { status: 404 });

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const sets: string[] = [];
  const vals: unknown[] = [];
  const pushStr = (col: string) => {
    if (col in body) {
      const v = body[col];
      sets.push(`${col} = ?`);
      vals.push(typeof v === "string" && v.trim().length > 0 ? v.trim() : null);
    }
  };

  if ("title" in body) {
    const t = typeof body.title === "string" ? body.title.trim() : "";
    if (!t) return NextResponse.json({ error: "title cannot be empty" }, { status: 400 });
    sets.push("title = ?");
    vals.push(t);
  }

  if ("stage" in body) {
    if (!DEAL_STAGES.includes(body.stage as DealStage)) {
      return NextResponse.json({ error: "invalid stage" }, { status: 400 });
    }
    const nextStage = body.stage as DealStage;
    sets.push("stage = ?");
    vals.push(nextStage);
    if (nextStage !== current.stage) {
      sets.push("stage_changed_at = ?");
      vals.push(nowIso());
    }
  }

  if ("value_cents" in body) {
    if (body.value_cents === null) {
      sets.push("value_cents = ?");
      vals.push(null);
    } else {
      const n = Number(body.value_cents);
      if (!Number.isFinite(n) || !Number.isInteger(n)) {
        return NextResponse.json({ error: "value_cents must be an integer" }, { status: 400 });
      }
      sets.push("value_cents = ?");
      vals.push(n);
    }
  }

  if ("currency" in body && typeof body.currency === "string" && body.currency.trim()) {
    sets.push("currency = ?");
    vals.push(body.currency.trim().toUpperCase());
  }

  pushStr("client_id");
  pushStr("contact_id");
  pushStr("next_step");
  pushStr("expected_close");
  pushStr("lost_reason");

  if (sets.length === 0) return NextResponse.json({ error: "no updatable fields" }, { status: 400 });

  sets.push("updated_at = ?");
  vals.push(nowIso());
  vals.push(id);
  db.prepare(`UPDATE deals SET ${sets.join(", ")} WHERE id = ?`).run(...vals);

  const row = db.prepare("SELECT * FROM deals WHERE id = ?").get(id);
  return NextResponse.json({ deal: row });
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!getLive(id)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const now = nowIso();
  db.prepare("UPDATE deals SET deleted_at = ?, updated_at = ? WHERE id = ?").run(now, now, id);
  return NextResponse.json({ ok: true, id, deleted_at: now });
}
