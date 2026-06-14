"use client";

/**
 * Donut — custom SVG ring (no chart lib, CLAUDE.md). A value arc over a clay
 * track with rounded caps, a soft tinted glow, a big Nunito-900 center number
 * and an optional sublabel. Sweeps once on mount via stroke-dashoffset (700ms
 * ease-out — design 06 §5 #8); never re-animates on data refresh.
 *
 * Heavier and more "object-like" than the bare GaugeRing in Clay.tsx — meant
 * for the Money "collected vs invoiced" hero and similar single-ratio displays.
 */

import { useEffect, useState } from "react";
import type { ClayTone } from "@/components/ui/Clay";

const VAR_COLOR: Record<ClayTone, string> = {
  crm: "var(--color-crm)",
  projects: "var(--color-projects)",
  ops: "var(--color-ops)",
  money: "var(--color-money)",
  ryvlo: "var(--color-ryvlo-500)",
  good: "var(--color-good)",
  warn: "var(--color-warn)",
  bad: "var(--color-bad)",
};

const R = 46;
const C = 2 * Math.PI * R; // circumference

export interface DonutProps {
  /** 0..max. */
  value: number;
  max?: number;
  tone?: ClayTone;
  /** Big centered text (Nunito 900). Defaults to rounded percent of max. */
  centerLabel?: string;
  /** Small caption under the center number. */
  centerSub?: string;
  size?: number;
  /** Ring thickness. Default 13. */
  stroke?: number;
  className?: string;
}

export function Donut({
  value,
  max = 100,
  tone = "money",
  centerLabel,
  centerSub,
  size = 132,
  stroke = 13,
  className,
}: DonutProps) {
  const [frac, setFrac] = useState(0);
  useEffect(() => {
    const target = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
    const id = requestAnimationFrame(() => setFrac(target));
    return () => cancelAnimationFrame(id);
  }, [value, max]);

  const color = VAR_COLOR[tone];
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      role="img"
      aria-label={`${centerLabel ?? `${pct}%`}${centerSub ? ` ${centerSub}` : ""}`}
      className={className}
    >
      {/* soft tinted glow behind the arc */}
      <circle cx="60" cy="60" r={R} fill="none" stroke={color} strokeWidth={stroke + 6} opacity={0.1} />
      {/* clay track */}
      <circle
        cx="60"
        cy="60"
        r={R}
        fill="none"
        stroke="var(--color-clay-3)"
        strokeWidth={stroke}
      />
      {/* value arc */}
      <circle
        cx="60"
        cy="60"
        r={R}
        fill="none"
        stroke={color}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={C}
        strokeDashoffset={C * (1 - frac)}
        transform="rotate(-90 60 60)"
        style={{ transition: "stroke-dashoffset 700ms ease-out" }}
      />
      <text
        x="60"
        y={centerSub ? 56 : 60}
        textAnchor="middle"
        dominantBaseline="central"
        fontFamily="var(--font-display)"
        fontWeight={900}
        fontSize={26}
        fill="var(--color-ink)"
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        {centerLabel ?? `${pct}%`}
      </text>
      {centerSub && (
        <text
          x="60"
          y={76}
          textAnchor="middle"
          dominantBaseline="central"
          fontFamily="var(--font-sans)"
          fontWeight={600}
          fontSize={10}
          letterSpacing="0.06em"
          fill="var(--color-ink-faint)"
          style={{ textTransform: "uppercase" } as React.CSSProperties}
        >
          {centerSub}
        </text>
      )}
    </svg>
  );
}
