"use client";

/**
 * MONEY SNAPSHOT — Design 06 §2.2 (span 4, gold). MRR-ish "this month" +
 * outstanding StatBubbles + a 30d revenue Sparkline. Reads /api/money/summary
 * (owned by the Money agent); the server passes an `outstandingCents` fallback
 * from todayOverview() so the card is useful even before that route lands.
 */

import { useEffect, useState } from "react";
import { Coins } from "lucide-react";
import { ClayCard, StatBubble, Sparkline } from "@/components/ui/Clay";

interface MoneySummary {
  // /api/money/summary returns paidThisMonthCents; older drafts used thisMonth/mrr.
  paidThisMonthCents?: number;
  thisMonthCents?: number;
  mrrCents?: number;
  outstandingCents?: number;
  overdueCount?: number;
  spark30d?: number[];
  currency?: string;
}

function dollars(cents: number): number {
  return Math.round(cents) / 100;
}

export function MoneySnapshotCard({ fallbackOutstandingCents }: { fallbackOutstandingCents: number }) {
  const [data, setData] = useState<MoneySummary | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/money/summary", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: MoneySummary | null) => {
        if (alive && d) setData(d);
      })
      .catch(() => {
        /* route not up yet — fall back to the server-supplied outstanding */
      });
    return () => {
      alive = false;
    };
  }, []);

  const thisMonth = data?.paidThisMonthCents ?? data?.thisMonthCents ?? data?.mrrCents ?? null;
  const outstanding = data?.outstandingCents ?? fallbackOutstandingCents;
  const overdue = data?.overdueCount ?? 0;
  const spark = data?.spark30d ?? [];

  return (
    <ClayCard tint="money" icon={Coins} title="Money snapshot" className="h-full">
      <div className="flex flex-col gap-4">
        <div className="flex items-end justify-between gap-3">
          <StatBubble
            hero
            tone="money"
            prefix="$"
            value={thisMonth != null ? dollars(thisMonth) : "—"}
            label="this month"
          />
          {spark.length > 1 && <Sparkline data={spark} tone="money" width={120} height={40} />}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <StatBubble
            tone={overdue > 0 ? "warn" : "money"}
            prefix="$"
            value={dollars(outstanding)}
          />
          <span className="font-sans text-[12px] text-ink-soft">outstanding</span>
          {overdue > 0 && (
            <span className="rounded-full bg-bad-soft px-2 py-0.5 font-display text-[11px] font-extrabold text-bad-deep">
              {overdue} overdue
            </span>
          )}
        </div>
      </div>
    </ClayCard>
  );
}
