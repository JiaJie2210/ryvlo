// GET   /api/settings/policies  → all action_policies rows (gateway guardrails).
// PATCH /api/settings/policies {action_type, enabled?, max_per_day?, max_amount_cents?}
//   → update a single policy's toggle/caps. action_type is validated against the
//   ActionType union and must already exist (seeded in migrations). Refund-prep
//   stays prepare-only regardless (CLAUDE.md #7) — this only tunes caps/toggles.

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { nowIso } from "@/lib/time";
import { listPolicies } from "@/lib/db/queries";
import type { ActionPolicy, ActionType } from "@/lib/db/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ACTION_TYPES: ActionType[] = [
  "gmail_create_draft",
  "gmail_send_email",
  "stripe_create_payment_link",
  "stripe_send_invoice",
  "stripe_refund_prep",
  "calendly_single_use_link",
  "make_retry_dlq",
  "vercel_redeploy",
  "sentry_ack_issue",
  "local_create",
  "local_update",
];

export function GET() {
  return NextResponse.json({ policies: listPolicies() });
}

export async function PATCH(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const actionType = typeof body.action_type === "string" ? body.action_type : "";
  if (!ACTION_TYPES.includes(actionType as ActionType)) {
    return NextResponse.json({ error: "invalid action_type" }, { status: 400 });
  }

  const existing = db
    .prepare("SELECT * FROM action_policies WHERE action_type = ?")
    .get(actionType) as ActionPolicy | undefined;
  if (!existing) return NextResponse.json({ error: "policy not found" }, { status: 404 });

  const sets: string[] = [];
  const vals: unknown[] = [];

  if ("enabled" in body) {
    const on = body.enabled === true || body.enabled === 1 || body.enabled === "1";
    sets.push("enabled = ?");
    vals.push(on ? 1 : 0);
  }
  if ("max_per_day" in body) {
    const n = Number(body.max_per_day);
    if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0) {
      return NextResponse.json({ error: "max_per_day must be a non-negative integer" }, { status: 400 });
    }
    sets.push("max_per_day = ?");
    vals.push(n);
  }
  if ("max_amount_cents" in body) {
    if (body.max_amount_cents === null) {
      sets.push("max_amount_cents = ?");
      vals.push(null);
    } else {
      const n = Number(body.max_amount_cents);
      if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0) {
        return NextResponse.json(
          { error: "max_amount_cents must be a non-negative integer or null" },
          { status: 400 }
        );
      }
      sets.push("max_amount_cents = ?");
      vals.push(n);
    }
  }

  if (sets.length === 0) return NextResponse.json({ error: "no updatable fields" }, { status: 400 });

  sets.push("updated_at = ?");
  vals.push(nowIso());
  vals.push(actionType);
  db.prepare(`UPDATE action_policies SET ${sets.join(", ")} WHERE action_type = ?`).run(...vals);

  const row = db.prepare("SELECT * FROM action_policies WHERE action_type = ?").get(actionType);
  return NextResponse.json({ policy: row });
}
