"use client";

import { Rocket } from "lucide-react";
import { ClayCard } from "@/components/ui/Clay";
import type { Deployment } from "@/lib/db/types";

const STATE_PILL: Record<string, string> = {
  READY: "bg-good-soft text-good-deep",
  ERROR: "bg-bad-soft text-bad-deep",
  BUILDING: "bg-warn-soft text-warn-deep",
  QUEUED: "bg-clay-3 text-ink-soft",
  CANCELED: "bg-clay-3 text-ink-soft",
};

function pillClass(state: string | null): string {
  return STATE_PILL[(state ?? "").toUpperCase()] ?? "bg-clay-3 text-ink-soft";
}

function rel(iso: string | null): string {
  if (!iso) return "—";
  const ms = Date.now() - Date.parse(iso);
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export function DeploymentsTile({ deployments }: { deployments: Deployment[] }) {
  return (
    <ClayCard depth="raised" tint="projects" icon={Rocket} title="Deployments">
      {deployments.length === 0 ? (
        <p className="font-sans text-[13px] text-ink-soft">No deployments synced yet.</p>
      ) : (
        <ul className="flex flex-col">
          {deployments.map((d, i) => (
            <li
              key={d.vercel_id}
              className={`flex items-center gap-3 py-2.5 ${i > 0 ? "border-t border-clay-3" : ""}`}
            >
              <span
                className={`tnum shrink-0 rounded-full px-2.5 py-0.5 font-display text-[11px] font-extrabold ${pillClass(d.state)}`}
              >
                {(d.state ?? "—").toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-sans text-[13px] font-semibold text-ink">
                  {d.commit_message?.trim() || d.project_name || d.vercel_id}
                </p>
                <p className="truncate font-sans text-[11px] text-ink-faint">
                  {[d.project_name, d.branch].filter(Boolean).join(" · ") || "—"}
                </p>
              </div>
              <span className="tnum shrink-0 font-sans text-[11px] text-ink-faint">
                {rel(d.created_at_vercel)}
              </span>
              {d.url && (
                <a
                  href={d.url.startsWith("http") ? d.url : `https://${d.url}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="shrink-0 font-display text-[11px] font-extrabold text-projects-deep hover:underline"
                >
                  open
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </ClayCard>
  );
}