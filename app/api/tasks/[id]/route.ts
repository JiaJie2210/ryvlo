// PATCH  /api/tasks/[id]  → update fields. Moving to status='done' stamps
//   completed_at; moving away from 'done' clears it.
// DELETE /api/tasks/[id]  → soft delete.

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { nowIso } from "@/lib/time";
import type { TaskStatus } from "@/lib/db/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TASK_STATUSES: TaskStatus[] = ["todo", "doing", "done", "blocked"];

function getLive(id: string) {
  return db.prepare("SELECT * FROM tasks WHERE id = ? AND deleted_at IS NULL").get(id) as
    | { status: TaskStatus }
    | undefined;
}

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const row = db.prepare("SELECT * FROM tasks WHERE id = ? AND deleted_at IS NULL").get(id);
  if (!row) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ task: row });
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

  if ("title" in body) {
    const t = typeof body.title === "string" ? body.title.trim() : "";
    if (!t) return NextResponse.json({ error: "title cannot be empty" }, { status: 400 });
    sets.push("title = ?");
    vals.push(t);
  }

  if ("status" in body) {
    if (!TASK_STATUSES.includes(body.status as TaskStatus)) {
      return NextResponse.json({ error: "invalid status" }, { status: 400 });
    }
    sets.push("status = ?");
    vals.push(body.status);
    sets.push("completed_at = ?");
    vals.push(body.status === "done" ? nowIso() : null);
  }

  if ("priority" in body) {
    const n = Number(body.priority);
    if (!Number.isFinite(n) || !Number.isInteger(n)) {
      return NextResponse.json({ error: "priority must be an integer" }, { status: 400 });
    }
    sets.push("priority = ?");
    vals.push(n);
  }

  pushStr("project_id");
  pushStr("client_id");
  pushStr("details");
  pushStr("due_at");

  if (sets.length === 0) return NextResponse.json({ error: "no updatable fields" }, { status: 400 });

  sets.push("updated_at = ?");
  vals.push(nowIso());
  vals.push(id);
  db.prepare(`UPDATE tasks SET ${sets.join(", ")} WHERE id = ?`).run(...vals);

  const row = db.prepare("SELECT * FROM tasks WHERE id = ?").get(id);
  return NextResponse.json({ task: row });
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!getLive(id)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const now = nowIso();
  db.prepare("UPDATE tasks SET deleted_at = ?, updated_at = ? WHERE id = ?").run(now, now, id);
  return NextResponse.json({ ok: true, id, deleted_at: now });
}
