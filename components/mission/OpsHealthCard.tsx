"use client";

/**
 * OPS HEALTH — Design 06 §2.2 (span 6). A grid of HealthDot chips, one per
 * connector, derived from /api/sync/status (sync_state rows). Staleness logic
 * mirrors components/ui/SyncBadge (design 04 §3): unconfigured → off, auth
 * invalid / ≥3 failures / >6×interval → bad, >2×interval or never → warn.
 */

import { useEffect, useState } from "react";
import { Activity } from "lucide-react";
import { ClayCard, HealthDot } from "@/components/ui/Clay";
import { EmptyState } from "@/components/ui/EmptyState";

interface SyncStateRow {
  source: string;
  enabled: 0 | 1;
  interval_seconds: number;
  last_success_at: string | null;
  consecutive_failures: number;
  auth_status: "ok" | "invalid" | "unconfigured";
  last_error: string | null;
}

type Level = "good" | "warn" | "bad" | "off";

function levelFor(s: SyncStateRow, now: number): { level: Level; note: string } {
  if (s.auth_status === "unconfigured") return { level: "off", note: "not set up" };
  if (s.auth_status === "invalid") return { level: "bad", note: "auth error" };
  if (s.consecutive_failures >= 3) return { level: "bad", note: "failing" };
  if (!s.last_success_at) return { level: "warn", note: "never synced" };
  const age = now - Date.parse(s.last_success_at);
  const interval = s.interval_seconds * 1000;
  if (age > 6 * interval) return { level: "bad", note: "stale" };
  if (age > 2 * interval) return { level: "warn", note: "lagging" };
  return { level: "good", note: "healthy" };
}

const LABEL: Record<string, string> = {
  stripe: "Stripe",
  calendly: "Calendly",
  vercel: "Vercel",
  sentry: "Sentry",
  make: "Make",
  supabase: "Supabase",
  gmail: "Gmail",
  apollo: "Apollo",
  cloudflare: "Cloudflare",
  posthog: "PostHog",
};

export function OpsHealthCard() {
  const [sources, setSources] = useState<SyncStateRow[] | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch("/api/sync/status", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { sources?: SyncStateRow[] } | null) => {
          if (alive && d?.sources) setSources(d.sources);
        })
        .catch(() => {});
    void load();
    const id = setInterval(() => {
      if (!document.hidden) void load();
    }, 30_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  const now = Date.now();
  // Sort failing-first so problems lead.
  const sorted = (sources ?? []).slice().sort((a, b) => {
    const order: Record<Level, number> = { bad: 0, warn: 1, off: 2, good: 3 };
    return order[levelFor(a, now).level] - order[levelFor(b, now).level];
  });

  return (
    <ClayCard tint="ops" icon={Activity} title="Ops health" className="h-full">
      {sources == null ? (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-10 rounded-[14px] bg-clay-2" />
          ))}
        </div>
      ) : sources.length === 0 ? (
        <EmptyState
          title="No connectors yet"
          description="Connect Make, Vercel, or Sentry in Settings to watch your ops here."
        />
      ) : (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {sorted.map((s) => {
            const { level, note } = levelFor(s, now);
            const dotStatus = level === "off" ? "warn" : level;
            const name = LABEL[s.source] ?? s.source;
            return (
              <div
                key={s.source}
                className="flex items-center gap-2.5 rounded-[14px] bg-bg-deep px-3 py-2 shadow-clay-well"
                title={s.last_error ?? `${name} · ${note}`}
              >
                {level === "off" ? (
                  <span
                    className="h-3 w-3 shrink-0 rounded-full bg-ink-faint ring-[1.5px] ring-white"
                    aria-label={`${name} not set up`}
                  />
                ) : (
                  <HealthDot
                    status={dotStatus as "good" | "warn" | "bad"}
                    label={`${name} ${note}`}
                  />
                )}
                <div className="flex min-w-0 flex-col leading-tight">
                  <span className="truncate font-display text-[13px] font-extrabold text-ink">
                    {name}
                  </span>
                  <span className="truncate font-sans text-[11px] text-ink-soft">{note}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </ClayCard>
  );
}
