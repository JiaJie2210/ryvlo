// Activity / Audit — Design 06 §2.5 + §4. Server component: reads agent_actions
// newest-first with ?before=<iso> keyset pagination and the current action
// policies, then hands them to the ActivityFeed island (client-side filtering)
// and a read-only PolicyStrip.

import { db } from "@/lib/db";
import { listPolicies } from "@/lib/db/queries";
import type { AgentAction } from "@/lib/db/types";
import type { ActivityRowData } from "@/components/activity/ActivityRow";
import { ActivityFeed } from "@/components/activity/ActivityFeed";
import { PolicyStrip, type PolicyChip } from "@/components/activity/PolicyStrip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;

function readActions(before: string | null): { rows: ActivityRowData[]; nextBefore: string | null } {
  // Fetch PAGE_SIZE + 1 to know whether an older page exists.
  const limit = PAGE_SIZE + 1;
  const raw = (
    before
      ? db
          .prepare(
            `SELECT * FROM agent_actions WHERE created_at < ? ORDER BY created_at DESC LIMIT ?`,
          )
          .all(before, limit)
      : db
          .prepare(`SELECT * FROM agent_actions ORDER BY created_at DESC LIMIT ?`)
          .all(limit)
  ) as AgentAction[];

  const hasMore = raw.length > PAGE_SIZE;
  const page = hasMore ? raw.slice(0, PAGE_SIZE) : raw;
  const rows: ActivityRowData[] = page.map((a) => ({
    id: a.id,
    action_type: a.action_type,
    status: a.status,
    actor: a.actor,
    summary: a.summary,
    error: a.error,
    amount_cents: a.amount_cents,
    currency: a.currency,
    recipient: a.recipient,
    entity_ref: a.entity_ref,
    undo_type: a.undo_type,
    undone_at: a.undone_at,
    created_at: a.created_at,
  }));
  const nextBefore = hasMore ? page[page.length - 1].created_at : null;
  return { rows, nextBefore };
}

export default async function ActivityPage({
  searchParams,
}: {
  searchParams: Promise<{ before?: string }>;
}) {
  const { before } = await searchParams;
  const { rows, nextBefore } = readActions(before ?? null);
  const policies = listPolicies() as PolicyChip[];

  return (
    <div className="mx-auto flex max-w-[860px] flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-[28px] font-black tracking-tight text-ink">Activity</h1>
        <p className="font-sans text-[13px] text-ink-soft">
          Everything Ryvlo and you have done — auditable and, where safe, reversible.
        </p>
      </header>

      <PolicyStrip policies={policies} />

      <ActivityFeed rows={rows} nextBefore={nextBefore} />
    </div>
  );
}
