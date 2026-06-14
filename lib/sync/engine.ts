// Lane A sync engine — the deterministic, no-LLM heartbeat.
//
// One 30s setInterval tick (started from instrumentation.ts when
// RYVLO_SCHEDULER==='1') walks sync_state rows that are due (next_due_at<=now,
// enabled, auth_status!='invalid') and runs each connector SEQUENTIALLY.
//
// Per the design (04 §3): each connector does ALL network I/O first with zero
// DB writes, then ONE short synchronous db.transaction() applies upserts + diff
// alerts + the advanced cursor atomically. That keeps better-sqlite3's
// synchronous work to milliseconds so the event loop never blocks on fetches.
//
// Errors never escape the loop:
//   AuthError  → auth_status='invalid', stop scheduling, token_invalid alert +
//                notify('critical') + markInvalid (no backoff retry).
//   other      → last_error=redact(msg), consecutive_failures++, exp backoff
//                (interval * min(2^f, 16)); sync_stale alert after 3.
//
// Also: boot sweep (interrupted runs/actions), nightly backup (_backup source),
// retention prune, and the agent scheduler hook (maybeRunScheduledAgents).

import { db, backupDb } from "@/lib/db";
import { nowIso } from "@/lib/time";
import { redact } from "@/lib/secrets";
import { notify } from "@/lib/notify";
import { raiseAlert, syncStates } from "@/lib/db/queries";
import { markInvalid } from "@/lib/secrets";
import { AuthError } from "@/lib/connectors/http";
import type { SyncState } from "@/lib/db/types";

import { syncStripe } from "@/lib/sync/sources/stripe";
import { syncCalendly } from "@/lib/sync/sources/calendly";
import { syncVercel } from "@/lib/sync/sources/vercel";
import { syncSentry } from "@/lib/sync/sources/sentry";
import { syncMake } from "@/lib/sync/sources/make";

const TICK_MS = 30_000;
const MAX_BACKOFF = 16;
const STALE_FAILURES = 3;

declare global {
  // eslint-disable-next-line no-var
  var __ryvloScheduler: { interval: ReturnType<typeof setInterval> | null } | undefined;
}

/** Result of a single source sync: how many rows changed, and the new cursor. */
export interface SyncResult {
  cursor: string | null;
  changed: number;
}

/** A source runner: pure network-then-one-transaction. Throws on failure. */
type SourceRunner = (state: SyncState) => Promise<SyncResult>;

const RUNNERS: Record<string, SourceRunner> = {
  stripe: syncStripe,
  calendly: syncCalendly,
  vercel: syncVercel,
  sentry: syncSentry,
  make: syncMake,
};

// ===== tick =====

let isTicking = false;

/** Run all currently-due sources once. Safe to call inline (Sync now) or on tick. */
export async function tickOnce(): Promise<void> {
  if (isTicking) return; // in-memory overlap guard
  isTicking = true;
  try {
    writeHeartbeat();
    const now = nowIso();
    const due = (
      db
        .prepare(
          `SELECT * FROM sync_state
           WHERE enabled = 1 AND auth_status != 'invalid' AND next_due_at <= ?
           ORDER BY next_due_at`
        )
        .all(now) as SyncState[]
    );
    for (const state of due) {
      await runSource(state);
    }
  } finally {
    isTicking = false;
  }
  // Agent scheduler hook — fire-and-forget, never let a missing module kill sync.
  // Gated on RYVLO_SCHEDULER so a manual "Sync now" (runNow → tickOnce) in dev,
  // where the interval never starts, can't spawn a subscription-billed scheduled
  // agent run. Production scheduler ticks (interval) run with RYVLO_SCHEDULER==='1'.
  if (process.env.RYVLO_SCHEDULER === "1") {
    await maybeRunScheduledAgentsSafe();
  }
}

async function runSource(state: SyncState): Promise<void> {
  const startedAt = nowIso();
  // _backup and prune are engine-internal, not REST connectors.
  if (state.source === "_backup") {
    await runBackup(state, startedAt);
    return;
  }
  const runner = RUNNERS[state.source];
  if (!runner) {
    // Unknown source (e.g. a future connector seeded but not yet implemented):
    // mark run, push next_due_at forward so it doesn't spin.
    markRan(state.source, startedAt);
    scheduleNext(state.source, state.interval_seconds);
    return;
  }
  try {
    const { cursor, changed } = await runner(state);
    onSuccess(state, startedAt, cursor, changed);
  } catch (err) {
    onError(state, startedAt, err);
  }
}

// ===== success / error bookkeeping =====

function onSuccess(state: SyncState, startedAt: string, cursor: string | null, changed: number): void {
  const now = nowIso();
  const next = new Date(Date.now() + state.interval_seconds * 1000).toISOString();
  db.prepare(
    `UPDATE sync_state
       SET cursor = ?, last_run_at = ?, last_success_at = ?, next_due_at = ?,
           last_error = NULL, consecutive_failures = 0, auth_status = 'ok'
     WHERE source = ?`
  ).run(cursor, startedAt, now, next, state.source);
  void changed;
}

function onError(state: SyncState, startedAt: string, err: unknown): void {
  if (err instanceof AuthError) {
    // Auth failure: stop scheduling this source, alert hard, mark token invalid.
    db.prepare(
      `UPDATE sync_state
         SET last_run_at = ?, auth_status = 'invalid',
             last_error = ?, consecutive_failures = consecutive_failures + 1
       WHERE source = ?`
    ).run(startedAt, redact(err.message), state.source);
    try {
      markInvalid(state.source as never);
    } catch {
      /* provider may not map 1:1 to a secret row */
    }
    raiseAlert(
      "token_invalid",
      "critical",
      `${state.source} token invalid`,
      `Sync stopped. Reconnect ${state.source} in Settings.`,
      "sync_state",
      state.source
    );
    notify("critical", `${state.source} token invalid`, "Reconnect it in Settings to resume sync.");
    return;
  }
  const failures = state.consecutive_failures + 1;
  const backoff = Math.min(2 ** failures, MAX_BACKOFF);
  const next = new Date(Date.now() + state.interval_seconds * backoff * 1000).toISOString();
  const msg = redact(err instanceof Error ? err.message : String(err));
  db.prepare(
    `UPDATE sync_state
       SET last_run_at = ?, last_error = ?, consecutive_failures = ?, next_due_at = ?
     WHERE source = ?`
  ).run(startedAt, msg, failures, next, state.source);
  if (failures >= STALE_FAILURES) {
    raiseAlert(
      "sync_stale",
      "warn",
      `${state.source} sync failing`,
      `${failures} consecutive failures. Last error: ${msg}`,
      "sync_state",
      state.source
    );
  }
}

function markRan(source: string, startedAt: string): void {
  db.prepare("UPDATE sync_state SET last_run_at = ? WHERE source = ?").run(startedAt, source);
}

function scheduleNext(source: string, intervalSeconds: number): void {
  const next = new Date(Date.now() + intervalSeconds * 1000).toISOString();
  db.prepare("UPDATE sync_state SET next_due_at = ? WHERE source = ?").run(next, source);
}

// ===== backup + retention =====

async function runBackup(state: SyncState, startedAt: string): Promise<void> {
  try {
    await backupDb();
    pruneRetention();
    onSuccess(state, startedAt, state.cursor, 0);
  } catch (err) {
    const msg = redact(err instanceof Error ? err.message : String(err));
    raiseAlert("backup_failed", "critical", "Backup failed", msg, "sync_state", "_backup");
    notify("critical", "Ryvlo backup failed", msg.slice(0, 120));
    // still advance so it retries tomorrow, not in a backoff storm
    const next = new Date(Date.now() + state.interval_seconds * 1000).toISOString();
    db.prepare(
      "UPDATE sync_state SET last_run_at = ?, last_error = ?, next_due_at = ? WHERE source = ?"
    ).run(startedAt, msg, next, "_backup");
  }
}

/** Prune unbounded mirror/event tables (completeness critique #11). Audit log is never pruned. */
function pruneRetention(): void {
  const cutoff90 = new Date(Date.now() - 90 * 24 * 3600 * 1000).toISOString();
  const tx = db.transaction(() => {
    db.prepare("DELETE FROM agent_events WHERE created_at < ?").run(cutoff90);
    db.prepare("DELETE FROM automation_runs WHERE synced_at < ?").run(cutoff90);
  });
  tx();
}

// ===== boot sweep + heartbeat =====

/** Interrupted-by-restart sweep (design 07 finding 9): stale running→interrupted, pending→error. */
export function bootSweep(): void {
  const cutoff = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const tx = db.transaction(() => {
    db.prepare(
      `UPDATE agent_runs SET status = 'interrupted', finished_at = ?, error = 'interrupted by restart'
       WHERE status = 'running' AND started_at < ?`
    ).run(nowIso(), cutoff);
    db.prepare(
      `UPDATE agent_actions SET status = 'error', finished_at = ?, error = 'interrupted by restart'
       WHERE status = 'pending' AND created_at < ?`
    ).run(nowIso(), cutoff);
  });
  tx();
}

/** Scheduler ownership heartbeat (completeness critique #6 singleton story). */
function writeHeartbeat(): void {
  db.prepare(
    "INSERT INTO settings (key, value) VALUES ('scheduler_owner', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  ).run(JSON.stringify({ pid: process.pid, heartbeat: nowIso() }));
}

// ===== agent scheduler hook =====

async function maybeRunScheduledAgentsSafe(): Promise<void> {
  try {
    // Lane B owns "@/lib/agent/scheduled" and may not exist yet. The literal
    // specifier lets Next bundle it when it does; the ambient declaration below
    // keeps THIS file typechecking before then; the try/catch guarantees a
    // missing/throwing module never kills the sync loop (cross-agent contract).
    const mod = await import("@/lib/agent/scheduled");
    if (typeof mod.maybeRunScheduledAgents === "function") {
      await mod.maybeRunScheduledAgents();
    }
  } catch {
    // Module not present / threw — swallow; sync must never depend on Lane B.
  }
}

// ===== lifecycle =====

/**
 * Start the 30s tick. Guarded by globalThis.__ryvloScheduler so dev HMR
 * double-imports don't double-start. Only runs the interval when
 * RYVLO_SCHEDULER==='1'; otherwise just does the boot sweep (dev uses the
 * "tick now" button + POST /api/sync/run for inline runs).
 */
export function startScheduler(): void {
  if (globalThis.__ryvloScheduler) return;
  globalThis.__ryvloScheduler = { interval: null };
  bootSweep();
  if (process.env.RYVLO_SCHEDULER !== "1") return;
  const interval = setInterval(() => {
    void tickOnce().catch(() => {
      /* tickOnce already swallows per-source errors; guard the outer promise too */
    });
  }, TICK_MS);
  // Don't keep the event loop alive purely for the tick.
  if (typeof interval.unref === "function") interval.unref();
  globalThis.__ryvloScheduler.interval = interval;
}

/** Force the given source(s) due now, then run a tick inline (POST /api/sync/run). */
export async function runNow(source?: string): Promise<SyncState[]> {
  const now = nowIso();
  if (source) {
    db.prepare("UPDATE sync_state SET next_due_at = ? WHERE source = ? AND enabled = 1").run(
      now,
      source
    );
  } else {
    db.prepare("UPDATE sync_state SET next_due_at = ? WHERE enabled = 1").run(now);
  }
  await tickOnce();
  return syncStates();
}
