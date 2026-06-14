"use client";

import clsx from "clsx";
import {
  PROJECT_STAGES,
  PROJECT_STAGE_INDEX,
} from "@/components/projects/projectStages";
import type { ProjectStatus } from "@/lib/db/types";

interface StageStepperProps {
  status: ProjectStatus;
  /** Optional click-to-advance (PATCH handled by the parent). */
  onPick?: (status: ProjectStatus) => void;
  pending?: boolean;
}

/**
 * 5-dot delivery stepper (06 §2.4): dots joined by a 3px track. Done dots are
 * filled `projects`; the current dot is a 14px clay sphere with a pulse-ring;
 * future dots are empty wells. Dots are buttons when `onPick` is supplied.
 */
export function StageStepper({ status, onPick, pending }: StageStepperProps) {
  const currentIdx = PROJECT_STAGE_INDEX[status];

  return (
    <div className="flex flex-col items-center gap-1.5">
      <div
        className={clsx("flex items-center", pending && "opacity-60 saturate-50")}
        role="group"
        aria-label={`Stage: ${PROJECT_STAGES[currentIdx].label}`}
      >
      {PROJECT_STAGES.map((stage, i) => {
        const done = i < currentIdx;
        const current = i === currentIdx;
        const interactive = Boolean(onPick);

        const Dot = (
          <span className="relative flex h-3.5 w-3.5 items-center justify-center">
            {current && (
              <span
                className="absolute inset-0 rounded-full bg-projects"
                style={{ animation: "pulse-ring 1.4s ease-out infinite" }}
              />
            )}
            <span
              className={clsx(
                "relative rounded-full transition-colors",
                current
                  ? "h-3.5 w-3.5 shadow-clay"
                  : done
                    ? "h-2.5 w-2.5 bg-projects"
                    : "h-2.5 w-2.5 bg-clay-3 shadow-clay-well",
              )}
              style={
                current
                  ? {
                      background:
                        "radial-gradient(circle at 35% 30%, #B7D2FF, var(--color-projects) 75%)",
                    }
                  : undefined
              }
            />
          </span>
        );

        return (
          <div key={stage.key} className="flex items-center">
            {i > 0 && (
              <span
                className={clsx(
                  "h-[3px] w-6 rounded-full",
                  i <= currentIdx ? "bg-projects" : "bg-clay-3",
                )}
              />
            )}
            {interactive ? (
              <button
                type="button"
                aria-label={`Set stage to ${stage.label}`}
                aria-current={current ? "step" : undefined}
                title={stage.label}
                disabled={current}
                onClick={() => onPick?.(stage.key)}
                className={clsx(
                  "flex items-center justify-center rounded-full p-1 transition-transform",
                  !current && "clay-pressable hover:scale-110",
                )}
              >
                {Dot}
              </button>
            ) : (
              <span title={stage.label} className="p-1">
                {Dot}
              </span>
            )}
          </div>
        );
      })}
      </div>
      <span className="font-sans text-[11px] font-semibold text-projects-deep">
        {PROJECT_STAGES[currentIdx].label}
        {onPick && (
          <span className="ml-1 font-normal text-ink-faint">· tap a dot to change</span>
        )}
      </span>
    </div>
  );
}
