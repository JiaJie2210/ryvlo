"use client";

/**
 * Clay primitives — the entire UI composes these.
 * Design canon: docs/design/06-ui-clay-design.md §1 + §4 (values are final).
 */

import { useEffect, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import clsx from "clsx";

/* ============================== tones ============================== */

export type ModuleKey = "crm" | "projects" | "ops" | "money";
export type ClayTone = ModuleKey | "ryvlo" | "good" | "warn" | "bad";

const SOFT_BG: Record<ClayTone, string> = {
  crm: "bg-crm-soft",
  projects: "bg-projects-soft",
  ops: "bg-ops-soft",
  money: "bg-money-soft",
  ryvlo: "bg-ryvlo-soft",
  good: "bg-good-soft",
  warn: "bg-warn-soft",
  bad: "bg-bad-soft",
};

const DEEP_TEXT: Record<ClayTone, string> = {
  crm: "text-crm-deep",
  projects: "text-projects-deep",
  ops: "text-ops-deep",
  money: "text-money-deep",
  ryvlo: "text-ryvlo-600",
  good: "text-good-deep",
  warn: "text-warn-deep",
  bad: "text-bad-deep",
};

const FILL_BG: Record<ClayTone, string> = {
  crm: "bg-crm",
  projects: "bg-projects",
  ops: "bg-ops",
  money: "bg-money",
  ryvlo: "bg-ryvlo-500",
  good: "bg-good",
  warn: "bg-warn",
  bad: "bg-bad",
};

/** rgb triplets for accent-derived button shadows */
const ACCENT_RGB: Record<ClayTone, string> = {
  crm: "255, 122, 104",
  projects: "91, 157, 255",
  ops: "43, 197, 180",
  money: "255, 185, 74",
  ryvlo: "124, 92, 255",
  good: "62, 201, 126",
  warn: "255, 176, 32",
  bad: "244, 86, 78",
};

/** CSS-var color strings for SVG strokes/fills */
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

/* ============================== ClayCard ============================== */

export interface ClayCardProps {
  depth?: "raised" | "float" | "well";
  /** Module tint → 44px icon squircle (`bg-{tint}-soft` + `text-{tint}-deep`). */
  tint?: ModuleKey | "ryvlo";
  icon?: LucideIcon;
  title?: string;
  /** Optional 3px top-edge accent pill in the tint color. */
  accent?: boolean;
  /** Clickable cards (and only those) get the 2px hover lift. */
  clickable?: boolean;
  onClick?: () => void;
  className?: string;
  children?: React.ReactNode;
}

export function ClayCard({
  depth = "raised",
  tint,
  icon: Icon,
  title,
  accent = false,
  clickable = false,
  onClick,
  className,
  children,
}: ClayCardProps) {
  const depthClass =
    depth === "float" ? "clay-float p-6" : depth === "well" ? "clay-well p-5" : "clay-card p-5";

  return (
    <div
      onClick={onClick}
      className={clsx(
        "relative",
        depthClass,
        clickable &&
          "cursor-pointer transition duration-200 hover:-translate-y-0.5 hover:shadow-clay-float",
        className,
      )}
    >
      {accent && tint && (
        <span
          className={clsx(
            "absolute left-1/2 top-0 h-[3px] w-16 -translate-x-1/2 rounded-b-full",
            FILL_BG[tint],
          )}
        />
      )}
      {(Icon || title) && (
        <div className="mb-4 flex items-center gap-3">
          {Icon && tint && (
            <span
              className={clsx(
                "flex h-11 w-11 items-center justify-center rounded-[14px]",
                SOFT_BG[tint],
              )}
            >
              <Icon size={22} strokeWidth={2.25} className={DEEP_TEXT[tint]} />
            </span>
          )}
          {title && (
            <h3 className="font-display text-[17px] font-extrabold text-ink">{title}</h3>
          )}
        </div>
      )}
      {children}
    </div>
  );
}

/* ============================== ClayButton ============================== */

export interface ClayButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "ghost" | "danger";
  size?: "md" | "sm"; // 44px / 36px
  /** Module accent for primary buttons (ignored by ghost/danger). */
  tone?: ClayTone;
}

export function ClayButton({
  variant = "primary",
  size = "md",
  tone = "ryvlo",
  className,
  children,
  style,
  ...props
}: ClayButtonProps) {
  const accent: ClayTone = variant === "danger" ? "bad" : tone;
  const filled = variant === "primary" || variant === "danger";

  return (
    <button
      type="button"
      className={clsx(
        "clay-pressable inline-flex items-center justify-center gap-2 rounded-[16px] font-display text-[14px] font-extrabold",
        size === "md" ? "h-11 px-5" : "h-9 px-4",
        filled ? clsx(FILL_BG[accent], "text-white") : "bg-clay-2 text-ink hover:bg-clay-3",
        "disabled:pointer-events-none disabled:opacity-50 disabled:saturate-50",
        className,
      )}
      style={
        filled
          ? {
              boxShadow: `0 6px 14px rgba(${ACCENT_RGB[accent]}, 0.35), inset 0 2px 3px rgba(255, 255, 255, 0.45), inset 0 -3px 5px rgba(0, 0, 0, 0.12)`,
              ...style,
            }
          : style
      }
      {...props}
    >
      {children}
    </button>
  );
}

/* ============================== ClayToggle ============================== */

export interface ClayToggleProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  /** Accessible name when the visible label is rendered separately by the caller. */
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
}

export function ClayToggle({ checked, onChange, label, ariaLabel, disabled, className }: ClayToggleProps) {
  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
  }, []);

  return (
    <label className={clsx("flex items-center justify-between gap-3", className)}>
      <style>{`@keyframes clay-knob-x{0%{transform:scaleX(1)}50%{transform:scaleX(1.15)}100%{transform:scaleX(1)}}`}</style>
      {label && <span className="font-sans text-[14px] text-ink">{label}</span>}
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label ?? ariaLabel}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={clsx(
          "relative h-[30px] w-[52px] rounded-full shadow-clay-well transition-colors duration-300",
          checked ? "bg-good-soft" : "bg-clay-3",
          disabled && "pointer-events-none opacity-50 saturate-50",
        )}
      >
        {/* knob travels 22px with squish easing */}
        <span
          className={clsx(
            "absolute left-[3px] top-[3px] block h-6 w-6 transition-transform duration-200 ease-squish",
            checked ? "translate-x-[22px]" : "translate-x-0",
          )}
        >
          <span
            key={String(checked)}
            className="block h-6 w-6 rounded-full shadow-clay"
            style={{
              background: "radial-gradient(circle at 35% 30%, #FFFFFF, #E8E5F4 70%)",
              animation: mountedRef.current
                ? "clay-knob-x 200ms var(--ease-squish)"
                : undefined,
            }}
          />
        </span>
      </button>
    </label>
  );
}

/* ============================== ClayInput ============================== */

export type ClayInputProps = React.InputHTMLAttributes<HTMLInputElement>;

/** Inputs are always wells — you press INTO clay to type. */
export function ClayInput({ className, ...props }: ClayInputProps) {
  return (
    <input
      className={clsx(
        "h-11 w-full rounded-[16px] bg-bg-deep px-4 font-sans text-[14px] text-ink shadow-clay-well",
        "placeholder:text-ink-faint focus:outline-none focus:ring-[3px] focus:ring-ryvlo-500/35",
        className,
      )}
      {...props}
    />
  );
}

/* ============================== StatBubble ============================== */

function useCountUp(target: number | null): {
  ref: React.RefObject<HTMLSpanElement | null>;
  value: number;
} {
  const ref = useRef<HTMLSpanElement>(null);
  const [value, setValue] = useState(0);
  const startedRef = useRef(false);

  useEffect(() => {
    if (target === null) return;
    const el = ref.current;
    if (!el) return;
    const start = () => {
      if (startedRef.current) return;
      startedRef.current = true;
      const t0 = performance.now();
      const tick = (t: number) => {
        const p = Math.min(1, (t - t0) / 600);
        const eased = 1 - Math.pow(1 - p, 3); // ease-out cubic
        setValue(target * eased);
        if (p < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    };
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        start();
        io.disconnect();
      }
    });
    io.observe(el);
    return () => io.disconnect();
  }, [target]);

  return { ref, value };
}

function formatStat(n: number, decimals: number): string {
  return n.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export interface StatBubbleProps {
  value: number | string;
  tone?: ClayTone;
  delta?: "up" | "down";
  /** Hero variant: 34px Nunito 900 number + 11px label, count-up on mount. */
  hero?: boolean;
  label?: string;
  prefix?: string;
  suffix?: string;
  className?: string;
}

export function StatBubble({
  value,
  tone = "ryvlo",
  delta,
  hero = false,
  label,
  prefix = "",
  suffix = "",
  className,
}: StatBubbleProps) {
  const numeric = typeof value === "number" ? value : null;
  const { ref, value: animated } = useCountUp(hero ? numeric : null);

  if (hero) {
    const decimals =
      numeric !== null && !Number.isInteger(numeric) ? 2 : 0;
    const display =
      numeric !== null ? formatStat(animated, decimals) : String(value);
    return (
      <div className={clsx("flex flex-col", className)}>
        <span
          ref={ref}
          className="tnum font-display text-[34px] font-black leading-tight text-ink"
        >
          {prefix}
          {display}
          {suffix}
        </span>
        {label && (
          <span className="font-sans text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-soft">
            {label}
          </span>
        )}
      </div>
    );
  }

  return (
    <span
      className={clsx(
        "tnum inline-flex items-center gap-1 rounded-full px-3 py-1 font-display text-[13px] font-extrabold",
        SOFT_BG[tone],
        DEEP_TEXT[tone],
        className,
      )}
    >
      {delta === "up" && <span aria-label="up">▲</span>}
      {delta === "down" && <span aria-label="down">▼</span>}
      {prefix}
      {typeof value === "number" ? formatStat(value, Number.isInteger(value) ? 0 : 2) : value}
      {suffix}
    </span>
  );
}

/* ============================== HealthDot ============================== */

export interface HealthDotProps {
  status: "good" | "warn" | "bad";
  size?: 12 | 16;
  /** Required — never color alone. Rendered as tooltip + aria-label. */
  label: string;
  /** Defaults to pulsing when status is "bad". */
  pulse?: boolean;
  className?: string;
}

export function HealthDot({ status, size = 12, label, pulse, className }: HealthDotProps) {
  const shouldPulse = pulse ?? status === "bad";
  const px = size === 16 ? "h-4 w-4" : "h-3 w-3";

  return (
    <span
      role="status"
      aria-label={label}
      title={label}
      className={clsx("relative inline-flex shrink-0", px, className)}
    >
      {shouldPulse && (
        <span
          className="absolute inset-0 rounded-full"
          style={{
            background: VAR_COLOR[status],
            animation: "pulse-ring 1.2s ease-out infinite",
          }}
        />
      )}
      <span
        className="relative h-full w-full rounded-full ring-[1.5px] ring-white"
        style={{
          background: VAR_COLOR[status],
          boxShadow: "inset 0 1px 1px rgba(255, 255, 255, 0.6)",
        }}
      />
    </span>
  );
}

/* ============================== GaugeRing ============================== */

const GAUGE_R = 44;
const GAUGE_C = 2 * Math.PI * GAUGE_R; // ≈ 276.46

export interface GaugeRingProps {
  /** 0..max */
  value: number;
  max?: number;
  tone?: ClayTone;
  /** Centered number; defaults to rounded `value`. */
  display?: string;
  size?: number;
  className?: string;
}

export function GaugeRing({
  value,
  max = 100,
  tone = "good",
  display,
  size = 110,
  className,
}: GaugeRingProps) {
  // Animate once on mount: start at 0, transition stroke-dashoffset 700ms.
  const [frac, setFrac] = useState(0);
  useEffect(() => {
    const target = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
    const id = requestAnimationFrame(() => setFrac(target));
    return () => cancelAnimationFrame(id);
  }, [value, max]);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 104 104"
      role="img"
      aria-label={`${display ?? Math.round(value)} of ${max}`}
      className={className}
    >
      <circle
        cx="52"
        cy="52"
        r={GAUGE_R}
        fill="none"
        stroke="var(--color-clay-3)"
        strokeWidth="12"
      />
      <circle
        cx="52"
        cy="52"
        r={GAUGE_R}
        fill="none"
        stroke={VAR_COLOR[tone]}
        strokeWidth="12"
        strokeLinecap="round"
        strokeDasharray={GAUGE_C}
        strokeDashoffset={GAUGE_C * (1 - frac)}
        transform="rotate(-90 52 52)"
        style={{ transition: "stroke-dashoffset 700ms ease-out" }}
      />
      <text
        x="52"
        y="52"
        textAnchor="middle"
        dominantBaseline="central"
        fontFamily="var(--font-display)"
        fontWeight={900}
        fontSize={22}
        fill="var(--color-ink)"
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        {display ?? Math.round(value)}
      </text>
    </svg>
  );
}

/* ============================== Sparkline ============================== */

export interface SparklineProps {
  data: number[];
  tone?: ClayTone;
  width?: number;
  height?: number;
  className?: string;
}

export function Sparkline({
  data,
  tone = "ryvlo",
  width = 120,
  height = 36,
  className,
}: SparklineProps) {
  if (data.length === 0) return null;

  const pad = 4;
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
  const area = `M ${points[0][0].toFixed(1)} ${(height - pad).toFixed(1)} L ${polyline
    .split(" ")
    .join(" L ")} L ${points[points.length - 1][0].toFixed(1)} ${(height - pad).toFixed(1)} Z`;
  const [lastX, lastY] = points[points.length - 1];
  const color = VAR_COLOR[tone];

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="trend sparkline"
      className={className}
    >
      <path d={area} fill={color} fillOpacity={0.12} stroke="none" />
      <polyline
        points={polyline}
        fill="none"
        stroke={color}
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* last point: 5px glossy dot */}
      <circle cx={lastX} cy={lastY} r={2.5} fill={color} />
      <circle cx={lastX - 0.7} cy={lastY - 0.8} r={0.8} fill="rgba(255,255,255,0.85)" />
    </svg>
  );
}
