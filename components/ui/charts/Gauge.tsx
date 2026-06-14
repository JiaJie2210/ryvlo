"use client";

/**
 * Gauge — custom SVG 270° open-bottom arc (no chart lib, CLAUDE.md). A clay
 * track with a rounded-cap value arc, big Nunito-900 center readout and a
 * caption. Distinct from the full-circle Donut: the open bottom reads as a
 * "dial", which suits aggregate health ("9/10 systems OK") and ratio readouts.
 *
 * Sweeps once on mount via stroke-dashoffset (700ms ease-out — design 06 §5 #8).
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

// 270° arc, open at the bottom (gap centered on 6 o'clock).
const R = 46;
const SWEEP = 270; // degrees the arc spans
const ARC_LEN = (SWEEP / 360) * (2 * Math.PI * R);
// start angle so the gap is centered at the bottom: begin at 135° past 12 o'clock
const START = 135;

/** Polar point on the gauge circle for a given degree (0 = top, clockwise). */
function pt(deg: number): [number, number] {
  const rad = ((deg - 90) * Math.PI) / 180;
  return [60 + R * Math.cos(rad), 60 + R * Math.sin(rad)];
}

export interface GaugeProps {
  /** 0..max. */
  value: number;
  max?: number;
  tone?: ClayTone;
  /** Big centered text (Nunito 900). Defaults to rounded `value`. */
  centerLabel?: string;
  /** Caption under the number. */
  caption?: string;
  size?: number;
  stroke?: number;
  className?: string;
}

export function Gauge({
  value,
  max = 100,
  tone = "good",
  centerLabel,
  caption,
  size = 150,
  stroke = 12,
  className,
}: GaugeProps) {
  const [frac, setFrac] = useState(0);
  useEffect(() => {
    const target = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
    const id = requestAnimationFrame(() => setFrac(target));
    return () => cancelAnimationFrame(id);
  }, [value, max]);

  const color = VAR_COLOR[tone];
  const [sx, sy] = pt(START);
  const [ex, ey] = pt(START + SWEEP);
  // full-track arc path (large-arc flag = 1 since sweep > 180°)
  const track = `M ${sx.toFixed(2)} ${sy.toFixed(2)} A ${R} ${R} 0 1 1 ${ex.toFixed(2)} ${ey.toFixed(2)}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      role="img"
      aria-label={`${centerLabel ?? Math.round(value)}${caption ? ` ${caption}` : ""}`}
      className={className}
    >
      {/* clay track */}
      <path
        d={track}
        fill="none"
        stroke="var(--color-clay-3)"
        strokeWidth={stroke}
        strokeLinecap="round"
      />
      {/* value arc — same path, dash-offset to reveal `frac` of it */}
      <path
        d={track}
        fill="none"
        stroke={color}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={ARC_LEN}
        strokeDashoffset={ARC_LEN * (1 - frac)}
        style={{ transition: "stroke-dashoffset 700ms ease-out" }}
      />
      <text
        x="60"
        y={caption ? 58 : 62}
        textAnchor="middle"
        dominantBaseline="central"
        fontFamily="var(--font-display)"
        fontWeight={900}
        fontSize={26}
        fill="var(--color-ink)"
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        {centerLabel ?? Math.round(value)}
      </text>
      {caption && (
        <text
          x="60"
          y={78}
          textAnchor="middle"
          dominantBaseline="central"
          fontFamily="var(--font-sans)"
          fontWeight={600}
          fontSize={10}
          letterSpacing="0.06em"
          fill="var(--color-ink-faint)"
          style={{ textTransform: "uppercase" } as React.CSSProperties}
        >
          {caption}
        </text>
      )}
    </svg>
  );
}
