// POST /api/settings/kill  body { on: boolean }
// Flips settings.kill_switch AND aborts any in-flight run (kill-switch layer 2,
// design 05 §3). `on: true` = engage the switch (Ryvlo stops); the gateway and
// the PreToolUse hook both deny on the same SQLite flag.

import { setSetting } from "@/lib/db/queries";
import { abortActiveRun } from "@/lib/agent/runner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  let on = true;
  try {
    const body = (await req.json()) as { on?: unknown };
    on = Boolean(body.on);
  } catch {
    on = true; // a malformed kill request fails safe → engage
  }

  setSetting("kill_switch", on ? "on" : "off");

  // Engaging the switch also aborts whatever is running right now.
  if (on) {
    await abortActiveRun();
  }

  return new Response(JSON.stringify({ ok: true, killSwitch: on }), {
    headers: { "Content-Type": "application/json" },
  });
}
