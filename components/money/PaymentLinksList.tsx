"use client";

import { Link2 } from "lucide-react";
import { ClayCard } from "@/components/ui/Clay";
import { formatMoney } from "@/components/money/format";
import type { PaymentLink } from "@/lib/db/types";

/** Stripe payment links mirror — active/inactive pill, amount, open link. */
export function PaymentLinksList({ links, currency }: { links: PaymentLink[]; currency: string }) {
  return (
    <ClayCard depth="raised" tint="money" icon={Link2} title="Payment links">
      {links.length === 0 ? (
        <p className="font-sans text-[13px] text-ink-soft">No payment links yet.</p>
      ) : (
        <ul className="flex flex-col">
          {links.map((link, i) => {
            const active = link.active === 1;
            return (
              <li
                key={link.stripe_id}
                className={`flex items-center gap-3 py-2.5 ${i > 0 ? "border-t border-clay-3" : ""}`}
              >
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 font-display text-[11px] font-extrabold ${
                    active ? "bg-good-soft text-good-deep" : "bg-clay-3 text-ink-soft"
                  }`}
                >
                  {active ? "active" : "inactive"}
                </span>
                <span className="tnum min-w-0 flex-1 truncate font-display text-[14px] font-extrabold text-ink">
                  {link.amount_cents != null
                    ? formatMoney(link.amount_cents, link.currency?.toUpperCase() || currency)
                    : "—"}
                </span>
                {link.url && (
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 truncate font-display text-[11px] font-extrabold text-money-deep hover:underline"
                  >
                    open link
                  </a>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </ClayCard>
  );
}