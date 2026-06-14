// GET /api/alerts?status=new&kind=...  → Mission Control alert feed.
//   Defaults to status='new'. Pass status=all for every status. `kind` is
//   validated against the AlertKind union (alerts.kind has no SQL CHECK — the
//   open list is enforced in TypeScript; completeness critique #4).

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import type { Alert, AlertKind, AlertStatus } from "@/lib/db/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALERT_KINDS: AlertKind[] = [
  "invoice_overdue",
  "payment_received",
  "deploy_failed",
  "scenario_failed",
  "sentry_new",
  "meeting_soon",
  "meeting_canceled",
  "task_due",
  "agent_failed",
  "token_invalid",
  "sync_stale",
  "cap_reached",
  "backup_failed",
  "brief_ready",
  "budget_warning",
];
const ALERT_STATUSES: AlertStatus[] = ["new", "acked", "resolved"];

export function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const statusParam = sp.get("status");
  const kind = sp.get("kind");

  const where: string[] = [];
  const args: unknown[] = [];

  if (statusParam && statusParam !== "all") {
    if (!ALERT_STATUSES.includes(statusParam as AlertStatus)) {
      return NextResponse.json({ error: "invalid status" }, { status: 400 });
    }
    where.push("status = ?");
    args.push(statusParam);
  } else if (!statusParam) {
    where.push("status = ?");
    args.push("new");
  }

  if (kind) {
    if (!ALERT_KINDS.includes(kind as AlertKind)) {
      return NextResponse.json({ error: "invalid alert kind" }, { status: 400 });
    }
    where.push("kind = ?");
    args.push(kind);
  }

  const sql =
    "SELECT * FROM alerts" +
    (where.length ? ` WHERE ${where.join(" AND ")}` : "") +
    " ORDER BY created_at DESC LIMIT 200";
  const rows = db.prepare(sql).all(...args) as Alert[];
  return NextResponse.json({ alerts: rows });
}
