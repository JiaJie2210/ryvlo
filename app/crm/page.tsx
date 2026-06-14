// CRM pipeline — server component. Reads deals (joined with client name)
// straight from SQLite (no HTTP hop, per conventions) and hands them to the
// CrmBoard client island, which owns click-to-move + the New-deal modal.

import { db } from "@/lib/db";
import { CrmBoard } from "@/components/crm/CrmBoard";
import type { DealCard } from "@/components/crm/dealStages";

export const dynamic = "force-dynamic";

function loadDeals(): DealCard[] {
  return db
    .prepare(
      `SELECT
         d.id,
         d.client_id,
         c.name AS client_name,
         d.title,
         d.value_cents,
         d.currency,
         d.stage,
         d.next_step,
         COALESCE(d.stage_changed_at, d.updated_at, d.created_at) AS last_touch
       FROM deals d
       LEFT JOIN clients c ON c.id = d.client_id AND c.deleted_at IS NULL
       WHERE d.deleted_at IS NULL
       ORDER BY last_touch DESC`,
    )
    .all() as DealCard[];
}

export default function CrmPage() {
  const deals = loadDeals();
  return (
    <div className="animate-fade-up">
      <CrmBoard deals={deals} />
    </div>
  );
}
