"use client";

import { Bug } from "lucide-react";
import { ClayCard } from "@/components/ui/Clay";
import type { ErrorIssue } from "@/lib/db/types";

const LEVEL_PILL: Record<string, string> = {
  fatal: "bg-bad-soft text-bad-deep",
  error: "bg-bad-soft text-bad-deep",
  warning: "bg-warn-soft text-warn-deep",
  info: "bg-clay-3 text-ink-soft",
};

function pillClass(level: string | null): string {
  return LEVEL_PILL[(level ?? "").toLowerCase()] ?? "bg-clay-3 text-ink-soft";
}

export function SentryTile({ issues }: { issues: ErrorIssue[] }) {
  return (
    <ClayCard depth="raised" tint="ops" icon={Bug} title="Sentry issues">
      {issues.length === 0 ? (
        <p className="font-sans text-[13px] text-ink-soft">No unresolved issues. 🎉</p>
      ) : (
        <ul className="flex flex-col">
          {issues.map((issue, i) => (
            <li
              key={issue.sentry_id}
              className={`flex items-center gap-3 py-2.5 ${i > 0 ? "border-t border-clay-3" : ""}`}
            >
              <span
                className={`shrink-0 rounded-full px-2.5 py-0.5 font-display text-[11px] font-extrabold ${pillClass(issue.level)}`}
              >
                {(issue.level ?? "error").toLowerCase()}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-sans text-[13px] font-semibold text-ink">
                  {/* mirror text is untrusted, but here it's plain rendered content, not an agent prompt */}
                  {issue.title?.trim() || issue.sentry_id}
                </p>
                <p className="truncate font-sans text-[11px] text-ink-faint">
                  {[issue.culprit, issue.project_slug].filter(Boolean).join(" · ") || "—"}
                  {issue.event_count != null && (
                    <span className="tnum"> · {issue.event_count.toLocaleString("en-US")} events</span>
                  )}
                </p>
              </div>
              {issue.permalink && (
                <a
                  href={issue.permalink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="shrink-0 font-display text-[11px] font-extrabold text-ops-deep hover:underline"
                >
                  view
                </a>
              )}
              {/* Acknowledging requires a user→gateway action (audit + undo), which the
                  UI can't dispatch directly (critique #12). Disabled with honest copy. */}
              <button
                type="button"
                disabled
                title="ask Ryvlo to acknowledge"
                className="shrink-0 cursor-not-allowed rounded-[12px] bg-clay-2 px-2.5 py-1 font-display text-[11px] font-extrabold text-ink-faint opacity-60"
              >
                Acknowledge
              </button>
            </li>
          ))}
        </ul>
      )}
    </ClayCard>
  );
}