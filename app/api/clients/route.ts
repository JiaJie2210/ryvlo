// GET  /api/clients        → non-deleted clients (newest first)
// POST /api/clients {name, company?, status?, website?, email_domain?, billing_email?, notes?}
//   → create a client (source-of-truth row). User-actor; not gateway-routed (CRUD UI, not agent).
// Soft-delete model: list filters deleted_at IS NULL (completeness critique #9).

import { NextResponse } from "next/server";
import { db, uuid } from "@/lib/db";
import { nowIso } from "@/lib/time";
import type { ClientStatus } from "@/lib/db/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CLIENT_STATUSES: ClientStatus[] = ["prospect", "active", "past"];

export function GET() {
  const rows = db
    .prepare("SELECT * FROM clients WHERE deleted_at IS NULL ORDER BY created_at DESC")
    .all();
  return NextResponse.json({ clients: rows });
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

  const status =
    typeof body.status === "string" && CLIENT_STATUSES.includes(body.status as ClientStatus)
      ? (body.status as ClientStatus)
      : "active";

  const str = (k: string) =>
    typeof body[k] === "string" && (body[k] as string).trim().length > 0
      ? (body[k] as string).trim()
      : null;

  const id = uuid();
  const now = nowIso();
  db.prepare(
    `INSERT INTO clients (id, name, company, status, website, email_domain, billing_email, notes,
                          deleted_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
  ).run(
    id,
    name,
    str("company"),
    status,
    str("website"),
    str("email_domain"),
    str("billing_email"),
    str("notes"),
    now,
    now
  );

  const row = db.prepare("SELECT * FROM clients WHERE id = ?").get(id);
  return NextResponse.json({ client: row }, { status: 201 });
}
