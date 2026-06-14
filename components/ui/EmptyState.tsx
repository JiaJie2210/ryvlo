"use client";

import { Ryvlo } from "@/components/mascot/Ryvlo";
import { ClayButton } from "@/components/ui/Clay";
import { useAgent } from "@/components/agent/AgentContext";

export interface EmptyStateProps {
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
}

/** 96px mascot + title + optional CTA. Design 06 §3 placements. */
export function EmptyState({ title, description, actionLabel, onAction }: EmptyStateProps) {
  const { state } = useAgent();

  return (
    <div className="flex flex-col items-center justify-center gap-4 py-16 text-center">
      <Ryvlo state={state} size={96} />
      <div className="flex flex-col gap-1.5">
        <h3 className="font-display text-[17px] font-extrabold text-ink">{title}</h3>
        {description && (
          <p className="max-w-[360px] font-sans text-[14px] text-ink-soft">{description}</p>
        )}
      </div>
      {actionLabel && (
        <ClayButton onClick={onAction}>{actionLabel}</ClayButton>
      )}
    </div>
  );
}
