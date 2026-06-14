// Core query helpers shared across modules. Server components call these
// directly (no HTTP hop). Module-specific one-offs may live next to their
// screens, but anything touching guardrails or linking lives HERE.

import { db, uuid } from "@/lib/db";
import { dayBoundsUtc, nowIso, ryvloTimezone } from "@/lib/time";
import type {
  ActionPolicy,
  ActionType,
  Alert,
  AlertKind,
  AlertSeverity,
  SyncState,
} from "@/lib/db/types";

// ===== settings =====

export function getSetting(key: string): string | undefined {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as
    | { value: string }
    | undefined;
  return row?.value;
}

export function setSetting(key: string, value: string): void {
  db.prepare(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  ).run(key, value);
}

export function killSwitchOn(): boolean {
  return getSetting("kill_switch") === "on";
}

export function dryRunOn(): boolean {
  return getSetting("dry_run") === "on";
}

// ===== alerts =====

/** Idempotent raise — one open alert per (kind, entity). Safe inside sync transactions. */
export function raiseAlert(
  kind: AlertKind,
  severity: AlertSeverity,
  title: string,
  body?: string,
  entityTable?: string,
  entityId?: string
): void {
  db.prepare(
    `INSERT OR IGNORE INTO alerts (id, kind, severity, title, body, entity_table, entity_id, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'new', ?)`
  ).run(uuid(), kind, severity, title, body ?? null, entityTable ?? null, entityId ?? null, nowIso());
}

export function openAlerts(limit = 50): Alert[] {
  return db
    .prepare("SELECT * FROM alerts WHERE status = 'new' ORDER BY created_at DESC LIMIT ?")
    .all(limit) as Alert[];
}

// ===== action policies & caps (gateway reads; UI writes) =====

export function getPolicy(actionType: ActionType): ActionPolicy | undefined {
  return db.prepare("SELECT * FROM action_policies WHERE action_type = ?").get(actionType) as
    | ActionPolicy
    | undefined;
}

export function listPolicies(): ActionPolicy[] {
  return db.prepare("SELECT * FROM action_policies ORDER BY action_type").all() as ActionPolicy[];
}

/** Count of counted actions today (local day) for a type, optionally scoped. */
export function actionsToday(actionType: ActionType, scopeKey?: string): number {
  const { startUtc, endUtc } = dayBoundsUtc();
  const base = `SELECT COUNT(*) AS n FROM agent_actions
     WHERE action_type = ? AND created_at >= ? AND created_at < ?
       AND status IN ('pending','success','dry_run')`;
  const row = (
    scopeKey
      ? db.prepare(`${base} AND scope_key = ?`).get(actionType, startUtc, endUtc, scopeKey)
      : db.prepare(base).get(actionType, startUtc, endUtc)
  ) as { n: number };
  return row.n;
}

/**
 * Money spent today across all money actions (local day), in cents.
 *
 * Counts the SAME status set as actionsToday() — including 'dry_run' — so the
 * daily money cap is faithfully rehearsed while dry_run (the shipped default) is
 * on, instead of being silently inert. Refund PREPS are excluded: a prepared
 * refund moves no money (prepare-only, CLAUDE.md #7), so it must not consume the
 * outbound-money budget (it otherwise would once dry_run is turned off, blocking
 * legitimate payment links / invoices).
 */
export function moneyTodayCents(): number {
  const { startUtc, endUtc } = dayBoundsUtc();
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(amount_cents), 0) AS total FROM agent_actions
       WHERE amount_cents IS NOT NULL AND created_at >= ? AND created_at < ?
         AND action_type != 'stripe_refund_prep'
         AND status IN ('pending','success','dry_run')`
    )
    .get(startUtc, endUtc) as { total: number };
  return row.total;
}

/**
 * Most recent counted action for an entity (cooldown checks). Includes 'dry_run'
 * to match actionsToday()/moneyTodayCents() so the per-entity cooldown (e.g. the
 * no-double-chase rule) is exercised during dry-run rehearsal, not bypassed.
 */
export function lastActionForEntity(
  actionType: ActionType,
  entityRef: string
): { created_at: string } | undefined {
  return db
    .prepare(
      `SELECT created_at FROM agent_actions
       WHERE action_type = ? AND entity_ref = ? AND status IN ('pending','success','dry_run')
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(actionType, entityRef) as { created_at: string } | undefined;
}

export function agentRunsInLastHour(): number {
  const cutoff = new Date(Date.now() - 3600_000).toISOString();
  const row = db
    .prepare("SELECT COUNT(*) AS n FROM agent_runs WHERE started_at >= ?")
    .get(cutoff) as { n: number };
  return row.n;
}

export function monthCostUsd(): number {
  // Local-calendar first-of-month as a UTC bound (mirrors monthStartUtc() in
  // app/api/money/summary/route.ts), so the monthly-cost window aligns with the
  // local calendar like the rest of the period math — not a UTC month edge.
  const tz = ryvloTimezone();
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const year = Number(parts.find((p) => p.type === "year")?.value);
  const month = Number(parts.find((p) => p.type === "month")?.value);
  // Noon UTC on the 1st avoids a TZ flip of the calendar day; take its local-day start.
  const firstNoon = new Date(Date.UTC(year, month - 1, 1, 12, 0, 0));
  const monthStart = dayBoundsUtc(firstNoon, tz).startUtc;
  const row = db
    .prepare(
      "SELECT COALESCE(SUM(cost_usd), 0) AS total FROM agent_runs WHERE started_at >= ?"
    )
    .get(monthStart) as { total: number };
  return row.total;
}

// ===== client/contact matching (linking policy — CLAUDE.md #4) =====

const FREE_MAIL = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com",
  "yahoo.com", "icloud.com", "me.com", "proton.me", "protonmail.com",
  "aol.com", "qq.com", "163.com", "126.com", "mail.com", "gmx.com", "zoho.com",
]);

export function isFreeMailDomain(domain: string): boolean {
  return FREE_MAIL.has(domain.toLowerCase());
}

/** Unambiguous client match for an email: exact contact email, else unique non-free-mail domain. */
export function matchClientIdByEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const lower = email.toLowerCase();
  const byContact = db
    .prepare(
      `SELECT DISTINCT client_id FROM contacts
       WHERE lower(email) = ? AND client_id IS NOT NULL AND deleted_at IS NULL`
    )
    .all(lower) as Array<{ client_id: string }>;
  if (byContact.length === 1) return byContact[0].client_id;
  if (byContact.length > 1) return null;
  const domain = lower.split("@")[1];
  if (!domain || isFreeMailDomain(domain)) return null;
  const byDomain = db
    .prepare(
      "SELECT id FROM clients WHERE lower(email_domain) = ? AND deleted_at IS NULL"
    )
    .all(domain) as Array<{ id: string }>;
  return byDomain.length === 1 ? byDomain[0].id : null;
}

// ===== sync state =====

export function syncStates(): SyncState[] {
  return db.prepare("SELECT * FROM sync_state ORDER BY source").all() as SyncState[];
}

// ===== Mission Control aggregates =====

export function todayOverview() {
  const { startUtc, endUtc } = dayBoundsUtc();
  const meetings = db
    .prepare(
      `SELECT * FROM meetings WHERE status = 'active' AND start_time >= ? AND start_time < ?
       ORDER BY start_time`
    )
    .all(startUtc, endUtc);
  const tasks = db
    .prepare(
      `SELECT * FROM tasks WHERE status IN ('todo','doing') AND deleted_at IS NULL
       ORDER BY CASE WHEN due_at IS NULL THEN 1 ELSE 0 END, due_at LIMIT 10`
    )
    .all();
  const overdueInvoices = db
    .prepare(
      `SELECT * FROM invoices WHERE status = 'open' AND due_date IS NOT NULL AND due_date < ?
       ORDER BY due_date LIMIT 10`
    )
    .all(nowIso());
  const outstanding = db
    .prepare(
      `SELECT COALESCE(SUM(amount_due_cents - COALESCE(amount_paid_cents, 0)), 0) AS total
       FROM invoices WHERE status = 'open'`
    )
    .get() as { total: number };
  const recentActions = db
    .prepare("SELECT * FROM agent_actions ORDER BY created_at DESC LIMIT 6")
    .all();
  const alerts = openAlerts(10);
  const unlinked = db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM invoices WHERE client_id IS NULL AND status IS NOT NULL) +
              (SELECT COUNT(*) FROM meetings WHERE client_id IS NULL AND status = 'active') AS n`
    )
    .get() as { n: number };
  return { meetings, tasks, overdueInvoices, outstandingCents: outstanding.total, recentActions, alerts, unlinkedCount: unlinked.n };
}
