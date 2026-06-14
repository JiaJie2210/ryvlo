"use client";

import { useRouter } from "next/navigation";
import { EmptyState } from "@/components/ui/EmptyState";

/** Money empty state → routes to the setup flow (connect Stripe). */
export function MoneyEmpty() {
  const router = useRouter();
  return (
    <EmptyState
      title="No money data yet"
      description="Connect Stripe so Ryvlo can track invoices, revenue, and prepare refunds for your review."
      actionLabel="Connect Stripe"
      onAction={() => router.push("/setup")}
    />
  );
}
