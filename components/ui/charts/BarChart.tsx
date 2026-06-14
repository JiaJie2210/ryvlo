"use client";

/**
 * BarChart — custom SVG, clay aesthetic (no chart lib, CLAUDE.md).
 *
 * Aligned vertical bars with softly rounded corners (not pills) sitting flush on
 * the baseline; hover lifts the bar 2px and surfaces a floating tooltip chip.
 * Bars grow once on mount (height eases 0 → value, plain ease-out, never on
 * data refresh — design 06 §5 #8). Heights are proportional to value.
 *
 * Module-agnostic: pass a `tone` (defaults to money gold) and a value formatter.
 */

import { useEffect, useRef, useState } from "react";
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

export interface BarDatum {
  /** Stable key for React + the axis identity. */
  key: string;
  value: number;
  /** Short x-axis label (e.g. "Jun 9"). */
  label: string;
}

export interface BarChartProps {
  data: BarDatum[];
  tone?: ClayTone;
  /** Chart height in px (svg viewBox height). Default 200. */
  height?: number;
  /** Formats a value for the tooltip (e.g. money). Defaults to toLocaleString. */
  formatValue?: (v: number) => string;
  /** Accessible chart summary. */
  ariaLabel?: string;
  className?: string;
}

export function BarChart({
  data,
  tone = "money",
  height = 200,
  formatValue = (v) => v.toLocaleString("en-US"),
  ariaLabel = "Bar chart",
  className,
}: BarChartProps) {
  const [hover, setHover] = useState<number | null>(null);
  // Grow once on mount: bars start collapsed, transition to full height.
  const [grown, setGrown] = useState(false);
  const mounted = useRef(false);
  useEffect(() => {
    if (mounted.current) return;
    mounted.current = true;
    const id = requestAnimationFrame(() => setGrown(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const W = 640;
  const H = height;
  const padX = 12;
  const padTop = 16;
  const padBottom = 28;
  const n = Math.max(1, data.length);
  const max = Math.max(1, ...data.map((d) => d.value));
  const slot = (W - padX * 2) / n;
  const barW = Math.min(30, slot * 0.6);
  const plotH = H - padTop - padBottom;
  const color = VAR_COLOR[tone];

  return (
    <div className={`relative ${className ?? ""}`}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        role="img"
        aria-label={ariaLabel}
        className="overflow-visible"
      >
        {/* baseline */}
        <line
          x1={padX}
          x2={W - padX}
          y1={padTop + plotH}
          y2={padTop + plotH}
          stroke="var(--color-clay-3)"
          strokeWidth={2}
          strokeLinecap="round"
        />
        {data.map((d, i) => {
          const cx = padX + slot * i + slot / 2;
          const full = max > 0 ? (d.value / max) * plotH : 0;
          // proportional to value, with a small floor so nonzero weeks stay visible
          const barH = d.value > 0 ? Math.max(full, 4) : 2;
          const drawn = grown ? barH : 0;
          const y = padTop + plotH - drawn;
          const active = hover === i;
          return (
            <g
              key={d.key}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover((cur) => (cur === i ? null : cur))}
              style={{
                transition: "transform 150ms ease-out",
                transform: active ? "translateY(-2px)" : undefined,
              }}
            >
              {/* hover hit area spanning the full slot height */}
              <rect
                x={cx - slot / 2}
                y={padTop}
                width={slot}
                height={plotH + padBottom}
                fill="transparent"
              />
              <rect
                x={cx - barW / 2}
                y={y}
                width={barW}
                height={drawn}
                rx={4}
                fill={d.value > 0 ? color : "var(--color-clay-3)"}
                opacity={hover === null || active ? 1 : 0.6}
                style={{
                  transition: "height 600ms ease-out, y 600ms ease-out, opacity 150ms ease-out",
                }}
              />
              {/* subtle top highlight — studio light from above, kept rectangular */}
              {d.value > 0 && grown && drawn > 14 && (
                <rect
                  x={cx - barW / 2 + 4}
                  y={y + 4}
                  width={barW - 8}
                  height={4}
                  rx={2}
                  fill="rgba(255,255,255,0.4)"
                />
              )}
              {/* x label every other bar to avoid crowding */}
              {i % 2 === 0 && (
                <text
                  x={cx}
                  y={H - 8}
                  textAnchor="middle"
                  fontFamily="var(--font-sans)"
                  fontSize={10}
                  fill="var(--color-ink-faint)"
                >
                  {d.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {/* tooltip chip */}
      {hover !== null && (
        <div
          className="clay-float pointer-events-none absolute -top-1 z-10 -translate-x-1/2 -translate-y-full rounded-[12px] px-3 py-1.5 text-center"
          style={{ left: `${((padX + slot * hover + slot / 2) / W) * 100}%` }}
        >
          <div className="tnum font-display text-[13px] font-extrabold text-ink">
            {formatValue(data[hover].value)}
          </div>
          <div className="font-sans text-[10px] text-ink-soft">{data[hover].label}</div>
        </div>
      )}
    </div>
  );
}
