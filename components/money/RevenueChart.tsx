"use client";

import { useState } from "react";
import { ClayCard } from "@/components/ui/Clay";
import { formatMoney } from "@/components/money/format";
import type { RevenueWeek } from "@/components/money/data";

/**
 * 12-week revenue bar chart — custom SVG (no chart lib, CLAUDE.md). Bars are
 * rounded-full clay pills in money gold; hover lifts the bar 2px and shows a
 * tooltip chip. Design 06 §2.4.
 */
export function RevenueChart({ weeks, currency }: { weeks: RevenueWeek[]; currency: string }) {
  const [hover, setHover] = useState<number | null>(null);

  const W = 640;
  const H = 200;
  const padX = 12;
  const padTop = 16;
  const padBottom = 28;
  const max = Math.max(1, ...weeks.map((w) => w.cents));
  const n = weeks.length;
  const slot = (W - padX * 2) / n;
  const barW = Math.min(26, slot * 0.55);
  const plotH = H - padTop - padBottom;

  const total = weeks.reduce((s, w) => s + w.cents, 0);

  return (
    <ClayCard depth="raised" tint="money" title="Revenue — last 12 weeks">
      <div className="mb-2 flex items-baseline gap-2">
        <span className="tnum font-display text-[22px] font-black text-ink">
          {formatMoney(total, currency)}
        </span>
        <span className="font-sans text-[12px] text-ink-soft">collected over 12 weeks</span>
      </div>

      <div className="relative">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          width="100%"
          role="img"
          aria-label="Weekly revenue, last 12 weeks"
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
          {weeks.map((w, i) => {
            const cx = padX + slot * i + slot / 2;
            const h = max > 0 ? (w.cents / max) * plotH : 0;
            const barH = w.cents > 0 ? Math.max(h, barW) : 4; // never shorter than a pill cap
            const y = padTop + plotH - barH;
            const active = hover === i;
            return (
              <g
                key={w.weekStart}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover((cur) => (cur === i ? null : cur))}
                style={{ transition: "transform 150ms ease-out", transform: active ? "translateY(-2px)" : undefined }}
              >
                {/* clickable/hover hit area */}
                <rect x={cx - slot / 2} y={padTop} width={slot} height={plotH + padBottom} fill="transparent" />
                <rect
                  x={cx - barW / 2}
                  y={y}
                  width={barW}
                  height={barH}
                  rx={barW / 2}
                  fill={w.cents > 0 ? "var(--color-money)" : "var(--color-clay-3)"}
                  opacity={hover === null || active ? 1 : 0.65}
                  style={{ transition: "opacity 150ms ease-out" }}
                />
                {/* gloss cap */}
                {w.cents > 0 && (
                  <rect
                    x={cx - barW / 2 + 3}
                    y={y + 3}
                    width={barW - 6}
                    height={Math.min(8, barH - 6)}
                    rx={(barW - 6) / 2}
                    fill="rgba(255,255,255,0.45)"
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
                    {w.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>

        {/* tooltip chip */}
        {hover !== null && (
          <div
            className="pointer-events-none absolute -top-1 z-10 -translate-x-1/2 -translate-y-full rounded-[12px] clay-float px-3 py-1.5 text-center"
            style={{ left: `${((padX + slot * hover + slot / 2) / W) * 100}%` }}
          >
            <div className="tnum font-display text-[13px] font-extrabold text-ink">
              {formatMoney(weeks[hover].cents, currency)}
            </div>
            <div className="font-sans text-[10px] text-ink-soft">week of {weeks[hover].label}</div>
          </div>
        )}
      </div>
    </ClayCard>
  );
}
