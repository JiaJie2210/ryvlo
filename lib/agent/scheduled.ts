// Proactive Jarvis (design 05 §4). Called fire-and-forget by the sync-engine tick
// only when RYVLO_SCHEDULER==='1'. DB-driven (no node-cron) so missed jobs after
// sleep are caught up (critique #8): every tick re-checks "is it past brief_hour
// and has no brief run today?".
//
// Three run kinds, priority order: morning_brief (>= brief_hour) → evening_wrap
// (>= 18:30 local) → alert_triage (EVENT-DRIVEN: when sync raised a fixable alert
// — scenario_failed / deploy_failed / sentry_new — debounced one run per alert
// key per hour, tighter scope, attempts the fix within caps).
//
// Pre-flight (all honored): kill switch, dry-run (a dry-run run still WRITES its
// note; its actions log as dry_run), agent_runs_per_hour cap, monthly budget
// (skip non-chat runs above budget; budget_warning alert at 80%). Defers if a
// chat ran in the last 5 min so it never steals focus when Jie shows up (#10).

import { db } from "@/lib/db";
import {
  agentRunsInLastHour,
  getSetting,
  killSwitchOn,
  monthCostUsd,
  raiseAlert,
} from "@/lib/db/queries";
import { dayBoundsUtc, localNow, nowIso } from "@/lib/time";
import { notify } from "@/lib/notify";
import { morningBriefPrompt, eveningWrapPrompt } from "@/lib/agent/prompts";
import { runScheduled, chatRanWithin, getActiveRun } from "@/lib/agent/runner";

// Alert kinds Ryvlo can attempt to fix autonomously, with the single fixer tool
// it should reach for. Anything not listed here is NOT auto-triaged.
const FIXABLE_ALERTS: Record<string, string> = {
  scenario_failed: "make_retry_dlq",
  deploy_failed: "vercel_redeploy",
  sentry_new: "sentry_ack_issue",
};

let inFlight = false;

/**
 * Entry point called by the sync engine each tick. Idempotent and cheap when
 * nothing is due. Never throws (caller wraps in try/catch too).
 */
export async function maybeRunScheduledAgents(): Promise<void> {
  if (inFlight) return;
  if (getActiveRun()) return; // a run is already going; let it finish
  if (killSwitchOn()) return; // hard stop

  const ln = localNow();

  const briefHour = Number(getSetting("brief_hour") ?? "8");
  const wrapHour = Number(getSetting("wrap_hour") ?? "18");
  const onWeekday = ln.isoWeekday <= 5; // Mon=1..Fri=5

  // Pick the highest-priority due job. Brief/wrap are weekday-only and time-gated;
  // alert_triage is event-driven and runs any day a fixable alert is open.
  // Evening wrap fires at 18:30 local (wrap_hour:30), not on the hour.
  let kind: "morning_brief" | "evening_wrap" | "alert_triage" | null = null;
  let alert: TriageAlert | null = null;

  if (onWeekday && ln.hour >= briefHour && !ranToday("morning_brief")) {
    kind = "morning_brief";
  } else if (
    onWeekday &&
    (ln.hour > wrapHour || (ln.hour === wrapHour && ln.minute >= 30)) &&
    !ranToday("evening_wrap")
  ) {
    kind = "evening_wrap";
  } else {
    // Event-driven: a fixable, un-triaged alert open right now?
    alert = pickTriageAlert();
    if (alert) kind = "alert_triage";
  }
  if (!kind) return;

  // Per-hour cap (alert-storm protection) — covers all run kinds.
  const perHour = Number(getSetting("agent_runs_per_hour") ?? "6");
  if (agentRunsInLastHour() >= perHour) return;

  // Defer to a recent chat (#10): wait until 5 min after the last chat run.
  if (chatRanWithin(5 * 60_000)) return;

  // Monthly budget: skip non-chat runs above budget; warn at 80%.
  const budget = Number(getSetting("monthly_budget_usd") ?? "0");
  if (budget > 0) {
    const spent = monthCostUsd();
    if (spent >= budget) {
      raiseAlert(
        "budget_warning",
        "warn",
        "Monthly agent budget reached",
        `Agent spend $${spent.toFixed(2)} ≥ budget $${budget.toFixed(2)} — scheduled runs paused until next month.`
      );
      return;
    }
    if (spent >= budget * 0.8) {
      // Idempotent (one open alert per kind/entity) — safe to raise each tick.
      raiseAlert(
        "budget_warning",
        "info",
        "Agent budget at 80%",
        `Agent spend $${spent.toFixed(2)} of $${budget.toFixed(2)} this month.`
      );
    }
  }

  inFlight = true;
  try {
    if (kind === "alert_triage" && alert) {
      // Stamp the debounce key into the prompt so the next hour's tick sees this
      // key was just handled (debounce is read back from agent_runs.prompt).
      await runAlertTriage(alert);
    } else if (kind === "morning_brief") {
      await runScheduled({ runType: "morning_brief", trigger: "morning_brief", prompt: morningBriefPrompt() });
      raiseAlert("brief_ready", "info", "Morning brief ready", "Ryvlo wrote your morning brief.");
      notify("brief", "Morning brief ready", "Ryvlo wrote your morning brief.");
    } else {
      await runScheduled({ runType: "evening_wrap", trigger: "evening_wrap", prompt: eveningWrapPrompt() });
      notify("brief", "Evening wrap ready", "Ryvlo wrote your evening wrap.");
    }
  } catch {
    /* runScheduled records the failed agent_runs row; never throw to the tick */
  } finally {
    inFlight = false;
  }
}

// ===== alert triage (event-driven) =====

interface TriageAlert {
  id: string;
  kind: string;
  title: string;
  entity_table: string | null;
  entity_id: string | null;
  fixer: string;
  /** Debounce key: kind + entity, stable across ticks. */
  key: string;
}

/**
 * The newest open, fixable alert that has NOT been triaged in the last hour.
 * Fixable kinds map to a single fixer tool (see FIXABLE_ALERTS). Debounce is one
 * triage run per (kind, entity) key per hour, derived from agent_runs (no extra
 * table): we look for an alert_triage run started in the last hour whose stored
 * prompt embeds the key.
 */
function pickTriageAlert(): TriageAlert | null {
  const kinds = Object.keys(FIXABLE_ALERTS);
  const placeholders = kinds.map(() => "?").join(",");
  const rows = db
    .prepare(
      `SELECT id, kind, title, entity_table, entity_id
         FROM alerts
        WHERE status = 'new' AND kind IN (${placeholders})
        ORDER BY created_at DESC
        LIMIT 20`
    )
    .all(...kinds) as Array<{
    id: string;
    kind: string;
    title: string;
    entity_table: string | null;
    entity_id: string | null;
  }>;

  for (const r of rows) {
    const key = `${r.kind}:${r.entity_id ?? r.id}`;
    if (triagedWithinHour(key)) continue;
    return { ...r, fixer: FIXABLE_ALERTS[r.kind], key };
  }
  return null;
}

/** Was this alert key already triaged by an alert_triage run in the last hour? */
function triagedWithinHour(key: string): boolean {
  const cutoff = new Date(Date.now() - 3600_000).toISOString();
  const row = db
    .prepare(
      `SELECT 1 FROM agent_runs
        WHERE trigger = 'alert_triage' AND started_at >= ? AND prompt LIKE ?
        LIMIT 1`
    )
    .get(cutoff, `%[triage-key:${key}]%`) as { 1: number } | undefined;
  return Boolean(row);
}

/**
 * Run one alert-triage attempt. Metadata-only prompt (CLAUDE.md #11 — no raw
 * untrusted text; the agent pulls details via read tools). The fixer set is named
 * explicitly; the gateway still enforces caps/toggles/dry-run, and disabled fixer
 * policies simply deny. The [triage-key:…] tag is the debounce marker.
 */
async function runAlertTriage(alert: TriageAlert): Promise<void> {
  const prompt = alertTriagePrompt(alert);
  // runScheduled's param union is narrower than the runner's RunType; the runner
  // fully supports 'alert_triage' (MAX_TURNS + ALLOWED_TOOLS are keyed by it) —
  // widen the call here only. The runtime path is identical to brief/wrap.
  const args: Parameters<typeof runScheduled>[0] = {
    runType: "alert_triage" as unknown as "evening_wrap",
    trigger: "alert_triage",
    prompt,
  };
  await runScheduled(args);
  notify("failures", "Ryvlo triaged an alert", alert.title);
}

/** Metadata-only triage instruction. NO untrusted text inlined (CLAUDE.md #11). */
function alertTriagePrompt(alert: TriageAlert): string {
  const entity = alert.entity_id
    ? `${alert.entity_table ?? "entity"} ${alert.entity_id}`
    : "the affected entity";
  return `ALERT TRIAGE [triage-key:${alert.key}] (started ${nowIso()}).

A "${alert.kind}" alert is open for ${entity}. The single appropriate fixer is
${alert.fixer}. Steps:
1. Pull the current state of ${entity} with ryvlo-data — confirm the condition is
   still failing/unresolved before acting (it may have self-recovered).
2. If a safe automatic fix applies, call ${alert.fixer} ONCE within caps. If the
   tool denies (cap, toggle, dry-run, cooldown), do not retry — report it.
3. If the condition is ambiguous, needs a code change, or is not safely
   auto-fixable, do NOT force it: write a one-line note for Jie instead.

Use only reads plus ${alert.fixer}. Be terse: state what you found and what you did.`;
}

/**
 * Did a scheduled run of this trigger already happen today (local)? Counts a
 * completed-but-FAILED attempt too: one attempt per day. Excluding 'failed'
 * (the status finishRunRow writes on any SDK/model/transient error) made a
 * failing morning_brief re-run every 30s tick and permanently starve the
 * evening_wrap (the priority chain never reaches it while the brief "hasn't
 * run"). With 'failed' counted, the brief is attempted once/day and the wrap
 * is reachable regardless of brief state.
 */
function ranToday(trigger: "morning_brief" | "evening_wrap"): boolean {
  const { startUtc, endUtc } = dayBoundsUtc();
  const row = db
    .prepare(
      `SELECT 1 FROM agent_runs
       WHERE trigger = ? AND started_at >= ? AND started_at < ?
         AND status IN ('running','succeeded','failed','killed','interrupted')
       LIMIT 1`
    )
    .get(trigger, startUtc, endUtc) as { 1: number } | undefined;
  return Boolean(row);
}
