// GET    /api/clients/[id]  → single client (404 if missing/soft-deleted)
// PATCH  /api/clients/[id]  → update editable fields
// DELETE /api/clients/[id]  → soft delete (sets deleted_at)

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { nowIso } from "@/lib/time";
import type { ClientStatus } from "@/lib/db/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CLIENT_STATUSES: ClientStatus[] = ["prospect", "active", "past"];

function getLive(id: string) {
  return db.prepare("SELECT * FROM clients WHERE id = ? AND deleted_at IS NULL").get(id) as
    | Record<string, unknown>
    | undefined;
}

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const row = getLive(id);
  if (!row) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ client: row });
}

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!getLive(id)) return NextResponse.json({ error: "not found" }, { status: 404 });

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const sets: string[] = [];
  const vals: unknown[] = [];
  const pushStr = (col: string, key = col) => {
    if (key in body) {
      const v = body[key];
      sets.push(`${col} = ?`);
      vals.push(typeof v === "string" && v.trim().length > 0 ? v.trim() : null);
    }
  };

  if ("name" in body) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name) return NextResponse.json({ error: "name cannot be empty" }, { status: 400 });
    sets.push("name = ?");
    vals.push(name);
  }
  if ("status" in body) {
    if (!CLIENT_STATUSES.includes(body.status as ClientStatus)) {
      return NextResponse.json({ error: "invalid status" }, { status: 400 });
    }
    sets.push("status = ?");
    vals.push(body.status);
  }
  pushStr("company");
  pushStr("website");
  pushStr("email_domain");
  pushStr("billing_email");
  pushStr("notes");

  if (sets.length === 0) return NextResponse.json({ error: "no updatable fields" }, { status: 400 });

  sets.push("updated_at = ?");
  vals.push(nowIso());
  vals.push(id);
  db.prepare(`UPDATE clients SET ${sets.join(", ")} WHERE id = ?`).run(...vals);

  const row = db.prepare("SELECT * FROM clients WHERE id = ?").get(id);
  return NextResponse.json({ client: row });
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!getLive(id)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const now = nowIso();
  db.prepare("UPDATE clients SET deleted_at = ?, updated_at = ? WHERE id = ?").run(now, now, id);
  return NextResponse.json({ ok: true, id, deleted_at: now });
}
