// Make.com source sync. One pass: list the org's scenarios → upsert
// automation_scenarios; for each scenario, pull recent execution logs → upsert
// automation_runs; raise a `scenario_failed` alert when a run newly lands in
// error/incomplete. Cursor = ISO floor of the newest run timestamp seen so we
// only re-classify runs newer than last time (defaulting to 24h back on first
// run). Network first, then ONE transaction (engine contract, design 04 §3).
//
// org id + zone base URL come from secrets meta (captured at verify). Both
// missing → AuthError (engine flips auth_status='invalid', stops scheduling).

import { db } from "@/lib/db";
import { nowIso } from "@/lib/time";
import { raiseAlert } from "@/lib/db/queries";
import { getMeta } from "@/lib/secrets";
import { AuthError } from "@/lib/connectors/http";
import type { SyncState } from "@/lib/db/types";
import type { SyncResult } from "@/lib/sync/engine";
import {
  makeListScenarios,
  makeListScenarioLogs,
  type MakeScenario,
  type MakeScenarioLog,
} from "@/lib/connectors/make";

interface MakeMeta {
  zone_base_url?: string | null;
  organization_id?: string | number | null;
}

/** Normalise Make's mixed numeric/string log status to our run vocabulary. */
function classifyStatus(s: MakeScenarioLog["status"]): string {
  if (s == null) return "unknown";
  if (typeof s === "number") {
    // /logs numeric severity: 1=success, 2=warning, 3=error.
    return s === 3 ? "error" : s === 2 ? "warning" : "success";
  }
  const v = s.toLowerCase();
  if (v.includes("error")) return "error";
  if (v.includes("warn")) return "warning";
  if (v.includes("incomplete")) return "incomplete";
  if (v.includes("success") || v === "ok") return "success";
  return v;
}

function isFailure(status: string): boolean {
  return status === "error" || status === "incomplete";
}

function logId(log: MakeScenarioLog): string | null {
  if (log.imtId) return String(log.imtId);
  if (log.id != null) return String(log.id);
  return null;
}

export async function syncMake(state: SyncState): Promise<SyncResult> {
  // ---- network only ----
  const meta = getMeta<MakeMeta>("make");
  if (!meta?.zone_base_url) {
    throw new AuthError("make", "make: zone base URL not configured (re-verify the token)");
  }
  const orgId = meta.organization_id == null ? null : String(meta.organization_id);
  if (!orgId) {
    throw new AuthError("make", "make: organization id not configured (re-verify the token)");
  }

  const scenarios = await makeListScenarios(orgId);

  // Recent logs per scenario. Bounded — a solo agency runs a handful of scenarios.
  const logsByScenario = new Map<string, MakeScenarioLog[]>();
  for (const sc of scenarios.slice(0, 50)) {
    const sid = String(sc.id);
    try {
      logsByScenario.set(sid, await makeListScenarioLogs(sid));
    } catch (err) {
      // A single scenario's logs failing must not abort the whole sync; a real
      // auth failure still propagates (the engine handles AuthError).
      if (err instanceof AuthError) throw err;
      logsByScenario.set(sid, []);
    }
  }

  // ---- one synchronous transaction ----
  const syncedAt = nowIso();
  const floor = state.cursor ?? new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  let changed = 0;
  let maxTs = floor;

  const tx = db.transaction(() => {
    for (const sc of scenarios) {
      changed += upsertScenario(sc, syncedAt);
    }
    for (const [sid, logs] of logsByScenario) {
      const name = scenarios.find((s) => String(s.id) === sid)?.name ?? null;
      for (const log of logs) {
        const ts = upsertRun(sid, name, log, floor, syncedAt);
        if (ts) {
          changed += 1;
          if (ts > maxTs) maxTs = ts;
        }
      }
    }
  });
  tx();

  return { cursor: maxTs, changed };
}

function upsertScenario(sc: MakeScenario, syncedAt: string): number {
  const makeId = String(sc.id);
  // Link to a Ryvlo project whose make_scenario_ids_json contains this id (only
  // when unambiguous — CLAUDE.md #4: link-only, never edit source-of-truth).
  const projectId = matchProjectByScenarioId(makeId);
  db.prepare(
    `INSERT INTO automation_scenarios (make_id, name, is_active, project_id, raw_json, synced_at)
     VALUES (@make_id, @name, @is_active, @project_id, @raw_json, @synced_at)
     ON CONFLICT(make_id) DO UPDATE SET
        name=excluded.name, is_active=excluded.is_active,
        project_id=COALESCE(excluded.project_id, automation_scenarios.project_id),
        raw_json=excluded.raw_json, synced_at=excluded.synced_at`
  ).run({
    make_id: makeId,
    name: sc.name ?? null,
    is_active: sc.isActive ? 1 : 0,
    project_id: projectId,
    raw_json: JSON.stringify(sc),
    synced_at: syncedAt,
  });
  return 1;
}

/**
 * Upsert one run. Returns the run's ISO timestamp when it is NEW (so the caller
 * counts it and advances the cursor); raises a scenario_failed alert only for a
 * newly-seen failing run past the cursor floor (no re-alert on every cycle).
 */
function upsertRun(
  scenarioId: string,
  scenarioName: string | null,
  log: MakeScenarioLog,
  floor: string,
  syncedAt: string
): string | null {
  const execId = logId(log);
  if (!execId) return null;

  const prev = db
    .prepare("SELECT status FROM automation_runs WHERE make_execution_id = ?")
    .get(execId) as { status: string | null } | undefined;

  const status = classifyStatus(log.status);
  const ts = log.timestamp ?? null;

  db.prepare(
    `INSERT INTO automation_runs
       (make_execution_id, scenario_id, status, started_at, finished_at, operations, dlq_id, raw_json, synced_at)
     VALUES (@id, @scenario_id, @status, @started_at, @finished_at, @operations, @dlq_id, @raw_json, @synced_at)
     ON CONFLICT(make_execution_id) DO UPDATE SET
        scenario_id=excluded.scenario_id, status=excluded.status,
        started_at=excluded.started_at, finished_at=excluded.finished_at,
        operations=excluded.operations, raw_json=excluded.raw_json, synced_at=excluded.synced_at`
  ).run({
    id: execId,
    scenario_id: scenarioId,
    status,
    started_at: ts,
    finished_at: ts,
    operations: typeof log.operations === "number" ? log.operations : null,
    dlq_id: null,
    raw_json: JSON.stringify(log),
    synced_at: syncedAt,
  });

  const isNew = !prev;
  // Alert only when this is a newly-mirrored failing run that is newer than the
  // cursor floor (so re-syncs of old history don't re-raise).
  if (isNew && isFailure(status) && (!ts || ts >= floor)) {
    raiseAlert(
      "scenario_failed",
      status === "error" ? "warn" : "info",
      `Automation failed: ${scenarioName ?? scenarioId}`,
      `A ${status} run on scenario ${scenarioId}.`,
      "automation_scenarios",
      scenarioId
    );
  }

  // Advance the cursor on any newly-seen run with a timestamp.
  return isNew && ts ? ts : null;
}

/** Link a scenario to a project only on an unambiguous JSON-array membership match. */
function matchProjectByScenarioId(makeId: string): string | null {
  const rows = db
    .prepare(
      `SELECT id, make_scenario_ids_json FROM projects
       WHERE make_scenario_ids_json IS NOT NULL AND deleted_at IS NULL`
    )
    .all() as Array<{ id: string; make_scenario_ids_json: string | null }>;
  const matches: string[] = [];
  for (const r of rows) {
    try {
      const ids = JSON.parse(r.make_scenario_ids_json ?? "[]") as unknown[];
      if (Array.isArray(ids) && ids.map(String).includes(makeId)) matches.push(r.id);
    } catch {
      /* malformed json on a row → skip it */
    }
  }
  return matches.length === 1 ? matches[0] : null;
}
