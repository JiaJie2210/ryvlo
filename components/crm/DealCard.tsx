"use client";

import { useEffect, useRef, useState } from "react";
import { Check, MoveRight } from "lucide-react";
import clsx from "clsx";
import { StatBubble } from "@/components/ui/Clay";
import {
  DEAL_STAGES,
  formatDealValue,
  lastTouchLabel,
  type DealCard as DealCardData,
} from "@/components/crm/dealStages";
import type { DealStage } from "@/lib/db/types";

interface DealCardProps {
  deal: DealCardData;
  /** true while a PATCH for this card is in flight (optimistic move). */
  pending?: boolean;
  onMove: (dealId: string, stage: DealStage) => void;
  /** Drag lifecycle (desktop HTML5 DnD). Absent → card is not draggable. */
  onDragStart?: (dealId: string) => void;
  onDragEnd?: () => void;
  /** true while this card is the one being dragged → clay lift + rotate. */
  dragging?: boolean;
}

/**
 * A pipeline deal card.
 *
 * Movement is dual-mode (06 §2.4):
 *  - Desktop: native HTML5 drag-drop — the card lifts to `clay-lifted`
 *    (float shadow + rotate-2 + scale) and drops into a column trough.
 *  - Touch / mobile: native DnD doesn't fire, so tapping the card opens the
 *    stage popover as a fallback (unchanged behaviour).
 */
export function DealCard({
  deal,
  pending,
  onMove,
  onDragStart,
  onDragEnd,
  dragging,
}: DealCardProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // Dismiss the popover on outside-click / Escape.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const draggable = Boolean(onDragStart);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        draggable={draggable}
        onDragStart={
          draggable
            ? (e) => {
                // Required for Firefox to start a drag; also lets us read it on drop.
                e.dataTransfer.setData("text/plain", deal.id);
                e.dataTransfer.effectAllowed = "move";
                onDragStart?.(deal.id);
              }
            : undefined
        }
        onDragEnd={draggable ? () => onDragEnd?.() : undefined}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className={clsx(
          "clay-card w-full rounded-[16px] p-4 text-left transition duration-200",
          "hover:-translate-y-0.5 hover:shadow-clay-float",
          draggable && "md:cursor-grab md:active:cursor-grabbing",
          dragging && "clay-lifted",
          pending && "opacity-60 saturate-50",
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <span className="font-display text-[15px] font-bold leading-tight text-ink">
            {deal.title}
          </span>
          <StatBubble tone="crm" value={formatDealValue(deal.value_cents, deal.currency)} />
        </div>

        {deal.client_name && (
          <p className="mt-1 font-sans text-[12px] font-semibold text-crm-deep">
            {deal.client_name}
          </p>
        )}

        {deal.next_step && (
          <p className="mt-2 line-clamp-2 font-sans text-[12px] text-ink-soft">
            {deal.next_step}
          </p>
        )}

        <p className="mt-2 font-sans text-[11px] text-ink-faint">
          last touch {lastTouchLabel(deal.last_touch)}
        </p>
      </button>

      {open && (
        <div
          role="menu"
          aria-label={`Move ${deal.title} to stage`}
          className="clay-float absolute left-2 right-2 top-2 z-20 animate-fade-up rounded-[20px] p-2"
        >
          <p className="px-2 pb-1 pt-1 font-sans text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-soft">
            Move to
          </p>
          {DEAL_STAGES.map((s) => {
            const current = s.key === deal.stage;
            return (
              <button
                key={s.key}
                type="button"
                role="menuitem"
                disabled={current}
                onClick={() => {
                  setOpen(false);
                  if (!current) onMove(deal.id, s.key);
                }}
                className={clsx(
                  "flex w-full items-center gap-2 rounded-[12px] px-3 py-2 font-sans text-[13px] font-semibold transition-colors",
                  current
                    ? "cursor-default bg-crm-soft text-crm-deep"
                    : "text-ink hover:bg-clay-2",
                )}
              >
                {current ? (
                  <Check size={15} strokeWidth={2.5} className="text-crm-deep" />
                ) : (
                  <MoveRight size={15} strokeWidth={2.5} className="text-ink-faint" />
                )}
                {s.label}
                {current && (
                  <span className="ml-auto font-sans text-[11px] text-crm-deep">here</span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
