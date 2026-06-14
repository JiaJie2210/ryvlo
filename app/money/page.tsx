// Money — revenue, invoices, prepared refunds, payment links. Server component:
// reads SQLite directly. System-of-record rules (CLAUDE.md #5) live in the data
// layer. Refunds are prepare-only forever (#7). Design canon: 06 §2.4 · 08 #11.

import { Coins } from "lucide-react";
import {
  moneyHero,
  revenueByWeek,
  collectedVsInvoiced,
  invoiceRows,
  preparedRefunds,
  paymentLinks,
  hasMoneyData,
} from "@/components/money/data";
import { MoneyHeroes } from "@/components/money/MoneyHeroes";
import { RevenueChart } from "@/components/money/RevenueChart";
import { CollectedGauge } from "@/components/money/CollectedGauge";
import { InvoiceTable } from "@/components/money/InvoiceTable";
import { RefundsStrip } from "@/components/money/RefundsStrip";
import { PaymentLinksList } from "@/components/money/PaymentLinksList";
import { MoneyEmpty } from "@/components/money/MoneyEmpty";

export const dynamic = "force-dynamic";

export default function MoneyPage() {
  if (!hasMoneyData()) {
    return (
      <div className="flex flex-col gap-6">
        <MoneyHeader />
        <MoneyEmpty />
      </div>
    );
  }

  const hero = moneyHero();
  const weeks = revenueByWeek(12);
  const collected = collectedVsInvoiced();
  const rows = invoiceRows(50);
  const refunds = preparedRefunds();
  const links = paymentLinks(20);
  const { currency } = hero;

  return (
    <div className="flex flex-col gap-6">
      <MoneyHeader />

      <MoneyHeroes hero={hero} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <RevenueChart weeks={weeks} currency={currency} />
        </div>
        <CollectedGauge
          collectedCents={collected.collectedCents}
          invoicedCents={collected.invoicedCents}
          pct={collected.pct}
          currency={currency}
        />
      </div>

      <RefundsStrip refunds={refunds} />

      <InvoiceTable rows={rows} currency={currency} />

      <PaymentLinksList links={links} currency={currency} />
    </div>
  );
}

function MoneyHeader() {
  return (
    <div className="flex items-center gap-5">
      <span className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-money-soft">
        <Coins size={22} strokeWidth={2.25} className="text-money-deep" />
      </span>
      <div className="flex flex-col">
        <h1 className="font-display text-[28px] font-black leading-tight text-ink">Money</h1>
        <p className="font-sans text-[13px] text-ink-soft">
          Invoices, revenue, and refunds — sourced from Stripe.
        </p>
      </div>
    </div>
  );
}
