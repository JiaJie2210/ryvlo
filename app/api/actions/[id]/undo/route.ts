// POST /api/actions/[id]/undo → gateway.undo() dispatching undo_json.kind:
//   stripe_deactivate_link → stripeDeactivatePaymentLink
//   sentry_unresolve       → sentryUnresolveIssue
//   local_restore          → restore soft-deleted / prior local values
// Only the verified-clean undo kinds are wired (CLAUDE.md #9).

import { undo } from "@/lib/agent/gateway";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  _req: Request,
  ctx: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id } = await ctx.params;
  if (!id) {
    return new Response(JSON.stringify({ ok: false, message: "missing action id" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }
  const result = await undo(id);
  return new Response(JSON.stringify(result), {
    status: result.ok ? 200 : 400,
    headers: { "Content-Type": "application/json" },
  });
}
