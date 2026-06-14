// POST /api/agent/run  body { trigger: 'morning_brief' | 'manual' }
// Dev button to kick a scheduled-type run manually. Honors the kill switch.
// 'manual' maps to a morning-brief-shaped run so Jie can preview the brief.

import { killSwitchOn } from "@/lib/db/queries";
import { runScheduled } from "@/lib/agent/runner";
import { morningBriefPrompt, eveningWrapPrompt } from "@/lib/agent/prompts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  let trigger: "morning_brief" | "manual" = "manual";
  try {
    const body = (await req.json()) as { trigger?: unknown };
    if (body.trigger === "morning_brief" || body.trigger === "manual") trigger = body.trigger;
  } catch {
    /* default manual */
  }

  if (killSwitchOn()) {
    return new Response(JSON.stringify({ error: "kill switch engaged" }), {
      status: 409,
      headers: { "Content-Type": "application/json" },
    });
  }

  const runType = trigger === "morning_brief" ? "morning_brief" : "evening_wrap";
  const prompt = runType === "morning_brief" ? morningBriefPrompt() : eveningWrapPrompt();

  // Fire the run; don't block the HTTP response on the full agent loop.
  const started = runScheduled({ runType, trigger: runType, prompt }).catch(() => {
    /* failure is recorded in agent_runs */
  });
  void started;

  return new Response(JSON.stringify({ ok: true, started: runType }), {
    headers: { "Content-Type": "application/json" },
  });
}
