// PATCH  /api/contacts/[id]  → update editable fields incl. auto_email_ok (the
//   UI-only send-wall flag — this is the ONLY place it may be set; CLAUDE.md #8).
// DELETE /api/contacts/[id]  → soft delete (sets deleted_at).

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { nowIso } from "@/lib/time";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getLive(id: string) {
  return db.prepare("SELECT * FROM contacts WHERE id = ? AND deleted_at IS NULL").get(id) as
    | Record<string, unknown>
    | undefined;
}

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const row = getLive(id);
  if (!row) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ contact: row });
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
  const pushStr = (col: string) => {
    if (col in body) {
      const v = body[col];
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
  if ("client_id" in body) {
    const cid =
      typeof body.client_id === "string" && body.client_id.trim().length > 0
        ? body.client_id.trim()
        : null;
    if (cid) {
      const exists = db
        .prepare("SELECT 1 FROM clients WHERE id = ? AND deleted_at IS NULL")
        .get(cid);
      if (!exists) return NextResponse.json({ error: "client_id not found" }, { status: 400 });
    }
    sets.push("client_id = ?");
    vals.push(cid);
  }
  pushStr("email");
  pushStr("phone");
  pushStr("role");

  // auto_email_ok — UI-only send-wall flag. Accept boolean or 0/1.
  if ("auto_email_ok" in body) {
    const v = body.auto_email_ok;
    const on = v === true || v === 1 || v === "1" || v === "true";
    sets.push("auto_email_ok = ?");
    vals.push(on ? 1 : 0);
  }

  if (sets.length === 0) return NextResponse.json({ error: "no updatable fields" }, { status: 400 });

  sets.push("updated_at = ?");
  vals.push(nowIso());
  vals.push(id);
  db.prepare(`UPDATE contacts SET ${sets.join(", ")} WHERE id = ?`).run(...vals);

  const row = db.prepare("SELECT * FROM contacts WHERE id = ?").get(id);
  return NextResponse.json({ contact: row });
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!getLive(id)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const now = nowIso();
  db.prepare("UPDATE contacts SET deleted_at = ?, updated_at = ? WHERE id = ?").run(now, now, id);
  return NextResponse.json({ ok: true, id, deleted_at: now });
}
