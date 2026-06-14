// Ops "health wall" read layer — server-only. Pages call these directly
// (no HTTP hop, CLAUDE.md conventions). Joins each connector's sync_state row
// with a cheap mirror summary so a tile can show "2 failed runs" etc.

import { db } from "@/lib/db";
import type { SyncState, Deployment, ErrorIssue } from "@/lib/db/types";

export type OpsHealth = "good" | "warn" | "bad";

/** The four user-facing connectors shown as service tiles, in canonical order. */
export const OPS_SERVICES = ["stripe", "calendly", "vercel", "sentry"] as const;
export type OpsService = (typeof OPS_SERVICES)[number];

export const SERVICE_LABEL: Record<OpsService, string> = {
  stripe: "Stripe",
  calendly: "Calendly",
  vercel: "Vercel",
  sentry: "Sentry",
};

export interface ServiceTileData {
  source: OpsService;
  label: string;
  state: SyncState | null;
  /** Derived health: bad (auth invalid / failures≥3 / degraded mirror), warn (stale), good. */
  health: OpsHealth;
  /** One-line human status, e.g. "All deploys ready" / "2 errored runs". */
  statusLine: string;
  /** True when this connector hasn't been set up yet (auth unconfigured / disabled). */
  unconfigured: boolean;
}

function staleLevel(state: SyncState, now: number): "fresh" | "warn" | "bad" {
  if (state.auth_status === "invalid") return "bad";
  if (state.consecutive_failures >= 3) return "bad";
  if (!state.last_success_at) return "warn";
  const age = now - Date.parse(state.last_success_at);
  const interval = state.interval_seconds * 1000;
  if (age > 6 * interval) return "bad";
  if (age > 2 * interval) return "warn";
  return "fresh";
}

/** Mirror-derived status string + whether the mirror itself signals trouble. */
function mirrorSummary(source: OpsService): { line: string; degraded: boolean } {
  switch (source) {
    case "stripe": {
      const row = db
        .prepare(
          `SELECT
             COALESCE(SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END), 0) AS open,
             COALESCE(SUM(CASE WHEN status = 'open' AND due_date IS NOT NULL AND due_date < ? THEN 1 ELSE 0 END), 0) AS overdue
           FROM invoices`,
        )
        .get(new Date().toISOString()) as { open: number; overdue: number };
      if (row.overdue > 0)
        return { line: `${row.overdue} invoice${row.overdue === 1 ? "" : "s"} overdue`, degraded: false };
      if (row.open > 0)
        return { line: `${row.open} invoice${row.open === 1 ? "" : "s"} open`, degraded: false };
      return { line: "No open invoices", degraded: false };
    }
    case "calendly": {
      const row = db
        .prepare(
          `SELECT COUNT(*) AS upcoming FROM meetings
           WHERE status = 'active' AND start_time IS NOT NULL AND start_time >= ?`,
        )
        .get(new Date().toISOString()) as { upcoming: number };
      if (row.upcoming > 0)
        return { line: `${row.upcoming} meeting${row.upcoming === 1 ? "" : "s"} upcoming`, degraded: false };
      return { line: "No upcoming meetings", degraded: false };
    }
    case "vercel": {
      const row = db
        .prepare(
          `SELECT
             COUNT(*) AS total,
             COALESCE(SUM(CASE WHEN state = 'ERROR' THEN 1 ELSE 0 END), 0) AS failed,
             COALESCE(SUM(CASE WHEN state IN ('BUILDING','QUEUED') THEN 1 ELSE 0 END), 0) AS building
           FROM deployments`,
        )
        .get() as { total: number; failed: number; building: number };
      if (row.total === 0) return { line: "No deployments yet", degraded: false };
      if (row.failed > 0)
        return { line: `${row.failed} deploy${row.failed === 1 ? "" : "s"} failed`, degraded: true };
      if (row.building > 0)
        return { line: `${row.building} building`, degraded: false };
      return { line: "All deploys ready", degraded: false };
    }
    case "sentry": {
      const row = db
        .prepare(
          `SELECT
             COALESCE(SUM(CASE WHEN status = 'unresolved' THEN 1 ELSE 0 END), 0) AS unresolved,
             COALESCE(SUM(CASE WHEN status = 'unresolved' AND level = 'fatal' THEN 1 ELSE 0 END), 0) AS fatal
           FROM error_issues`,
        )
        .get() as { unresolved: number; fatal: number };
      if (row.fatal > 0)
        return { line: `${row.fatal} fatal issue${row.fatal === 1 ? "" : "s"}`, degraded: true };
      if (row.unresolved > 0)
        return { line: `${row.unresolved} unresolved issue${row.unresolved === 1 ? "" : "s"}`, degraded: row.unresolved >= 5 };
      return { line: "No unresolved issues", degraded: false };
    }
  }
}

/** Per-service tile data, already sorted failing-first. */
export function serviceTiles(): ServiceTileData[] {
  const states = db
    .prepare(
      `SELECT * FROM sync_state WHERE source IN ('stripe','calendly','vercel','sentry')`,
    )
    .all() as SyncState[];
  const bySource = new Map(states.map((s) => [s.source, s]));
  const now = Date.now();

  const tiles: ServiceTileData[] = OPS_SERVICES.map((source) => {
    const state = bySource.get(source) ?? null;
    const unconfigured =
      !state || state.auth_status === "unconfigured" || state.enabled === 0;

    if (!state || unconfigured) {
      return {
        source,
        label: SERVICE_LABEL[source],
        state,
        health: "warn" as OpsHealth,
        statusLine: "Not set up",
        unconfigured: true,
      };
    }

    const level = staleLevel(state, now);
    const mirror = mirrorSummary(source);

    let health: OpsHealth;
    let statusLine: string;
    if (level === "bad") {
      health = "bad";
      statusLine =
        state.auth_status === "invalid"
          ? "Auth error — token invalid"
          : state.consecutive_failures >= 3
            ? `${state.consecutive_failures} sync failures`
            : "Sync stale";
    } else if (mirror.degraded) {
      health = "bad";
      statusLine = mirror.line;
    } else if (level === "warn") {
      health = "warn";
      statusLine = mirror.line;
    } else {
      health = "good";
      statusLine = mirror.line;
    }

    return { source, label: SERVICE_LABEL[source], state, health, statusLine, unconfigured: false };
  });

  // Failing-first: bad → warn → good; unconfigured sinks to the bottom.
  const rank: Record<OpsHealth, number> = { bad: 0, warn: 1, good: 2 };
  return tiles.sort((a, b) => {
    if (a.unconfigured !== b.unconfigured) return a.unconfigured ? 1 : -1;
    return rank[a.health] - rank[b.health];
  });
}

/** Header aggregate: healthy / total over ENABLED sources only. */
export function opsAggregate(tiles: ServiceTileData[]): { healthy: number; total: number } {
  const enabled = tiles.filter((t) => !t.unconfigured);
  const healthy = enabled.filter((t) => t.health === "good").length;
  return { healthy, total: enabled.length };
}

/** Last 5 deployments (newest first) for the deployments tile. */
export function recentDeployments(limit = 5): Deployment[] {
  return db
    .prepare(
      `SELECT * FROM deployments
       ORDER BY COALESCE(created_at_vercel, synced_at) DESC
       LIMIT ?`,
    )
    .all(limit) as Deployment[];
}

/** Top unresolved Sentry issues by event volume, for the sentry tile. */
export function topUnresolvedIssues(limit = 5): ErrorIssue[] {
  return db
    .prepare(
      `SELECT * FROM error_issues
       WHERE status = 'unresolved'
       ORDER BY COALESCE(event_count, 0) DESC, COALESCE(last_seen, synced_at) DESC
       LIMIT ?`,
    )
    .all(limit) as ErrorIssue[];
}
