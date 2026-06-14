"use client";

import { FileText } from "lucide-react";
import { ClayCard } from "@/components/ui/Clay";
import { formatMoney, ageDays } from "@/components/money/format";
import type { InvoiceRow } from "@/components/money/data";

const STATUS_PILL: Record<string, string> = {
  paid: "bg-good-soft text-good-deep",
  open: "bg-warn-soft text-warn-deep",
  uncollectible: "bg-bad-soft text-bad-deep",
  void: "bg-clay-3 text-ink-soft",
  draft: "bg-clay-3 text-ink-soft",
};

function pillClass(status: string | null): string {
  return STATUS_PILL[(status ?? "").toLowerCase()] ?? "bg-clay-3 text-ink-soft";
}

/** Open invoices show age-since-due (overdue → red); others show plain count. */
function ageText(inv: InvoiceRow): { text: string; overdue: boolean } {
  if (inv.status === "paid" && inv.paid_at) {
    const d = ageDays(inv.paid_at);
    return { text: d === null ? "—" : d <= 0 ? "today" : `paid ${d}d ago`, overdue: false };
  }
  if (inv.due_date) {
    const d = ageDays(inv.due_date);
    if (d === null) return { text: "—", overdue: false };
    if (d > 0) return { text: `${d}d overdue`, overdue: inv.status === "open" };
    if (d === 0) return { text: "due today", overdue: false };
    return { text: `due in ${-d}d`, overdue: false };
  }
  return { text: "—", overdue: false };
}

export function InvoiceTable({ rows, currency }: { rows: InvoiceRow[]; currency: string }) {
  return (
    <ClayCard depth="raised" tint="money" icon={FileText} title="Invoices">
      {rows.length === 0 ? (
        <p className="font-sans text-[13px] text-ink-soft">No invoices synced yet.</p>
      ) : (
        <div className="flex flex-col">
          {/* header row */}
          <div className="flex items-center gap-3 px-1 pb-2 font-sans text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-faint">
            <span className="flex-1">Client</span>
            <span className="w-28 text-right">Amount</span>
            <span className="w-28 text-center">Status</span>
            <span className="w-28 text-right">Age</span>
            <span className="w-12" />
          </div>
          {rows.map((inv, i) => {
            const age = ageText(inv);
            const amount = inv.amount_due_cents ?? inv.amount_paid_cents ?? 0;
            return (
              <div
                key={inv.stripe_id}
                className={`flex items-center gap-3 px-1 py-2.5 ${i > 0 ? "border-t border-clay-3" : ""}`}
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-sans text-[14px] font-semibold text-ink">
                    {inv.client_name || inv.customer_email || "Unlinked"}
                  </p>
                  <p className="truncate font-sans text-[11px] text-ink-faint">
                    {inv.number || inv.stripe_id}
                  </p>
                </div>
                <span className="tnum w-28 text-right font-display text-[14px] font-extrabold text-ink">
                  {formatMoney(amount, inv.currency?.toUpperCase() || currency)}
                </span>
                <span className="w-28 text-center">
                  <span
                    className={`rounded-full px-2.5 py-0.5 font-display text-[11px] font-extrabold ${pillClass(inv.status)}`}
                  >
                    {(inv.status ?? "—").toLowerCase()}
                  </span>
                </span>
                <span
                  className={`tnum w-28 text-right font-sans text-[12px] font-semibold ${age.overdue ? "text-bad-deep" : "text-ink-soft"}`}
                >
                  {age.text}
                </span>
                <span className="w-12 text-right">
                  {inv.hosted_invoice_url && (
                    <a
                      href={inv.hosted_invoice_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-display text-[11px] font-extrabold text-money-deep hover:underline"
                    >
                      open
                    </a>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </ClayCard>
  );
}