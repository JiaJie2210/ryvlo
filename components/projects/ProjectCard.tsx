"use client";

import { useEffect, useRef, useState } from "react";
import { StickyNote } from "lucide-react";
import clsx from "clsx";
import { HealthDot } from "@/components/ui/Clay";
import { StageStepper } from "@/components/projects/StageStepper";
import {
  deadlineCountdown,
  vercelHealth,
  vercelHealthLabel,
  PROJECT_TYPE_LABEL,
  type ProjectRow,
} from "@/components/projects/projectStages";
import type { ProjectStatus } from "@/lib/db/types";

interface ProjectCardProps {
  project: ProjectRow;
  pending?: boolean;
  onAdvance: (id: string, status: ProjectStatus) => void;
}

const COUNTDOWN_STYLE: Record<"good" | "warn" | "bad", string> = {
  good: "bg-good-soft text-good-deep",
  warn: "bg-warn-soft text-warn-deep",
  bad: "bg-bad-soft text-bad-deep",
};

/** Two-letter initials for the client avatar squircle. */
function initials(name: string | null): string {
  if (!name) return "—";
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() ?? "").join("") || "—";
}

export function ProjectCard({ project, pending, onAdvance }: ProjectCardProps) {
  const [notesOpen, setNotesOpen] = useState(false);
  const notesRef = useRef<HTMLDivElement>(null);

  const countdown = deadlineCountdown(project.due_date, project.status);
  const health = project.vercel_project_id ? vercelHealth(project.vercel_state) : null;

  useEffect(() => {
    if (!notesOpen) return;
    const onDown = (e: MouseEvent) => {
      if (notesRef.current && !notesRef.current.contains(e.target as Node)) {
        setNotesOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setNotesOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [notesOpen]);

  return (
    <div
      ref={notesRef}
      className={clsx(
        "clay-card relative flex flex-col gap-4 p-5 sm:flex-row sm:items-center",
        // The stagger-up entrance leaves a lingering transform on each card, so
        // every card is its own stacking context. Raise the open card above the
        // ones below it, or its notes popover paints behind the next card.
        notesOpen ? "z-30" : "z-0",
        pending && "opacity-60 saturate-50",
      )}
    >
      {/* Avatar squircle + name/meta */}
      <div className="flex min-w-0 flex-1 items-center gap-4">
        <span
          aria-hidden
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[16px] bg-projects-soft font-display text-[15px] font-extrabold text-projects-deep"
        >
          {initials(project.client_name)}
        </span>
        <div className="min-w-0">
          <h2 className="truncate font-display text-[16px] font-bold text-ink">
            {project.name}
          </h2>
          <p className="truncate font-sans text-[12px] text-ink-soft">
            {project.client_name ?? "No client"}
            {project.type && (
              <>
                <span className="mx-1.5 text-ink-faint">·</span>
                {PROJECT_TYPE_LABEL[project.type]}
              </>
            )}
          </p>
        </div>
      </div>

      {/* Stepper */}
      <div className="shrink-0">
        <StageStepper
          status={project.status}
          onPick={(s) => onAdvance(project.id, s)}
          pending={pending}
        />
      </div>

      {/* Countdown + Vercel + notes */}
      <div className="flex shrink-0 items-center gap-3">
        {countdown && (
          <span
            className={clsx(
              "tnum inline-flex items-center rounded-full px-3 py-1 font-sans text-[12px] font-semibold",
              COUNTDOWN_STYLE[countdown.tone],
            )}
            title={project.due_date ? `Due ${new Date(project.due_date).toLocaleDateString()}` : undefined}
          >
            {countdown.label}
          </span>
        )}

        {health && (
          <HealthDot
            status={health}
            size={16}
            label={vercelHealthLabel(project.vercel_state)}
          />
        )}

        <button
          type="button"
          aria-label="Open notes"
          aria-expanded={notesOpen}
          onClick={() => setNotesOpen((v) => !v)}
          className={clsx(
            "clay-pressable inline-flex h-9 items-center gap-1.5 rounded-[16px] px-3 font-display text-[13px] font-extrabold transition-colors",
            project.notes
              ? "bg-projects-soft text-projects-deep"
              : "bg-clay-2 text-ink-soft hover:bg-clay-3",
          )}
        >
          <StickyNote size={15} strokeWidth={2.5} />
          Notes
        </button>
      </div>

      {/* Notes popover */}
      {notesOpen && (
        <div className="clay-float absolute inset-x-4 top-full z-20 mt-2 animate-fade-up p-4 sm:inset-x-auto sm:right-4 sm:w-[300px]">
          <p className="mb-1 font-display text-[13px] font-extrabold text-ink">Notes</p>
          {project.notes ? (
            <p className="whitespace-pre-wrap font-sans text-[13px] leading-relaxed text-ink-soft">
              {project.notes}
            </p>
          ) : (
            <p className="font-sans text-[13px] italic text-ink-faint">
              No notes yet for this project.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
