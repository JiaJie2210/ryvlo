"use client";

// One provider connection card. Shared by Setup (full) and Settings →
// Connections (compact). Flow: paste token → Test → POST /api/settings/secrets
// {provider,token} (saves + verifies) → POST /api/sync/run {source} (first
// pull) → flip the HealthDot and show found-counts. The token never round-trips
// back: status comes from secretsStatus()/syncStates() server-side, last4 only.

import { useState } from "react";
import { ExternalLink, Check } from "lucide-react";
import { ClayCard, ClayButton, ClayInput, HealthDot } from "@/components/ui/Clay";
import { SyncBadge } from "@/components/ui/SyncBadge";
import type { ProviderSpec, SecretStatusRow, SyncStateRow } from "./providers";

interface SecretsResponse {
  ok?: boolean;
  error?: string;
  meta?: Record<string, unknown>;
}

interface SyncRunResponse {
  ok?: boolean;
  error?: string;
  sources?: Array<{
    source: string;
    upserts?: number;
    counts?: Record<string, number>;
  }>;
}

export interface ProviderCardProps {
  spec: ProviderSpec;
  status?: SecretStatusRow;
  sync?: SyncStateRow;
  /** compact = Settings → Connections (no blurb, tighter); else Setup. */
  compact?: boolean;
  /** Bubble a successful connect up so Setup can unlock seed import / finish. */
  onConnected?: () => void;
}

function describeCounts(res: SyncRunResponse, source: string): string | null {
  const row = res.sources?.find((s) => s.source === source);
  if (!row) return null;
  if (row.counts) {
    const parts = Object.entries(row.counts)
      .filter(([, n]) => n > 0)
      .map(([k, n]) => `${n} ${k}`);
    if (parts.length) return `Found ${parts.join(", ")}.`;
  }
  if (typeof row.upserts === "number") return `Synced ${row.upserts} records.`;
  return "Synced.";
}

export function ProviderCard({ spec, status, sync, compact, onConnected }: ProviderCardProps) {
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  const configured = Boolean(status?.configured);
  const verified = status?.status === "ok" && Boolean(status?.last_verified_at);
  const authInvalid = sync?.auth_status === "invalid" || status?.status === "invalid";

  const dot: "good" | "warn" | "bad" = authInvalid
    ? "bad"
    : verified
      ? "good"
      : "warn";
  const dotLabel = authInvalid
    ? `${spec.label}: token invalid`
    : verified
      ? `${spec.label}: connected`
      : configured
        ? `${spec.label}: not verified`
        : `${spec.label}: not connected`;

  async function test() {
    if (!token.trim() || busy) return;
    setBusy(true);
    setResult(null);
    try {
      const saveRes = await fetch("/api/settings/secrets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: spec.provider, token: token.trim() }),
      });
      const saveBody = (await saveRes.json().catch(() => ({}))) as SecretsResponse;
      if (!saveRes.ok || saveBody.ok === false) {
        setResult({ ok: false, message: saveBody.error || "Token rejected — double-check and retry." });
        return;
      }

      // First pull so the card shows real found-counts.
      let countMsg: string | null = null;
      try {
        const syncRes = await fetch("/api/sync/run", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ source: spec.source }),
        });
        const syncBody = (await syncRes.json().catch(() => ({}))) as SyncRunResponse;
        if (syncRes.ok) countMsg = describeCounts(syncBody, spec.source);
      } catch {
        /* sync failure is non-fatal here — the token still verified */
      }

      setToken("");
      setResult({ ok: true, message: countMsg ?? "Connected." });
      onConnected?.();
    } catch (e) {
      setResult({ ok: false, message: e instanceof Error ? e.message : "Network error." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <ClayCard tint={spec.tint} title={spec.label} className={compact ? "" : "animate-fade-up"}>
      <div className="flex items-start justify-between gap-3 -mt-1">
        <div className="flex items-center gap-2">
          <HealthDot status={dot} label={dotLabel} size={compact ? 12 : 16} />
          {configured && status?.last4 && (
            <span className="font-sans text-[12px] text-ink-faint tnum">
              ••••{status.last4}
            </span>
          )}
          {sync && configured && (
            <SyncBadge
              lastSuccessAt={sync.last_success_at}
              intervalSeconds={sync.interval_seconds}
              failures={sync.consecutive_failures}
              authStatus={sync.auth_status}
              lastError={sync.last_error}
            />
          )}
        </div>
        <a
          href={spec.tokenUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 font-sans text-[12px] font-semibold text-ryvlo-600 hover:underline"
        >
          Get token <ExternalLink size={13} strokeWidth={2.5} />
        </a>
      </div>

      {!compact && (
        <p className="mt-3 font-sans text-[13px] text-ink-soft">{spec.blurb}</p>
      )}

      <div className="mt-4 flex flex-col gap-2">
        <div className="flex gap-2">
          <ClayInput
            type="password"
            value={token}
            placeholder={configured ? "Paste a new token to re-connect" : spec.placeholder}
            onChange={(e) => setToken(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void test();
            }}
            autoComplete="off"
          />
          <ClayButton
            tone={spec.tint}
            onClick={test}
            disabled={busy || !token.trim()}
            className="shrink-0"
          >
            {busy ? "Testing…" : configured ? "Re-test" : "Test"}
          </ClayButton>
        </div>
        <p className="font-sans text-[11px] text-ink-faint">{spec.tokenHint}</p>
      </div>

      {result && (
        <div
          className={
            "mt-3 flex items-center gap-2 rounded-[14px] px-3 py-2 font-sans text-[13px] " +
            (result.ok ? "bg-good-soft text-good-deep" : "bg-bad-soft text-bad-deep")
          }
        >
          {result.ok && <Check size={15} strokeWidth={2.75} />}
          <span>{result.message}</span>
        </div>
      )}
    </ClayCard>
  );
}
