"use client";

// Settings → Connections: the same ProviderCards as Setup, in compact mode.
// One context, two homes (08 #1). On connect we router.refresh() to re-pull
// status/sync server-side.

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { Plug } from "lucide-react";
import { Section } from "./Section";
import { ProviderCard } from "@/components/setup/ProviderCard";
import { BrainCard } from "@/components/setup/BrainCard";
import { GmailCard } from "@/components/setup/GmailCard";
import { PROVIDERS, type SecretStatusRow, type SyncStateRow } from "@/components/setup/providers";

export function ConnectionsSection({
  secrets,
  syncStates,
}: {
  secrets: SecretStatusRow[];
  syncStates: SyncStateRow[];
}) {
  const router = useRouter();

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

  return (
    <Section
      title="Connections"
      description="The accounts Ryvlo watches. Paste a fresh token any time to reconnect."
      icon={Plug}
      tint="ops"
    >
      <div className="flex flex-col gap-4">
        <BrainCard />
        {PROVIDERS.map((spec) => (
          <ProviderCard
            key={spec.provider}
            spec={spec}
            status={secretByProvider.get(spec.provider)}
            sync={syncBySource.get(spec.source)}
            compact
            onConnected={() => router.refresh()}
          />
        ))}
        <GmailCard />
      </div>
    </Section>
  );
}
