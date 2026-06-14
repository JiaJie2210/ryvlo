"use client";

/**
 * SparklinePro — custom SVG (no chart lib, CLAUDE.md). A richer sparkline than
 * the bare one in Clay.tsx: a tone-tinted gradient area fill, a smooth rounded
 * stroke, an optional dashed baseline, and a glossy end-cap dot. No axes/grid.
 *
 * The line draws once on mount (stroke-dashoffset reveal, 700ms ease-out —
 * design 06 §5 #8); polling refreshes swap values silently.
 */

import { useEffect, useId, useRef, useState } from "react";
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

export interface SparklineProProps {
  data: number[];
  tone?: ClayTone;
  width?: number;
  height?: number;
  /** Draw a dashed baseline at the series minimum. */
  baseline?: boolean;
  ariaLabel?: string;
  className?: string;
}

export function SparklinePro({
  data,
  tone = "money",
  width = 140,
  height = 44,
  baseline = false,
  ariaLabel = "Trend",
  className,
}: SparklineProProps) {
  const gid = useId();
  const [drawn, setDrawn] = useState(false);
  const mounted = useRef(false);
  const lineRef = useRef<SVGPolylineElement>(null);
  const [len, setLen] = useState(0);

  useEffect(() => {
    if (lineRef.current) setLen(lineRef.current.getTotalLength());
  }, [data]);

  useEffect(() => {
    if (mounted.current) return;
    mounted.current = true;
    const id = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(id);
  }, []);

  if (data.length === 0) return null;

  const pad = 5;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const stepX = data.length > 1 ? (width - pad * 2) / (data.length - 1) : 0;
  const points = data.map((v, i) => {
    const x = pad + i * stepX;
    const y = pad + (1 - (v - min) / range) * (height - pad * 2);
    return [x, y] as const;
  });
  const polyline = points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `M ${points[0][0].toFixed(1)} ${(height - pad).toFixed(1)} L ${points
    .map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`)
    .join(" L ")} L ${points[points.length - 1][0].toFixed(1)} ${(height - pad).toFixed(1)} Z`;
  const [lastX, lastY] = points[points.length - 1];
  const baseY = pad + (height - pad * 2); // y at series minimum
  const color = VAR_COLOR[tone];

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={ariaLabel}
      className={className}
    >
      <defs>
        <linearGradient id={`spark-${gid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={0.22} />
          <stop offset="100%" stopColor={color} stopOpacity={0.02} />
        </linearGradient>
      </defs>

      {baseline && (
        <line
          x1={pad}
          x2={width - pad}
          y1={baseY}
          y2={baseY}
          stroke="var(--color-clay-3)"
          strokeWidth={1}
          strokeDasharray="3 3"
        />
      )}

      <path d={area} fill={`url(#spark-${gid})`} stroke="none" />
      <polyline
        ref={lineRef}
        points={polyline}
        fill="none"
        stroke={color}
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{
          strokeDasharray: len || undefined,
          strokeDashoffset: len ? (drawn ? 0 : len) : undefined,
          transition: "stroke-dashoffset 700ms ease-out",
        }}
      />
      {/* glossy end-cap dot */}
      <circle cx={lastX} cy={lastY} r={3} fill={color} />
      <circle cx={lastX - 0.8} cy={lastY - 0.9} r={1} fill="rgba(255,255,255,0.85)" />
    </svg>
  );
}
