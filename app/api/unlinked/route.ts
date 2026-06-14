// GET  /api/unlinked → mirror rows not yet linked to a client (the "Unlinked
//   items" inbox; completeness critique #8). Invoices and meetings with
//   client_id IS NULL.
// POST /api/unlinked {table:'invoices'|'meetings', id, clientId}
//   → link the mirror row to a client and write an audited agent_actions row
//   (actor='user', action_type='local_update'). Sync only ever gains/loses the
//   client_id link — SOT fields are never touched (CLAUDE.md #4).

import { NextResponse } from "next/server";
import { db, uuid } from "@/lib/db";
import { nowIso } from "@/lib/time";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  const invoices = db
    .prepare(
      `SELECT * FROM invoices
        WHERE client_id IS NULL AND status IS NOT NULL
        ORDER BY synced_at DESC LIMIT 100`
    )
    .all();
  const meetings = db
    .prepare(
      `SELECT * FROM meetings
        WHERE client_id IS NULL AND status = 'active'
        ORDER BY start_time DESC LIMIT 100`
    )
    .all();
  return NextResponse.json({
    invoices,
    meetings,
    count: invoices.length + meetings.length,
  });
}

const LINKABLE: Record<string, { pk: string; label: string }> = {
  invoices: { pk: "stripe_id", label: "invoice" },
  meetings: { pk: "calendly_uri", label: "meeting" },
};

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const table = typeof body.table === "string" ? body.table : "";
  const cfg = LINKABLE[table];
  if (!cfg) {
    return NextResponse.json({ error: "table must be 'invoices' or 'meetings'" }, { status: 400 });
  }
  const id = typeof body.id === "string" ? body.id.trim() : "";
  if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });
  const clientId = typeof body.clientId === "string" ? body.clientId.trim() : "";
  if (!clientId) return NextResponse.json({ error: "clientId is required" }, { status: 400 });

  const row = db.prepare(`SELECT ${cfg.pk} FROM ${table} WHERE ${cfg.pk} = ?`).get(id);
  if (!row) return NextResponse.json({ error: `${cfg.label} not found` }, { status: 404 });

  const client = db
    .prepare("SELECT id, name FROM clients WHERE id = ? AND deleted_at IS NULL")
    .get(clientId) as { id: string; name: string } | undefined;
  if (!client) return NextResponse.json({ error: "client not found" }, { status: 400 });

  const now = nowIso();
  const link = db.transaction(() => {
    db.prepare(`UPDATE ${table} SET client_id = ? WHERE ${cfg.pk} = ?`).run(clientId, id);
    db.prepare(
      `INSERT INTO agent_actions
         (id, run_id, action_type, status, actor, summary, input_json, entity_ref,
          undo_type, created_at, finished_at)
       VALUES (?, NULL, 'local_update', 'success', 'user', ?, ?, ?, 'none', ?, ?)`
    ).run(
      uuid(),
      `Linked ${cfg.label} ${id} to client ${client.name}`,
      JSON.stringify({ table, id, clientId }),
      `${table}:${id}`,
      now,
      now
    );
  });
  link();

  const updated = db.prepare(`SELECT * FROM ${table} WHERE ${cfg.pk} = ?`).get(id);
  return NextResponse.json({ ok: true, table, id, clientId, row: updated });
}
