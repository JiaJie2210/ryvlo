// GET  /api/projects?clientId=...&status=...  → non-deleted projects
// POST /api/projects {name, client_id?, deal_id?, type?, status?, due_date?,
//                     budget_cents?, repo_path?, notes?, vercel_project_id?,
//                     sentry_project_slug?, make_scenario_ids?}

import { NextResponse } from "next/server";
import { db, uuid } from "@/lib/db";
import { nowIso } from "@/lib/time";
import type { ProjectStatus, ProjectType } from "@/lib/db/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PROJECT_TYPES: ProjectType[] = ["crm_setup", "website", "automation", "other"];
const PROJECT_STATUSES: ProjectStatus[] = [
  "planned",
  "active",
  "review",
  "delivered",
  "archived",
];

export function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const clientId = sp.get("clientId");
  const status = sp.get("status");
  const where = ["deleted_at IS NULL"];
  const args: unknown[] = [];
  if (clientId) {
    where.push("client_id = ?");
    args.push(clientId);
  }
  if (status && PROJECT_STATUSES.includes(status as ProjectStatus)) {
    where.push("status = ?");
    args.push(status);
  }
  const rows = db
    .prepare(`SELECT * FROM projects WHERE ${where.join(" AND ")} ORDER BY created_at DESC`)
    .all(...args);
  return NextResponse.json({ projects: rows });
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

  let type: ProjectType | null = null;
  if ("type" in body && body.type !== null && body.type !== "") {
    if (!PROJECT_TYPES.includes(body.type as ProjectType)) {
      return NextResponse.json({ error: "invalid type" }, { status: 400 });
    }
    type = body.type as ProjectType;
  }

  let status: ProjectStatus = "planned";
  if ("status" in body) {
    if (!PROJECT_STATUSES.includes(body.status as ProjectStatus)) {
      return NextResponse.json({ error: "invalid status" }, { status: 400 });
    }
    status = body.status as ProjectStatus;
  }

  let budgetCents: number | null = null;
  if (body.budget_cents !== undefined && body.budget_cents !== null) {
    const n = Number(body.budget_cents);
    if (!Number.isFinite(n) || !Number.isInteger(n)) {
      return NextResponse.json({ error: "budget_cents must be an integer" }, { status: 400 });
    }
    budgetCents = n;
  }

  // make_scenario_ids → stored as JSON array string
  let makeJson: string | null = null;
  if (Array.isArray(body.make_scenario_ids)) {
    makeJson = JSON.stringify(body.make_scenario_ids.map((x) => String(x)));
  }

  const id = uuid();
  const now = nowIso();
  db.prepare(
    `INSERT INTO projects (id, client_id, deal_id, name, type, status, due_date, delivered_at,
                           budget_cents, vercel_project_id, sentry_project_slug,
                           make_scenario_ids_json, repo_path, notes, deleted_at,
                           created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
  ).run(
    id,
    str("client_id"),
    str("deal_id"),
    name,
    type,
    status,
    str("due_date"),
    budgetCents,
    str("vercel_project_id"),
    str("sentry_project_slug"),
    makeJson,
    str("repo_path"),
    str("notes"),
    now,
    now
  );

  const row = db.prepare("SELECT * FROM projects WHERE id = ?").get(id);
  return NextResponse.json({ project: row }, { status: 201 });
}
