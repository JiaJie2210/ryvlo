// Settings — the control room. Five sections: Connections, Ryvlo & guardrails,
// Notifications, Data, Workspace. All initial values are read server-side
// (no token crosses to the client — only configured/last4 flags); mutations go
// through the documented routes (/api/settings, /api/settings/policies,
// /api/settings/secrets, /api/sync/run, /api/settings/kill).

import { getSetting, listPolicies, syncStates } from "@/lib/db/queries";
import { secretsStatus } from "@/lib/secrets";
import { ryvloTimezone } from "@/lib/time";
import { ConnectionsSection } from "@/components/settings/ConnectionsSection";
import { GuardrailsSection } from "@/components/settings/GuardrailsSection";
import { NotificationsSection } from "@/components/settings/NotificationsSection";
import { DataSection } from "@/components/settings/DataSection";
import { WorkspaceSection } from "@/components/settings/WorkspaceSection";
import { SecuritySection } from "@/components/security/SecuritySection";
import type { SecretStatusRow, SyncStateRow } from "@/components/setup/providers";

export const dynamic = "force-dynamic";

function num(key: string, fallback: number): number {
  const raw = getSetting(key);
  const n = raw === undefined ? NaN : Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export default function SettingsPage() {
  const secrets: SecretStatusRow[] = secretsStatus();
  const states: SyncStateRow[] = syncStates().map((s) => ({
    source: s.source,
    enabled: s.enabled,
    interval_seconds: s.interval_seconds,
    last_success_at: s.last_success_at,
    last_error: s.last_error,
    consecutive_failures: s.consecutive_failures,
    auth_status: s.auth_status,
  }));

  const policies = listPolicies();
  const dryRunStartedAt = getSetting("dry_run_started_at") || null;

  const systemTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  // raw setting (may be empty = follow system); ryvloTimezone() resolves it.
  const tzSetting = getSetting("timezone") ?? "";

  const flags = {
    sends: getSetting("notify_sends") === "on",
    critical: getSetting("notify_critical") === "on",
    failures: getSetting("notify_failures") === "on",
    brief: getSetting("notify_brief") === "on",
  };

  return (
    <div className="mx-auto max-w-[760px] py-2">
      <h1 className="mb-6 font-display text-[28px] font-black tracking-tight text-ink">
        Settings
      </h1>

      <div className="flex flex-col gap-6">
        <ConnectionsSection secrets={secrets} syncStates={states} />

        <GuardrailsSection
          policies={policies}
          monthlyBudgetUsd={num("monthly_budget_usd", 50)}
          chatModel={getSetting("chat_model") || "sonnet"}
          briefModel={getSetting("brief_model") || "opus"}
          dryRunStartedAt={dryRunStartedAt}
        />

        <NotificationsSection flags={flags} quietHours={getSetting("quiet_hours") || "22-7"} />

        <DataSection />

        <SecuritySection />

        <WorkspaceSection
          timezone={tzSetting}
          systemTimezone={ryvloTimezone() || systemTimezone}
          currency={getSetting("default_currency") || "USD"}
          briefHour={num("brief_hour", 8)}
          wrapHour={num("wrap_hour", 18)}
        />
      </div>
    </div>
  );
}
