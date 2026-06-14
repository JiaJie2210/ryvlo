"use client";

import { ClayCard } from "@/components/ui/Clay";
import { BarChart, type BarDatum } from "@/components/ui/charts";
import { formatMoney } from "@/components/money/format";
import type { RevenueWeek } from "@/components/money/data";

/**
 * 12-week revenue bar chart — composes the shared clay BarChart (custom SVG,
 * no chart lib, CLAUDE.md). Bars are rounded-full money-gold pills that grow on
 * mount; hover lifts + tooltips the week. Design 06 §2.4.
 */
export function RevenueChart({ weeks, currency }: { weeks: RevenueWeek[]; currency: string }) {
  const total = weeks.reduce((s, w) => s + w.cents, 0);
  const data: BarDatum[] = weeks.map((w) => ({
    key: w.weekStart,
    value: w.cents,
    label: w.label,
  }));

  return (
    <ClayCard depth="raised" tint="money" title="Revenue — last 12 weeks">
      <div className="mb-2 flex items-baseline gap-2">
        <span className="tnum font-display text-[22px] font-black text-ink">
          {formatMoney(total, currency)}
        </span>
        <span className="font-sans text-[12px] text-ink-soft">collected over 12 weeks</span>
      </div>

      <BarChart
        data={data}
        tone="money"
        ariaLabel="Weekly revenue, last 12 weeks"
        formatValue={(cents) => formatMoney(cents, currency)}
      />
    </ClayCard>
  );
}
