// Per-turn state snapshot (~400-700 tokens) prepended to the USER prompt — never
// the system prompt, so the system prompt stays byte-stable for prompt caching.
// Pure SQLite reads via the shared query helpers; no untrusted free-text bodies
// (counts + a few safe names only). The model uses ryvlo-data tools to drill in.

import { db } from "@/lib/db";
import {
  actionsToday,
  dryRunOn,
  getSetting,
  killSwitchOn,
  listPolicies,
  moneyTodayCents,
  monthCostUsd,
  openAlerts,
  syncStates,
  todayOverview,
} from "@/lib/db/queries";
import { localNow, nowIso } from "@/lib/time";

function fmtMoney(cents: number, currency = "USD"): string {
  return `${(cents / 100).toLocaleString("en-US", { style: "currency", currency })}`;
}

/**
 * Build the snapshot block. Cheap enough to call on every turn.
 * Reads fresh from SQLite — no caching — so kill/dry/cap state is always current.
 */
export function buildSnapshot(): string {
  const ln = localNow();
  const lines: string[] = [];

  lines.push("=== RYVLO STATE SNAPSHOT ===");
  lines.push(
    `Now: ${nowIso()} (local ${String(ln.hour).padStart(2, "0")}:${String(ln.minute).padStart(2, "0")}, ISO weekday ${ln.isoWeekday})`
  );

  // Guardrail posture — the model must know it before acting.
  const kill = killSwitchOn();
  const dry = dryRunOn();
  lines.push(`Kill switch: ${kill ? "ENGAGED — all actions denied" : "released"}`);
  lines.push(`Dry run: ${dry ? "ON — actions log as 'dry_run', nothing executes" : "OFF — actions execute"}`);

  const defaultCurrency = getSetting("default_currency") ?? "USD";
  lines.push(`Default currency: ${defaultCurrency} (money actions in other currencies are denied)`);

  // Today's operational counts (no untrusted text — counts and totals only).
  let ov: ReturnType<typeof todayOverview> | null = null;
  try {
    ov = todayOverview();
  } catch {
    ov = null;
  }
  if (ov) {
    const overdueCount = (ov.overdueInvoices as unknown[]).length;
    lines.push(
      `Money: ${fmtMoney(ov.outstandingCents, defaultCurrency)} outstanding across open invoices; ${overdueCount} overdue.`
    );
    lines.push(
      `Today: ${(ov.meetings as unknown[]).length} meeting(s), ${(ov.tasks as unknown[]).length} open task(s), ${ov.unlinkedCount} unlinked mirror item(s).`
    );
  }

  // Unresolved Sentry issues (count only).
  try {
    const sentry = db
      .prepare("SELECT COUNT(*) AS n FROM error_issues WHERE status = 'unresolved'")
      .get() as { n: number };
    lines.push(`Unresolved Sentry issues: ${sentry.n}.`);
  } catch {
    /* table may be empty/missing in early dev */
  }

  // Open alerts (count + kinds, no bodies).
  const alerts = openAlerts(20);
  if (alerts.length) {
    const byKind = new Map<string, number>();
    for (const a of alerts) byKind.set(a.kind, (byKind.get(a.kind) ?? 0) + 1);
    const kinds = [...byKind.entries()].map(([k, n]) => `${k}×${n}`).join(", ");
    lines.push(`Open alerts: ${alerts.length} (${kinds}).`);
  } else {
    lines.push("Open alerts: none.");
  }

  // Caps used today, per enabled action type — so the model never wastes a turn
  // attempting something already at its limit.
  const capLines: string[] = [];
  for (const p of listPolicies()) {
    if (!p.enabled) continue;
    const used = actionsToday(p.action_type);
    const amt = p.max_amount_cents != null ? `, ≤${fmtMoney(p.max_amount_cents, defaultCurrency)}/action` : "";
    capLines.push(`${p.action_type}: ${used}/${p.max_per_day}${amt}`);
  }
  if (capLines.length) lines.push(`Caps used today — ${capLines.join("; ")}.`);
  const moneySpent = moneyTodayCents();
  const moneyDayCap = Number(getSetting("money_max_per_day_cents") ?? "0");
  lines.push(
    `Money moved today: ${fmtMoney(moneySpent, defaultCurrency)} of ${fmtMoney(moneyDayCap, defaultCurrency)} daily cap.`
  );

  // Degraded providers (auth_status from sync_state) — so the model knows which
  // data may be stale and which actions will fail.
  try {
    const degraded = syncStates().filter(
      (s) => s.enabled && (s.auth_status === "invalid" || s.consecutive_failures >= 3)
    );
    if (degraded.length) {
      lines.push(
        `Degraded providers: ${degraded
          .map((s) => `${s.source} (${s.auth_status === "invalid" ? "auth invalid" : "failing"})`)
          .join(", ")} — treat their data as stale.`
      );
    }
  } catch {
    /* sync_state may be empty */
  }

  // Monthly budget posture.
  const month = monthCostUsd();
  const budget = Number(getSetting("monthly_budget_usd") ?? "0");
  if (budget > 0) {
    lines.push(`Agent spend this month: $${month.toFixed(2)} of $${budget.toFixed(2)} budget.`);
  }

  lines.push("=== END SNAPSHOT ===");
  return lines.join("\n");
}
