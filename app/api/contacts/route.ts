// GET  /api/contacts?clientId=...  → non-deleted contacts (optional client filter)
// POST /api/contacts {name, client_id?, email?, phone?, role?}
//   → create a manual contact. NOTE: auto_email_ok is NOT settable here — it is the
//   UI-only send-wall flag and may only be changed via PATCH /api/contacts/[id]
//   (CLAUDE.md #8).

import { NextResponse } from "next/server";
import { db, uuid } from "@/lib/db";
import { nowIso } from "@/lib/time";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const clientId = new URL(req.url).searchParams.get("clientId");
  const rows = clientId
    ? db
        .prepare(
          "SELECT * FROM contacts WHERE deleted_at IS NULL AND client_id = ? ORDER BY created_at DESC"
        )
        .all(clientId)
    : db
        .prepare("SELECT * FROM contacts WHERE deleted_at IS NULL ORDER BY created_at DESC")
        .all();
  return NextResponse.json({ contacts: rows });
}

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) return NextResponse.json({ error: "name is required" }, { status: 400 });

  const str = (k: string) =>
    typeof body[k] === "string" && (body[k] as string).trim().length > 0
      ? (body[k] as string).trim()
      : null;

  const clientId = str("client_id");
  if (clientId) {
    const exists = db
      .prepare("SELECT 1 FROM clients WHERE id = ? AND deleted_at IS NULL")
      .get(clientId);
    if (!exists) return NextResponse.json({ error: "client_id not found" }, { status: 400 });
  }

  const id = uuid();
  const now = nowIso();
  db.prepare(
    `INSERT INTO contacts (id, client_id, name, email, phone, role, source, apollo_id,
                           auto_email_ok, deleted_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'manual', NULL, 0, NULL, ?, ?)`
  ).run(id, clientId, name, str("email"), str("phone"), str("role"), now, now);

  const row = db.prepare("SELECT * FROM contacts WHERE id = ?").get(id);
  return NextResponse.json({ contact: row }, { status: 201 });
}
