"use client";

import clsx from "clsx";
import { CreditCard, CalendarClock, Triangle, Bug, type LucideIcon } from "lucide-react";
import { ClayCard, HealthDot } from "@/components/ui/Clay";
import { SyncBadge } from "@/components/ui/SyncBadge";
import { SyncNowButton } from "@/components/ops/SyncNowButton";
import type { ServiceTileData, OpsService } from "@/components/ops/data";

const SERVICE_ICON: Record<OpsService, LucideIcon> = {
  stripe: CreditCard,
  calendly: CalendarClock,
  vercel: Triangle,
  sentry: Bug,
};

const HEALTH_LABEL: Record<ServiceTileData["health"], string> = {
  good: "Healthy",
  warn: "Degraded",
  bad: "Needs attention",
};

function lastSync(state: ServiceTileData["state"]): string {
  if (!state?.last_success_at) return "never synced";
  const ms = Date.now() - Date.parse(state.last_success_at);
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `synced ${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `synced ${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `synced ${h}h ago`;
  return `synced ${Math.floor(h / 24)}d ago`;
}

export function ServiceTile({ tile }: { tile: ServiceTileData }) {
  const Icon = SERVICE_ICON[tile.source];
  const failing = tile.health === "bad";

  return (
    <ClayCard
      depth="raised"
      className={clsx(
        "flex flex-col gap-3",
        failing && "ring-2 ring-bad/40",
      )}
    >
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-clay-2">
            <Icon size={22} strokeWidth={2.25} className="text-ink-soft" />
          </span>
          <div className="flex flex-col">
            <h3 className="font-display text-[16px] font-extrabold text-ink">{tile.label}</h3>
            <span className="font-sans text-[12px] text-ink-soft">{tile.statusLine}</span>
          </div>
        </div>
        <HealthDot
          status={tile.health}
          size={16}
          label={`${tile.label}: ${HEALTH_LABEL[tile.health]}`}
        />
      </div>

      <div className="flex items-center justify-between gap-2">
        {tile.state ? (
          <SyncBadge
            lastSuccessAt={tile.state.last_success_at}
            intervalSeconds={tile.state.interval_seconds}
            failures={tile.state.consecutive_failures}
            authStatus={tile.state.auth_status}
            lastError={tile.state.last_error}
          />
        ) : (
          <span className="tnum inline-flex items-center gap-1.5 rounded-full bg-clay-3 px-2.5 py-0.5 font-sans text-[11px] font-semibold text-ink-soft">
            <span className="h-1.5 w-1.5 rounded-full bg-ink-faint" />
            not set up
          </span>
        )}
        <span className="font-sans text-[11px] text-ink-faint">{lastSync(tile.state)}</span>
      </div>

      <SyncNowButton source={tile.source} />
    </ClayCard>
  );
}
