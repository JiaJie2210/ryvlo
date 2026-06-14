// POST /api/demo  { action: 'load' | 'clear' }
//
// Loads / clears the sample agency dataset (lib/demo.ts). Single-user, behind
// the auth gate (proxy.ts) like every other route. This only writes/removes
// plain data + audit rows tracked in `demo_rows`; it never calls a connector,
// never touches the agent gateway, and never flips a policy or the kill switch.

import { z } from "zod";
import { loadDemo, clearDemo, hasDemo } from "@/lib/demo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ action: z.enum(["load", "clear"]) });

export async function POST(req: Request): Promise<Response> {
  let parsed: unknown;
  try {
    parsed = await req.json();
  } catch {
    return json({ ok: false, message: "invalid JSON body" }, 400);
  }

  const result = Body.safeParse(parsed);
  if (!result.success) {
    return json({ ok: false, message: "expected { action: 'load' | 'clear' }" }, 400);
  }

  try {
    if (result.data.action === "load") {
      const r = loadDemo();
      return json({ ok: true, action: "load", inserted: r.inserted, byTable: r.byTable, present: true });
    }
    const r = clearDemo();
    return json({ ok: true, action: "clear", removed: r.removed, present: false });
  } catch (err) {
    return json({ ok: false, message: err instanceof Error ? err.message : "demo operation failed" }, 500);
  }
}

/** GET → whether demo data is currently loaded (drives the DataSection state). */
export function GET(): Response {
  return json({ ok: true, present: hasDemo() });
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
