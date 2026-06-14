"use client";

// Card 7 of Setup: seed the CRM from the Stripe/Calendly mirrors once at least
// one is verified. POST /api/import/from-mirrors creates source-tagged
// clients/contacts from distinct customer emails/domains (the matcher rules in
// CLAUDE.md #4 live server-side). Turns a dead dashboard into a live one.

import { useState } from "react";
import { Download } from "lucide-react";
import { ClayCard, ClayButton } from "@/components/ui/Clay";

interface ImportResponse {
  ok?: boolean;
  error?: string;
  clients?: number;
  contacts?: number;
}

export function SeedImportCard({ ready }: { ready: boolean }) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ ok: boolean; message: string } | null>(null);

  async function runImport() {
    if (busy || !ready) return;
    setBusy(true);
    setDone(null);
    try {
      const res = await fetch("/api/import/from-mirrors", { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as ImportResponse;
      if (res.ok && body.ok !== false) {
        setDone({
          ok: true,
          message: `Imported ${body.clients ?? 0} clients and ${body.contacts ?? 0} contacts.`,
        });
      } else {
        setDone({ ok: false, message: body.error || "Import failed — try again." });
      }
    } catch (e) {
      setDone({ ok: false, message: e instanceof Error ? e.message : "Network error." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <ClayCard tint="crm" title="Seed your CRM" className="animate-fade-up">
      <p className="-mt-1 font-sans text-[13px] text-ink-soft">
        {ready
          ? "Ryvlo can turn your Stripe customers and Calendly invitees into clients and contacts — matched by email, source-tagged, nothing overwritten."
          : "Connect Stripe or Calendly first, then Ryvlo can seed your CRM from whoever has already paid or booked with you."}
      </p>

      <div className="mt-4">
        <ClayButton tone="crm" onClick={runImport} disabled={busy || !ready}>
          <Download size={16} strokeWidth={2.5} />
          {busy ? "Importing…" : "Import from mirrors"}
        </ClayButton>
      </div>

      {done && (
        <div
          className={
            "mt-3 rounded-[14px] px-3 py-2 font-sans text-[13px] " +
            (done.ok ? "bg-good-soft text-good-deep" : "bg-bad-soft text-bad-deep")
          }
        >
          {done.message}
        </div>
      )}
    </ClayCard>
  );
}
