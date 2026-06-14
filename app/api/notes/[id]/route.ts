// PATCH  /api/notes/[id]  → update title / body_md / pinned / entity attach.
// DELETE /api/notes/[id]  → soft delete.

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { nowIso } from "@/lib/time";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getLive(id: string) {
  return db.prepare("SELECT * FROM notes WHERE id = ? AND deleted_at IS NULL").get(id) as
    | Record<string, unknown>
    | undefined;
}

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const row = getLive(id);
  if (!row) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ note: row });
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

  if ("body_md" in body) {
    const b = typeof body.body_md === "string" ? body.body_md : "";
    if (!b.trim()) return NextResponse.json({ error: "body_md cannot be empty" }, { status: 400 });
    sets.push("body_md = ?");
    vals.push(b);
  }
  if ("pinned" in body) {
    const on = body.pinned === true || body.pinned === 1 || body.pinned === "1";
    sets.push("pinned = ?");
    vals.push(on ? 1 : 0);
  }
  pushStr("title");
  pushStr("entity_table");
  pushStr("entity_id");

  if (sets.length === 0) return NextResponse.json({ error: "no updatable fields" }, { status: 400 });

  sets.push("updated_at = ?");
  vals.push(nowIso());
  vals.push(id);
  db.prepare(`UPDATE notes SET ${sets.join(", ")} WHERE id = ?`).run(...vals);

  const row = db.prepare("SELECT * FROM notes WHERE id = ?").get(id);
  return NextResponse.json({ note: row });
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!getLive(id)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const now = nowIso();
  db.prepare("UPDATE notes SET deleted_at = ?, updated_at = ? WHERE id = ?").run(now, now, id);
  return NextResponse.json({ ok: true, id, deleted_at: now });
}
