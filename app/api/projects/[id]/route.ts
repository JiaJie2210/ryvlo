// GET   /api/projects/[id]
// PATCH /api/projects/[id]  → update fields incl. ops linkage
//   (vercel_project_id / sentry_project_slug / make_scenario_ids).
//   Setting status='delivered' stamps delivered_at if not already set.
// (Per design 04 §4, projects have no DELETE endpoint.)

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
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

function getLive(id: string) {
  return db.prepare("SELECT * FROM projects WHERE id = ? AND deleted_at IS NULL").get(id) as
    | { status: ProjectStatus; delivered_at: string | null }
    | undefined;
}

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const row = db.prepare("SELECT * FROM projects WHERE id = ? AND deleted_at IS NULL").get(id);
  if (!row) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ project: row });
}

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const current = getLive(id);
  if (!current) return NextResponse.json({ error: "not found" }, { status: 404 });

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
    const n = typeof body.name === "string" ? body.name.trim() : "";
    if (!n) return NextResponse.json({ error: "name cannot be empty" }, { status: 400 });
    sets.push("name = ?");
    vals.push(n);
  }

  if ("type" in body) {
    if (body.type === null || body.type === "") {
      sets.push("type = ?");
      vals.push(null);
    } else if (PROJECT_TYPES.includes(body.type as ProjectType)) {
      sets.push("type = ?");
      vals.push(body.type);
    } else {
      return NextResponse.json({ error: "invalid type" }, { status: 400 });
    }
  }

  if ("status" in body) {
    if (!PROJECT_STATUSES.includes(body.status as ProjectStatus)) {
      return NextResponse.json({ error: "invalid status" }, { status: 400 });
    }
    sets.push("status = ?");
    vals.push(body.status);
    if (body.status === "delivered" && !current.delivered_at) {
      sets.push("delivered_at = ?");
      vals.push(nowIso());
    }
  }

  if ("budget_cents" in body) {
    if (body.budget_cents === null) {
      sets.push("budget_cents = ?");
      vals.push(null);
    } else {
      const n = Number(body.budget_cents);
      if (!Number.isFinite(n) || !Number.isInteger(n)) {
        return NextResponse.json({ error: "budget_cents must be an integer" }, { status: 400 });
      }
      sets.push("budget_cents = ?");
      vals.push(n);
    }
  }

  if ("make_scenario_ids" in body) {
    if (body.make_scenario_ids === null) {
      sets.push("make_scenario_ids_json = ?");
      vals.push(null);
    } else if (Array.isArray(body.make_scenario_ids)) {
      sets.push("make_scenario_ids_json = ?");
      vals.push(JSON.stringify(body.make_scenario_ids.map((x) => String(x))));
    } else {
      return NextResponse.json({ error: "make_scenario_ids must be an array" }, { status: 400 });
    }
  }

  pushStr("client_id");
  pushStr("deal_id");
  pushStr("due_date");
  pushStr("vercel_project_id");
  pushStr("sentry_project_slug");
  pushStr("repo_path");
  pushStr("notes");

  if (sets.length === 0) return NextResponse.json({ error: "no updatable fields" }, { status: 400 });

  sets.push("updated_at = ?");
  vals.push(nowIso());
  vals.push(id);
  db.prepare(`UPDATE projects SET ${sets.join(", ")} WHERE id = ?`).run(...vals);

  const row = db.prepare("SELECT * FROM projects WHERE id = ?").get(id);
  return NextResponse.json({ project: row });
}
