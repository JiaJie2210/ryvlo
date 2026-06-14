/**
 * PolicyStrip — Design 06 §2.5: the Activity page repeats a compact, read-only
 * strip of which action types are currently enabled (caps live in /settings).
 * Server-rendered from action_policies; pure presentation, no interactivity.
 */

import type { ActionType } from "@/lib/db/types";

export interface PolicyChip {
  action_type: ActionType;
  enabled: 0 | 1;
  max_per_day: number;
  max_amount_cents: number | null;
}

const LABEL: Record<ActionType, string> = {
  gmail_create_draft: "Email drafts",
  gmail_send_email: "Email sends",
  stripe_create_payment_link: "Payment links",
  stripe_send_invoice: "Invoices",
  stripe_refund_prep: "Refund prep",
  calendly_single_use_link: "Booking links",
  make_retry_dlq: "Scenario retries",
  vercel_redeploy: "Redeploys",
  sentry_ack_issue: "Issue acks",
  local_create: "Create records",
  local_update: "Update records",
};

function capLabel(p: PolicyChip): string {
  if (p.max_amount_cents != null) {
    return `$${Math.round(p.max_amount_cents / 100).toLocaleString()}·${p.max_per_day}/day`;
  }
  return `${p.max_per_day}/day`;
}

export function PolicyStrip({ policies }: { policies: PolicyChip[] }) {
  const enabled = policies.filter((p) => p.enabled === 1);
  if (enabled.length === 0) {
    return (
      <div className="clay-well px-4 py-3">
        <p className="font-sans text-[13px] text-ink-soft">
          No action types are enabled — Ryvlo is read-only. Turn actions on in Settings.
        </p>
      </div>
    );
  }

  return (
    <div className="clay-well flex flex-wrap items-center gap-2 px-4 py-3">
      <span className="font-sans text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-soft">
        Enabled
      </span>
      {enabled.map((p) => (
        <span
          key={p.action_type}
          className="inline-flex items-center gap-1.5 rounded-full bg-clay px-3 py-1 shadow-clay"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-good" />
          <span className="font-display text-[12px] font-extrabold text-ink">
            {LABEL[p.action_type] ?? p.action_type}
          </span>
          <span className="tnum font-sans text-[11px] text-ink-faint">{capLabel(p)}</span>
        </span>
      ))}
    </div>
  );
}
