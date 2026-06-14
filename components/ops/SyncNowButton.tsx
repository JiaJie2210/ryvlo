"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { ClayButton } from "@/components/ui/Clay";

/**
 * Per-service "Sync now" → POST /api/sync/run {source}. Forces the source due
 * now and runs a tick inline; on success we refresh the route so the freshly
 * synced mirror summaries + badges re-render. This is a sync trigger, NOT an
 * agent write-action, so it is unaffected by the kill switch.
 */
export function SyncNowButton({ source }: { source: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState(false);

  async function run() {
    if (busy) return;
    setBusy(true);
    try {
      await fetch("/api/sync/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source }),
      });
    } catch {
      // Swallow — the badge/last-error surfaces any real failure on refresh.
    } finally {
      startTransition(() => router.refresh());
      setBusy(false);
    }
  }

  const spinning = busy || pending;
  return (
    <ClayButton
      variant="ghost"
      size="sm"
      onClick={run}
      disabled={spinning}
      aria-label={`Sync ${source} now`}
    >
      <RefreshCw size={14} strokeWidth={2.5} className={spinning ? "animate-spin" : undefined} />
      {spinning ? "Syncing…" : "Sync now"}
    </ClayButton>
  );
}
