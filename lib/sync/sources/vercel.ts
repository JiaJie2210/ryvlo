// Vercel source sync. Cursor = ISO timestamp of the newest deployment seen; we
// fetch deployments created since that instant (defaulting to 7 days back on
// first run). One transaction: upserts + deploy_failed diff alert. project_id
// linkage maps a deployment's Vercel project id back to a Ryvlo project row.

import { db } from "@/lib/db";
import { nowIso } from "@/lib/time";
import { raiseAlert } from "@/lib/db/queries";
import { getMeta } from "@/lib/secrets";
import type { SyncState } from "@/lib/db/types";
import type { SyncResult } from "@/lib/sync/engine";
import {
  vercelListDeploymentsSince,
  type VercelDeployment,
} from "@/lib/connectors/vercel";

interface VercelMeta {
  team_id?: string | null;
}

function deployState(d: VercelDeployment): string | null {
  return d.state ?? d.readyState ?? null;
}

export async function syncVercel(state: SyncState): Promise<SyncResult> {
  // ---- network only ----
  const teamId = getMeta<VercelMeta>("vercel")?.team_id ?? undefined;
  const sinceMs = state.cursor
    ? Date.parse(state.cursor)
    : Date.now() - 7 * 24 * 3600 * 1000;
  const deployments = await vercelListDeploymentsSince(sinceMs, teamId);

  // ---- one synchronous transaction ----
  const syncedAt = nowIso();
  let changed = 0;
  let maxCreated = sinceMs;
  const tx = db.transaction(() => {
    for (const d of deployments) {
      changed += upsertDeployment(d, syncedAt);
      if (typeof d.created === "number" && d.created > maxCreated) maxCreated = d.created;
    }
  });
  tx();

  // cursor = newest deployment instant (+1ms so we don't re-fetch it forever)
  const newCursor = new Date(maxCreated + 1).toISOString();
  return { cursor: newCursor, changed };
}

function upsertDeployment(d: VercelDeployment, syncedAt: string): number {
  const prev = db
    .prepare("SELECT state FROM deployments WHERE vercel_id = ?")
    .get(d.uid) as { state: string | null } | undefined;

  const state = deployState(d);
  const projectId = matchProjectByVercelId(d.projectId ?? null);
  const commitMessage = d.meta?.githubCommitMessage ?? d.meta?.gitCommitMessage ?? null;
  const branch = d.meta?.githubCommitRef ?? d.meta?.gitCommitRef ?? null;

  db.prepare(
    `INSERT INTO deployments
       (vercel_id, project_id_vercel, project_name, state, url, branch, commit_message,
        created_at_vercel, ready_at, raw_json, synced_at)
     VALUES (@vercel_id, @project_id_vercel, @project_name, @state, @url, @branch, @commit_message,
        @created_at_vercel, @ready_at, @raw_json, @synced_at)
     ON CONFLICT(vercel_id) DO UPDATE SET
        project_id_vercel=excluded.project_id_vercel, project_name=excluded.project_name,
        state=excluded.state, url=excluded.url, branch=excluded.branch,
        commit_message=excluded.commit_message, created_at_vercel=excluded.created_at_vercel,
        ready_at=excluded.ready_at, raw_json=excluded.raw_json, synced_at=excluded.synced_at`
  ).run({
    vercel_id: d.uid,
    project_id_vercel: d.projectId ?? null,
    project_name: d.name ?? null,
    state,
    url: d.url ?? null,
    branch,
    commit_message: commitMessage,
    created_at_vercel: typeof d.created === "number" ? new Date(d.created).toISOString() : null,
    ready_at: typeof d.ready === "number" ? new Date(d.ready).toISOString() : null,
    raw_json: JSON.stringify(d),
    synced_at: syncedAt,
  });

  // diff alert: a deployment newly entered the ERROR state
  if (state === "ERROR" && prev?.state !== "ERROR") {
    raiseAlert(
      "deploy_failed",
      "warn",
      `Deploy failed: ${d.name ?? d.uid}`,
      branch ? `branch ${branch}` : undefined,
      "deployments",
      d.uid,
    );
  }
  void projectId; // linkage stored on projects, not deployments; reserved for UI joins
  return 1;
}

function matchProjectByVercelId(vercelProjectId: string | null): string | null {
  if (!vercelProjectId) return null;
  const rows = db
    .prepare("SELECT id FROM projects WHERE vercel_project_id = ? AND deleted_at IS NULL")
    .all(vercelProjectId) as Array<{ id: string }>;
  return rows.length === 1 ? rows[0].id : null;
}
