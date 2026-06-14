// POST /api/agent/interrupt → abort the in-flight run (without engaging the kill
// switch). The UI offers this as an Interrupt button. No-op if nothing is active.

import { abortActiveRun, getActiveRun } from "@/lib/agent/runner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(): Promise<Response> {
  const active = getActiveRun();
  await abortActiveRun();
  return new Response(JSON.stringify({ ok: true, interrupted: active?.runId ?? null }), {
    headers: { "Content-Type": "application/json" },
  });
}
