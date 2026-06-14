// GET  /api/notes?kind=...&entityTable=...&entityId=...  → non-deleted notes
// POST /api/notes {body_md, title?, kind?, entity_table?, entity_id?, pinned?}
//   → create a user note (created_by='user'; agent briefs are written elsewhere).

import { NextResponse } from "next/server";
import { db, uuid } from "@/lib/db";
import { nowIso } from "@/lib/time";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NOTE_KINDS = ["note", "brief"] as const;

export function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const kind = sp.get("kind");
  const entityTable = sp.get("entityTable");
  const entityId = sp.get("entityId");
  const where = ["deleted_at IS NULL"];
  const args: unknown[] = [];
  if (kind && (NOTE_KINDS as readonly string[]).includes(kind)) {
    where.push("kind = ?");
    args.push(kind);
  }
  if (entityTable) {
    where.push("entity_table = ?");
    args.push(entityTable);
  }
  if (entityId) {
    where.push("entity_id = ?");
    args.push(entityId);
  }
  const rows = db
    .prepare(
      `SELECT * FROM notes WHERE ${where.join(" AND ")}
       ORDER BY pinned DESC, created_at DESC`
    )
    .all(...args);
  return NextResponse.json({ notes: rows });
}

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const bodyMd = typeof body.body_md === "string" ? body.body_md : "";
  if (!bodyMd.trim()) return NextResponse.json({ error: "body_md is required" }, { status: 400 });

  const str = (k: string) =>
    typeof body[k] === "string" && (body[k] as string).trim().length > 0
      ? (body[k] as string).trim()
      : null;

  let kind: "note" | "brief" = "note";
  if ("kind" in body) {
    if (!(NOTE_KINDS as readonly string[]).includes(body.kind as string)) {
      return NextResponse.json({ error: "invalid kind" }, { status: 400 });
    }
    kind = body.kind as "note" | "brief";
  }

  const pinned = body.pinned === true || body.pinned === 1 || body.pinned === "1" ? 1 : 0;

  const id = uuid();
  const now = nowIso();
  db.prepare(
    `INSERT INTO notes (id, kind, title, body_md, entity_table, entity_id, pinned, created_by,
                        deleted_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'user', NULL, ?, ?)`
  ).run(id, kind, str("title"), bodyMd, str("entity_table"), str("entity_id"), pinned, now, now);

  const row = db.prepare("SELECT * FROM notes WHERE id = ?").get(id);
  return NextResponse.json({ note: row }, { status: 201 });
}
