// Full-screen Setup checklist (completeness critique #1). Shown on first boot
// (root layout redirects here while settings.onboarding_complete != '1') and
// reachable forever. Reads connection status server-side — no token ever
// crosses to the client; only configured/last4/verified flags do.

import { syncStates } from "@/lib/db/queries";
import { secretsStatus } from "@/lib/secrets";
import { SetupChecklist } from "@/components/setup/SetupChecklist";
import type { SecretStatusRow, SyncStateRow } from "@/components/setup/providers";

export const dynamic = "force-dynamic";

export default function SetupPage() {
  const secrets: SecretStatusRow[] = secretsStatus().map((s) => ({
    provider: s.provider,
    configured: s.configured,
    last4: s.last4,
    status: s.status,
    last_verified_at: s.last_verified_at,
  }));

  const states: SyncStateRow[] = syncStates().map((s) => ({
    source: s.source,
    enabled: s.enabled,
    interval_seconds: s.interval_seconds,
    last_success_at: s.last_success_at,
    last_error: s.last_error,
    consecutive_failures: s.consecutive_failures,
    auth_status: s.auth_status,
  }));

  return <SetupChecklist secrets={secrets} syncStates={states} />;
}
