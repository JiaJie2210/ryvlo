"use client";

/**
 * Mission Control day-1 empty state — completeness critique #1. Shown when there
 * are zero clients AND zero secrets (a truly fresh boot). 96px mascot + a single
 * CTA into /setup. Reuses the shared EmptyState shell.
 */

import { useRouter } from "next/navigation";
import { EmptyState } from "@/components/ui/EmptyState";

export function MissionEmpty() {
  const router = useRouter();
  return (
    <div className="clay-card mx-auto mt-10 max-w-[560px] p-2">
      <EmptyState
        title="Let's wake Ryvlo up"
        description="Connect Stripe, Gmail, and Calendly, then add your first client — Ryvlo takes it from there."
        actionLabel="Start setup"
        onAction={() => router.push("/setup")}
      />
    </div>
  );
}
