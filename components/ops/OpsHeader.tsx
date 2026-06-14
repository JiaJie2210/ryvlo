"use client";

import clsx from "clsx";
import { Activity, Power } from "lucide-react";
import { GaugeRing, type ClayTone } from "@/components/ui/Clay";
import { useAgent } from "@/components/agent/AgentContext";

/**
 * Ops header strip: aggregate GaugeRing over the ENABLED connectors
 * ("9/10 systems healthy") + a kill-switch state echo (AgentContext mirror —
 * the dock rocker is the control; this is a passive read-out).
 */
export function OpsHeader({ healthy, total }: { healthy: number; total: number }) {
  const { killSwitch } = useAgent();

  const allHealthy = total > 0 && healthy === total;
  const tone: ClayTone =
    total === 0 ? "ops" : allHealthy ? "good" : healthy >= total / 2 ? "warn" : "bad";
  const display = total === 0 ? "—" : `${healthy}/${total}`;

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-5">
        <span className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-ops-soft">
          <Activity size={22} strokeWidth={2.25} className="text-ops-deep" />
        </span>
        <div className="flex flex-col">
          <h1 className="font-display text-[28px] font-black leading-tight text-ink">Ops</h1>
          <p className="font-sans text-[13px] text-ink-soft">
            {total === 0
              ? "No connectors set up yet"
              : allHealthy
                ? "All systems healthy"
                : `${total - healthy} system${total - healthy === 1 ? "" : "s"} need${total - healthy === 1 ? "s" : ""} attention`}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-5">
        {/* Kill-switch state echo */}
        <span
          className={clsx(
            "inline-flex items-center gap-2 rounded-full px-3 py-1.5 font-display text-[12px] font-extrabold",
            killSwitch ? "bg-clay-3 text-ink-soft" : "bg-good-soft text-good-deep",
          )}
          title={killSwitch ? "Ryvlo is off (kill switch engaged)" : "Ryvlo is watching"}
        >
          <Power size={14} strokeWidth={2.75} />
          {killSwitch ? "Ryvlo is off" : "Ryvlo is watching"}
        </span>

        <div className="flex items-center gap-3 rounded-[24px] clay-card px-4 py-3">
          <GaugeRing value={healthy} max={Math.max(total, 1)} tone={tone} display={display} size={92} />
          <div className="flex flex-col pr-1">
            <span className="font-display text-[13px] font-extrabold text-ink">Systems</span>
            <span className="font-sans text-[12px] text-ink-soft">healthy</span>
          </div>
        </div>
      </div>
    </div>
  );
}
