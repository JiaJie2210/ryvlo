"use client";

/**
 * AgentStatusChip — "Ryvlo is watching · 3 actions today". Design 06 §2.2.
 * Reads the live agent state from AgentContext (kill switch / thinking / acting)
 * and polls /api/agent/status only for the month-cost + a count of today's
 * actions (passed in from the server as the initial value to avoid a flash).
 */

import { useEffect, useState } from "react";
import clsx from "clsx";
import { useAgent } from "@/components/agent/AgentContext";

const LABEL: Record<string, string> = {
  off: "Ryvlo is asleep",
  thinking: "Ryvlo is thinking",
  acting: "Ryvlo is acting",
  idle: "Ryvlo is watching",
};

const DOT: Record<string, string> = {
  off: "bg-ink-faint",
  thinking: "bg-ryvlo-300",
  acting: "bg-ryvlo-500",
  idle: "bg-good",
};

export function AgentStatusChip({ actionsToday }: { actionsToday: number }) {
  const { state } = useAgent();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // Before mount, render the calm default ("watching") so SSR matches.
  const s = mounted ? state : "idle";
  const live = s === "thinking" || s === "acting";

  return (
    <span className="inline-flex items-center gap-2 rounded-full bg-clay-2 px-3.5 py-1.5 shadow-clay-well">
      <span className="relative flex h-2.5 w-2.5">
        {live && (
          <span
            className={clsx("absolute inset-0 rounded-full opacity-60", DOT[s])}
            style={{ animation: "pulse-ring 1.2s ease-out infinite" }}
          />
        )}
        <span className={clsx("relative h-2.5 w-2.5 rounded-full", DOT[s])} />
      </span>
      <span className="font-display text-[13px] font-extrabold text-ink">{LABEL[s]}</span>
      <span className="font-sans text-[12px] text-ink-soft">·</span>
      <span className="tnum font-sans text-[12px] text-ink-soft">
        {actionsToday} {actionsToday === 1 ? "action" : "actions"} today
      </span>
    </span>
  );
}
