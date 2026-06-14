import clsx from "clsx";
import { ClayCard, StatBubble } from "@/components/ui/Clay";
import { currencyPrefix, dollars } from "@/components/money/format";
import type { MoneyHero } from "@/components/money/data";

/**
 * Three hero StatBubble cards: This month paid · Outstanding (warn tint when any
 * overdue) · Next 30d booked. Numbers count up on mount (StatBubble hero variant).
 */
export function MoneyHeroes({ hero }: { hero: MoneyHero }) {
  const prefix = currencyPrefix(hero.currency);
  const hasOverdue = hero.overdueCount > 0;

  return (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
      <ClayCard depth="raised" tint="money" accent>
        <StatBubble
          hero
          value={dollars(hero.thisMonthPaidCents)}
          prefix={prefix}
          label="This month · paid"
          tone="money"
        />
      </ClayCard>

      <ClayCard
        depth="raised"
        className={clsx(hasOverdue && "ring-2 ring-warn/40")}
      >
        <StatBubble
          hero
          value={dollars(hero.outstandingCents)}
          prefix={prefix}
          label={hasOverdue ? `Outstanding · ${hero.overdueCount} overdue` : "Outstanding"}
          tone={hasOverdue ? "warn" : "money"}
        />
      </ClayCard>

      <ClayCard depth="raised">
        <StatBubble
          hero
          value={dollars(hero.next30dBookedCents)}
          prefix={prefix}
          label="Next 30 days · booked"
          tone="projects"
        />
      </ClayCard>
    </div>
  );
}
