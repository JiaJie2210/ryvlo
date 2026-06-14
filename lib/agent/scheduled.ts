// Proactive Jarvis (design 05 §4). Called fire-and-forget by the sync-engine tick
// only when RYVLO_SCHEDULER==='1'. DB-driven (no node-cron) so missed jobs after
// sleep are caught up (critique #8): every tick re-checks "is it past brief_hour
// and has no brief run today?".
//
// Pre-flight (all honored): kill switch, dry-run (a dry-run brief still WRITES the
// brief note; its actions log as dry_run), agent_runs_per_hour cap, monthly budget
// (skip non-chat runs above budget; budget_warning alert at 80%). Defers 2 min if
// a chat ran in the last 5 min so it never steals focus when Jie shows up (#10).

import { db } from "@/lib/db";
import {
  agentRunsInLastHour,
  getSetting,
  killSwitchOn,
  monthCostUsd,
  raiseAlert,
} from "@/lib/db/queries";
import { dayBoundsUtc, localNow } from "@/lib/time";
import { notify } from "@/lib/notify";
import { morningBriefPrompt, eveningWrapPrompt } from "@/lib/agent/prompts";
import { runScheduled, chatRanWithin, getActiveRun } from "@/lib/agent/runner";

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
  // Weekdays only (Mon=1..Fri=5) for both brief and wrap.
  if (ln.isoWeekday > 5) return;

  const briefHour = Number(getSetting("brief_hour") ?? "8");
  const wrapHour = Number(getSetting("wrap_hour") ?? "18");

  let kind: "morning_brief" | "evening_wrap" | null = null;
  if (ln.hour >= briefHour && !ranToday("morning_brief")) kind = "morning_brief";
  else if (ln.hour >= wrapHour && !ranToday("evening_wrap")) kind = "evening_wrap";
  if (!kind) return;

  // Per-hour cap (alert-storm protection).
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
    const prompt = kind === "morning_brief" ? morningBriefPrompt() : eveningWrapPrompt();
    await runScheduled({ runType: kind, trigger: kind, prompt });

    if (kind === "morning_brief") {
      raiseAlert("brief_ready", "info", "Morning brief ready", "Ryvlo wrote your morning brief.");
      notify("brief", "Morning brief ready", "Ryvlo wrote your morning brief.");
    } else {
      notify("brief", "Evening wrap ready", "Ryvlo wrote your evening wrap.");
    }
  } catch {
    /* runScheduled records the failed agent_runs row; never throw to the tick */
  } finally {
    inFlight = false;
  }
}

/** Did a scheduled run of this trigger already complete (or start) today (local)? */
function ranToday(trigger: "morning_brief" | "evening_wrap"): boolean {
  const { startUtc, endUtc } = dayBoundsUtc();
  const row = db
    .prepare(
      `SELECT 1 FROM agent_runs
       WHERE trigger = ? AND started_at >= ? AND started_at < ?
         AND status IN ('running','succeeded','killed','interrupted')
       LIMIT 1`
    )
    .get(trigger, startUtc, endUtc) as { 1: number } | undefined;
  return Boolean(row);
}
