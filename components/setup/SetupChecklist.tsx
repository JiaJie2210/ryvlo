"use client";

// The full-screen Setup checklist (08 #1). Orchestrates the cards and the
// finish step. Status/sync come pre-read server-side (no token ever reaches the
// client); on each successful connect we router.refresh() to re-pull, and track
// a local "just connected" set so seed-import / finish unlock instantly.

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ArrowRight } from "lucide-react";
import { Ryvlo } from "@/components/mascot/Ryvlo";
import { ClayButton } from "@/components/ui/Clay";
import { BrainCard } from "./BrainCard";
import { ProviderCard } from "./ProviderCard";
import { GmailCard } from "./GmailCard";
import { SeedImportCard } from "./SeedImportCard";
import { PROVIDERS, type SecretStatusRow, type SyncStateRow } from "./providers";

export interface SetupChecklistProps {
  secrets: SecretStatusRow[];
  syncStates: SyncStateRow[];
}

export function SetupChecklist({ secrets, syncStates }: SetupChecklistProps) {
  const router = useRouter();
  const [finishing, setFinishing] = useState(false);
  // Providers connected this session (instant unlock without a refresh race).
  const [justConnected, setJustConnected] = useState<Set<string>>(new Set());

  const secretByProvider = useMemo(() => {
    const m = new Map<string, SecretStatusRow>();
    for (const s of secrets) m.set(s.provider, s);
    return m;
  }, [secrets]);

  const syncBySource = useMemo(() => {
    const m = new Map<string, SyncStateRow>();
    for (const s of syncStates) m.set(s.source, s);
    return m;
  }, [syncStates]);

  function isVerified(provider: string): boolean {
    if (justConnected.has(provider)) return true;
    const s = secretByProvider.get(provider);
    return s?.status === "ok" && Boolean(s?.last_verified_at);
  }

  function onConnected(provider: string) {
    setJustConnected((prev) => new Set(prev).add(provider));
    router.refresh();
  }

  const seedReady = isVerified("stripe") || isVerified("calendly");

  async function finish() {
    if (finishing) return;
    setFinishing(true);
    try {
      await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: "onboarding_complete", value: "1" }),
      });
      router.push("/");
      router.refresh();
    } catch {
      setFinishing(false);
    }
  }

  return (
    <div className="mx-auto max-w-[640px] py-10">
      {/* Header */}
      <div className="mb-8 flex flex-col items-center gap-4 text-center">
        <Ryvlo state="idle" size={96} />
        <div className="flex flex-col gap-1.5">
          <h1 className="font-display text-[28px] font-black tracking-tight text-ink">
            Let&apos;s wake Ryvlo up
          </h1>
          <p className="max-w-[420px] font-sans text-[14px] text-ink-soft">
            Connect a few accounts and Ryvlo can watch your agency for you. Every
            step is optional — skip anything and come back from Settings later.
          </p>
        </div>
      </div>

      {/* Cards */}
      <div className="flex flex-col gap-4">
        <BrainCard onConnected={() => onConnected("brain")} />

        {PROVIDERS.map((spec) => (
          <ProviderCard
            key={spec.provider}
            spec={spec}
            status={secretByProvider.get(spec.provider)}
            sync={syncBySource.get(spec.source)}
            onConnected={() => onConnected(spec.provider)}
          />
        ))}

        <GmailCard />

        <SeedImportCard ready={seedReady} />
      </div>

      {/* Finish */}
      <div className="mt-8 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={finish}
          className="font-sans text-[13px] font-semibold text-ink-soft hover:text-ink"
        >
          Skip for now
        </button>
        <ClayButton tone="ryvlo" onClick={finish} disabled={finishing}>
          {finishing ? (
            "Finishing…"
          ) : (
            <>
              <Check size={16} strokeWidth={2.75} />
              Finish setup
              <ArrowRight size={16} strokeWidth={2.5} />
            </>
          )}
        </ClayButton>
      </div>
    </div>
  );
}
