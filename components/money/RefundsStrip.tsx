"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Undo2, ExternalLink, X } from "lucide-react";
import { ClayCard } from "@/components/ui/Clay";
import { formatMoney } from "@/components/money/format";
import type { AgentAction } from "@/lib/db/types";

/** Pull a Stripe deep-link target out of the prepared action's result/input JSON. */
function refundDeepLink(a: AgentAction): string {
  for (const raw of [a.result_json, a.input_json]) {
    if (!raw) continue;
    try {
      const obj = JSON.parse(raw) as Record<string, unknown>;
      const url = obj.dashboard_url ?? obj.url ?? obj.hosted_url;
      if (typeof url === "string" && url.startsWith("http")) return url;
      const pi = obj.payment_intent ?? obj.payment_intent_id ?? obj.charge ?? obj.charge_id;
      if (typeof pi === "string" && pi)
        return `https://dashboard.stripe.com/payments/${encodeURIComponent(pi)}`;
    } catch {
      /* not JSON — fall through */
    }
  }
  return "https://dashboard.stripe.com/payments";
}

function RefundCard({ action }: { action: AgentAction }) {
  const router = useRouter();
  const [dismissing, setDismissing] = useState(false);
  const [, startTransition] = useTransition();

  async function dismiss() {
    if (dismissing) return;
    setDismissing(true);
    try {
      await fetch(`/api/money/dismiss-refund/${action.id}`, { method: "POST" });
    } catch {
      /* surfaces on refresh */
    } finally {
      startTransition(() => router.refresh());
    }
  }

  return (
    <div className="flex items-center gap-3 rounded-[16px] clay-well px-4 py-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] bg-money-soft">
        <Undo2 size={18} strokeWidth={2.5} className="text-money-deep" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-sans text-[13px] font-semibold text-ink">{action.summary}</p>
        <p className="font-sans text-[11px] text-ink-faint">
          {action.amount_cents != null && (
            <span className="tnum font-semibold text-money-deep">
              {formatMoney(action.amount_cents, action.currency?.toUpperCase() || "USD")}
            </span>
          )}
          {action.recipient ? ` · ${action.recipient}` : ""} · prepared, not executed
        </p>
      </div>
      <a
        href={refundDeepLink(action)}
        target="_blank"
        rel="noopener noreferrer"
        className="clay-pressable inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[12px] bg-clay-2 px-3 font-display text-[12px] font-extrabold text-ink hover:bg-clay-3"
      >
        <ExternalLink size={14} strokeWidth={2.5} />
        Refund in Stripe
      </a>
      <button
        type="button"
        onClick={dismiss}
        disabled={dismissing}
        aria-label="Dismiss refund suggestion"
        title="Dismiss (marks the suggestion done — no money moves)"
        className="clay-pressable inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] bg-clay-2 text-ink-soft hover:bg-clay-3 disabled:opacity-50"
      >
        <X size={16} strokeWidth={2.75} />
      </button>
    </div>
  );
}

/**
 * "Prepared by Ryvlo" refunds strip. Sources from agent_actions
 * (stripe_refund_prep, success, not undone). Refunds are prepare-only forever
 * (CLAUDE.md #7) — Jie executes them in Stripe; dismiss just clears the chip.
 */
export function RefundsStrip({ refunds }: { refunds: AgentAction[] }) {
  if (refunds.length === 0) return null;
  return (
    <ClayCard depth="raised" tint="money" title="Prepared by Ryvlo — refunds">
      <p className="mb-3 font-sans text-[12px] text-ink-soft">
        Ryvlo prepared these refunds for your review. Nothing was charged — execute in Stripe if you
        agree, or dismiss.
      </p>
      <div className="flex flex-col gap-2.5">
        {refunds.map((a) => (
          <RefundCard key={a.id} action={a} />
        ))}
      </div>
    </ClayCard>
  );
}
