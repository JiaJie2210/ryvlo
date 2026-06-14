import { ClayCard, type ClayTone } from "@/components/ui/Clay";
import { Donut } from "@/components/ui/charts";
import { formatMoney } from "@/components/money/format";

/** Donut ring showing collected vs invoiced %, with the underlying totals. */
export function CollectedGauge({
  collectedCents,
  invoicedCents,
  pct,
  currency,
}: {
  collectedCents: number;
  invoicedCents: number;
  pct: number;
  currency: string;
}) {
  const tone: ClayTone = pct >= 90 ? "good" : pct >= 60 ? "money" : "warn";

  return (
    <ClayCard depth="raised" tint="money" title="Collected vs invoiced">
      <div className="flex flex-col items-center gap-3">
        <Donut
          value={pct}
          max={100}
          tone={tone}
          centerLabel={`${pct}%`}
          centerSub="collected"
          size={140}
        />
        <div className="flex w-full items-center justify-between px-1">
          <div className="flex flex-col">
            <span className="tnum font-display text-[15px] font-extrabold text-ink">
              {formatMoney(collectedCents, currency)}
            </span>
            <span className="font-sans text-[11px] uppercase tracking-[0.06em] text-ink-faint">
              collected
            </span>
          </div>
          <div className="flex flex-col text-right">
            <span className="tnum font-display text-[15px] font-extrabold text-ink-soft">
              {formatMoney(invoicedCents, currency)}
            </span>
            <span className="font-sans text-[11px] uppercase tracking-[0.06em] text-ink-faint">
              invoiced
            </span>
          </div>
        </div>
      </div>
    </ClayCard>
  );
}
