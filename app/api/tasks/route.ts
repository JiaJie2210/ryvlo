// GET  /api/tasks?status=...&projectId=...&clientId=...  → non-deleted tasks
// POST /api/tasks {title, project_id?, client_id?, details?, status?, priority?, due_at?}
//   → create a manual task (source='manual'; agent-created tasks go via the gateway).

import { NextResponse } from "next/server";
import { db, uuid } from "@/lib/db";
import { nowIso } from "@/lib/time";
import type { TaskStatus } from "@/lib/db/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TASK_STATUSES: TaskStatus[] = ["todo", "doing", "done", "blocked"];

export function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const status = sp.get("status");
  const projectId = sp.get("projectId");
  const clientId = sp.get("clientId");
  const where = ["deleted_at IS NULL"];
  const args: unknown[] = [];
  if (status && TASK_STATUSES.includes(status as TaskStatus)) {
    where.push("status = ?");
    args.push(status);
  }
  if (projectId) {
    where.push("project_id = ?");
    args.push(projectId);
  }
  if (clientId) {
    where.push("client_id = ?");
    args.push(clientId);
  }
  const rows = db
    .prepare(
      `SELECT * FROM tasks WHERE ${where.join(" AND ")}
       ORDER BY CASE WHEN due_at IS NULL THEN 1 ELSE 0 END, due_at, priority DESC, created_at DESC`
    )
    .all(...args);
  return NextResponse.json({ tasks: rows });
}

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!title) return NextResponse.json({ error: "title is required" }, { status: 400 });

  const str = (k: string) =>
    typeof body[k] === "string" && (body[k] as string).trim().length > 0
      ? (body[k] as string).trim()
      : null;

  let status: TaskStatus = "todo";
  if ("status" in body) {
    if (!TASK_STATUSES.includes(body.status as TaskStatus)) {
      return NextResponse.json({ error: "invalid status" }, { status: 400 });
    }
    status = body.status as TaskStatus;
  }

  let priority = 1;
  if (body.priority !== undefined && body.priority !== null) {
    const n = Number(body.priority);
    if (!Number.isFinite(n) || !Number.isInteger(n)) {
      return NextResponse.json({ error: "priority must be an integer" }, { status: 400 });
    }
    priority = n;
  }

  const completedAt = status === "done" ? nowIso() : null;
  const id = uuid();
  const now = nowIso();
  db.prepare(
    `INSERT INTO tasks (id, project_id, client_id, title, details, status, priority, due_at,
                        source, completed_at, deleted_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?, NULL, ?, ?)`
  ).run(
    id,
    str("project_id"),
    str("client_id"),
    title,
    str("details"),
    status,
    priority,
    str("due_at"),
    completedAt,
    now,
    now
  );

  const row = db.prepare("SELECT * FROM tasks WHERE id = ?").get(id);
  return NextResponse.json({ task: row }, { status: 201 });
}
