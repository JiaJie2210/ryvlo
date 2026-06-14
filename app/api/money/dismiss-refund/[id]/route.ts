// POST /api/money/dismiss-refund/[id] — dismiss a "Prepared by Ryvlo" refund.
//
// Refund prep is prepare-only forever (CLAUDE.md #7); dismissing is a LOCAL
// soft action, not a connector undo — it just removes the prepared item from
// the Money page's refunds strip. We flip the agent_actions row to
// status='undone' and stamp undone_at. Guarded so it only ever touches a
// stripe_refund_prep row that is currently a live ('success') suggestion.

import { db } from "@/lib/db";
import { nowIso } from "@/lib/time";
import type { AgentAction } from "@/lib/db/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await ctx.params;
  if (!id) {
    return json({ ok: false, message: "missing action id" }, 400);
  }

  const row = db
    .prepare("SELECT * FROM agent_actions WHERE id = ?")
    .get(id) as AgentAction | undefined;

  if (!row) {
    return json({ ok: false, message: "action not found" }, 404);
  }
  if (row.action_type !== "stripe_refund_prep") {
    return json({ ok: false, message: "not a refund suggestion" }, 400);
  }
  if (row.undone_at || row.status === "undone") {
    // Idempotent: already dismissed.
    return json({ ok: true, alreadyDismissed: true });
  }
  if (row.status !== "success") {
    return json({ ok: false, message: "refund is not an active suggestion" }, 400);
  }

  const now = nowIso();
  db.prepare(
    "UPDATE agent_actions SET status = 'undone', undone_at = ? WHERE id = ?",
  ).run(now, id);

  return json({ ok: true, id, undoneAt: now });
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
