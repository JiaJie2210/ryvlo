"use client";

// A clay-well number stepper (design 06 §2.5: "max 20/day, with a clay-well
// number stepper"). −/value/+ in a pressed well; clamps to [min,max]; commits
// on every change via onChange.

import { Minus, Plus } from "lucide-react";

export function Stepper({
  value,
  onChange,
  min = 0,
  max = 100000,
  step = 1,
  suffix,
  disabled,
}: {
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  disabled?: boolean;
}) {
  const clamp = (n: number) => Math.min(max, Math.max(min, n));

  return (
    <div
      className={
        "inline-flex items-center gap-1 rounded-[16px] bg-bg-deep p-1 shadow-clay-well" +
        (disabled ? " pointer-events-none opacity-50 saturate-50" : "")
      }
    >
      <button
        type="button"
        aria-label="decrease"
        onClick={() => onChange(clamp(value - step))}
        className="clay-pressable flex h-8 w-8 items-center justify-center rounded-[12px] bg-clay-2 text-ink hover:bg-clay-3"
      >
        <Minus size={15} strokeWidth={2.75} />
      </button>
      <span className="tnum min-w-[3ch] px-1 text-center font-display text-[14px] font-extrabold text-ink">
        {value}
        {suffix && <span className="ml-0.5 font-sans text-[11px] text-ink-soft">{suffix}</span>}
      </span>
      <button
        type="button"
        aria-label="increase"
        onClick={() => onChange(clamp(value + step))}
        className="clay-pressable flex h-8 w-8 items-center justify-center rounded-[12px] bg-clay-2 text-ink hover:bg-clay-3"
      >
        <Plus size={15} strokeWidth={2.75} />
      </button>
    </div>
  );
}
