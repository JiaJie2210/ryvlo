// GET /api/agent/status →
//   { killSwitch, dryRun, state, activeRunId, monthCostUsd }
// Polled every 5s by components/agent/AgentContext.tsx.

import { dryRunOn, killSwitchOn, monthCostUsd } from "@/lib/db/queries";
import { getActiveRun } from "@/lib/agent/runner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const kill = killSwitchOn();
  const active = getActiveRun();

  let state: "idle" | "thinking" | "acting" | "off";
  if (kill) state = "off";
  else if (active) state = active.trigger === "chat" ? "thinking" : "acting";
  else state = "idle";

  const payload = {
    killSwitch: kill,
    dryRun: dryRunOn(),
    state,
    activeRunId: active?.runId ?? null,
    monthCostUsd: monthCostUsd(),
  };
  return new Response(JSON.stringify(payload), {
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
