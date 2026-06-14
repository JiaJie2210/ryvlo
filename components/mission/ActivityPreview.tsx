"use client";

/**
 * RYVLO ACTIVITY — Design 06 §2.2 (span 6): last 6 ActivityRows, compact,
 * with a "View all →" link to /activity. Rows come from the server
 * (todayOverview().recentActions); Undo + interactivity live in ActivityRow.
 */

import Link from "next/link";
import { ScrollText, ArrowRight } from "lucide-react";
import { ClayCard } from "@/components/ui/Clay";
import { EmptyState } from "@/components/ui/EmptyState";
import { ActivityRow, type ActivityRowData } from "@/components/activity/ActivityRow";

export function ActivityPreview({ rows }: { rows: ActivityRowData[] }) {
  return (
    <ClayCard tint="ryvlo" icon={ScrollText} title="Ryvlo activity" className="h-full">
      {rows.length === 0 ? (
        <EmptyState
          title="Nothing yet"
          description="When Ryvlo drafts, sends, or schedules anything, it shows up here."
        />
      ) : (
        <>
          <div className="divide-y divide-clay-2">
            {rows.map((r) => (
              <ActivityRow key={r.id} row={r} />
            ))}
          </div>
          <Link
            href="/activity"
            className="mt-3 inline-flex items-center gap-1.5 font-display text-[13px] font-extrabold text-ryvlo-600 hover:text-ryvlo-500"
          >
            View all <ArrowRight size={15} strokeWidth={2.5} />
          </Link>
        </>
      )}
    </ClayCard>
  );
}
