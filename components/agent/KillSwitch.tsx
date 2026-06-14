"use client";

import { useEffect, useRef } from "react";
import { Power } from "lucide-react";
import { useAgent } from "@/components/agent/AgentContext";

/**
 * Physical clay rocker — emergency stop for the agent. Design 06 §2.5.
 * Click is INSTANT (an emergency stop never confirms). ON = AUTO enabled
 * (kill switch released); OFF = Ryvlo asleep.
 */
export function KillSwitch() {
  const { killSwitch, toggleKill } = useAgent();
  const on = !killSwitch;
  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
  }, []);

  return (
    <div className="flex h-[88px] w-16 flex-col items-center justify-center gap-1.5">
      <style>{`@keyframes ks-squish{0%{transform:scaleY(1)}50%{transform:scaleY(0.85)}100%{transform:scaleY(1)}}`}</style>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={on ? "Stop all agent actions" : "Wake Ryvlo"}
        title={on ? "AUTO on — click to stop Ryvlo instantly" : "Ryvlo is off — click to wake"}
        onClick={toggleKill}
        className={`relative h-16 w-10 rounded-full shadow-clay-well transition-colors duration-300 ${
          on ? "bg-good-soft" : "bg-clay-3"
        }`}
      >
        {/* inner track tint when ON */}
        {on && (
          <span className="pointer-events-none absolute inset-0 rounded-full bg-good/15" />
        )}
        {/* knob travel (28px) with squish easing */}
        <span
          className={`absolute left-1 top-1 block h-8 w-8 transition-transform duration-[220ms] ease-squish ${
            on ? "translate-y-0" : "translate-y-[28px]"
          }`}
        >
          {/* knob sphere — squishes scaleY(0.85) mid-travel */}
          <span
            key={String(on)}
            className="flex h-8 w-8 items-center justify-center rounded-full shadow-clay"
            style={{
              background: "radial-gradient(circle at 35% 30%, #FFFFFF, #E8E5F4 70%)",
              animation: mountedRef.current
                ? "ks-squish 220ms var(--ease-squish)"
                : undefined,
            }}
          >
            <Power
              size={10}
              strokeWidth={3.5}
              className={on ? "text-good-deep" : "text-ink-faint"}
            />
          </span>
        </span>
      </button>
      <span className="text-[9px] font-semibold uppercase tracking-[0.08em] text-ink-faint">
        AUTO
      </span>
    </div>
  );
}
