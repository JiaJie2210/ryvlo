// Login rate-limiting / lockout, backed by the `auth_attempts` table (migration
// v2). NODE-RUNTIME ONLY (imports the DB) — called from the login route, never
// from middleware/proxy. lib/auth.ts stays edge-safe and DB-free; this file is
// the Node-side companion that decides whether a login attempt may proceed.
//
// Policy: after MAX_FAILS failed attempts inside WINDOW_MS, further attempts are
// locked for LOCK_MS (measured from the most recent failure). A successful login
// clears the slate. Old rows are pruned opportunistically on every call so the
// table never grows unbounded.

import { db, uuid } from "@/lib/db";
import { nowIso } from "@/lib/time";

export const MAX_FAILS = 5;
export const WINDOW_MS = 15 * 60 * 1000; // 15 min lookback for counting failures
export const LOCK_MS = 15 * 60 * 1000; // 15 min lockout once tripped
const PRUNE_MS = 24 * 60 * 60 * 1000; // keep one day of attempts for the UI

interface AttemptRow {
  at: string;
  ok: 0 | 1;
}

/** Drop attempts older than PRUNE_MS. Cheap; safe to call on every request. */
function prune(): void {
  const cutoff = new Date(Date.now() - PRUNE_MS).toISOString();
  db.prepare("DELETE FROM auth_attempts WHERE at < ?").run(cutoff);
}

/** Record one login attempt. Call AFTER deciding success/failure. */
export function recordAttempt(ok: boolean): void {
  db.prepare("INSERT INTO auth_attempts (id, at, ok) VALUES (?, ?, ?)").run(
    uuid(),
    nowIso(),
    ok ? 1 : 0,
  );
  prune();
}

/** Recent failed attempts since the last success (capped to the window). */
function recentFailures(): AttemptRow[] {
  const since = new Date(Date.now() - WINDOW_MS).toISOString();
  // last success inside the window resets the failure streak
  const lastOk = db
    .prepare("SELECT at FROM auth_attempts WHERE ok = 1 AND at >= ? ORDER BY at DESC LIMIT 1")
    .get(since) as { at: string } | undefined;
  const floor = lastOk?.at && lastOk.at > since ? lastOk.at : since;
  return db
    .prepare("SELECT at, ok FROM auth_attempts WHERE ok = 0 AND at > ? ORDER BY at ASC")
    .all(floor) as AttemptRow[];
}

export interface LockState {
  locked: boolean;
  /** Seconds until the lock lifts (for Retry-After), when locked. */
  retryAfterSeconds: number;
  /** Failed attempts counting toward the lock. */
  failures: number;
  /** Attempts remaining before lockout (0 when locked). */
  remaining: number;
}

/**
 * Current lock state. Locked when ≥ MAX_FAILS failures occurred in the window;
 * the lock lifts LOCK_MS after the most recent of those failures.
 */
export function getLockState(): LockState {
  prune();
  const fails = recentFailures();
  const failures = fails.length;
  if (failures < MAX_FAILS) {
    return { locked: false, retryAfterSeconds: 0, failures, remaining: MAX_FAILS - failures };
  }
  const lastFailMs = Date.parse(fails[fails.length - 1].at);
  const unlockAtMs = lastFailMs + LOCK_MS;
  const remainingMs = unlockAtMs - Date.now();
  if (remainingMs <= 0) {
    // Window has passed the lock; treat as unlocked (failures will age out).
    return { locked: false, retryAfterSeconds: 0, failures, remaining: 0 };
  }
  return {
    locked: true,
    retryAfterSeconds: Math.ceil(remainingMs / 1000),
    failures,
    remaining: 0,
  };
}

export interface AuthAttemptStats {
  lastSuccessAt: string | null;
  recentFailures: number;
  locked: boolean;
  retryAfterSeconds: number;
}

/** Read-only summary for the Security UI (no tokens, no passcode). */
export function authAttemptStats(): AuthAttemptStats {
  const lastOk = db
    .prepare("SELECT at FROM auth_attempts WHERE ok = 1 ORDER BY at DESC LIMIT 1")
    .get() as { at: string } | undefined;
  const state = getLockState();
  return {
    lastSuccessAt: lastOk?.at ?? null,
    recentFailures: state.failures,
    locked: state.locked,
    retryAfterSeconds: state.retryAfterSeconds,
  };
}
