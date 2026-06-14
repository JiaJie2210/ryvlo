"use client";

import { useEffect, useState } from "react";
import clsx from "clsx";

/**
 * Connector staleness badge — design 04 §3:
 *   fresh  → green
 *   amber  → now − last_success_at > 2×interval (or never synced)
 *   red    → > 6×interval, or consecutive_failures ≥ 3, or auth invalid
 *             (last_error surfaces in the tooltip)
 *   gray   → provider unconfigured
 */

export interface SyncBadgeProps {
  lastSuccessAt: string | null;
  intervalSeconds: number;
  failures: number;
  authStatus: "ok" | "invalid" | "unconfigured";
  /** Optional: shown in the tooltip when red. */
  lastError?: string | null;
  /** Optional source label prefix, e.g. "stripe". */
  label?: string;
  className?: string;
}

type Level = "fresh" | "amber" | "red" | "off";

const LEVEL_STYLE: Record<Level, string> = {
  fresh: "bg-good-soft text-good-deep",
  amber: "bg-warn-soft text-warn-deep",
  red: "bg-bad-soft text-bad-deep",
  off: "bg-clay-3 text-ink-soft",
};

const LEVEL_DOT: Record<Level, string> = {
  fresh: "bg-good",
  amber: "bg-warn",
  red: "bg-bad",
  off: "bg-ink-faint",
};

function relTime(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

export function SyncBadge({
  lastSuccessAt,
  intervalSeconds,
  failures,
  authStatus,
  lastError,
  label,
  className,
}: SyncBadgeProps) {
  // Clock lives client-side only to avoid SSR hydration mismatch.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  let level: Level;
  let text: string;

  if (authStatus === "unconfigured") {
    level = "off";
    text = "not set up";
  } else if (authStatus === "invalid") {
    level = "red";
    text = "auth error";
  } else if (failures >= 3) {
    level = "red";
    text = "failing";
  } else if (!lastSuccessAt) {
    level = "amber";
    text = "never synced";
  } else if (now === null) {
    level = "fresh";
    text = "—";
  } else {
    const age = now - Date.parse(lastSuccessAt);
    const interval = intervalSeconds * 1000;
    if (age > 6 * interval) {
      level = "red";
      text = `stale ${relTime(age)}`;
    } else if (age > 2 * interval) {
      level = "amber";
      text = `${relTime(age)} ago`;
    } else {
      level = "fresh";
      text = `${relTime(age)} ago`;
    }
  }

  const tooltip =
    level === "red" && lastError
      ? lastError
      : label
        ? `${label} · ${text}`
        : text;

  return (
    <span
      title={tooltip}
      className={clsx(
        "tnum inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-sans text-[11px] font-semibold",
        LEVEL_STYLE[level],
        className,
      )}
    >
      <span className={clsx("h-1.5 w-1.5 rounded-full", LEVEL_DOT[level])} />
      {label && <span>{label}</span>}
      <span>{text}</span>
    </span>
  );
}
