"use client";

/**
 * Dev "Run brief now" button — POST /api/agent/run { trigger:'morning_brief' }.
 * Kicks a scheduled-type run on demand (the scheduler is OFF in dev). Disabled
 * while the kill switch is engaged or a run is already in flight. Design 06 §2.2.
 */

import { useState } from "react";
import { Play, Loader2 } from "lucide-react";
import { ClayButton } from "@/components/ui/Clay";
import { useAgent } from "@/components/agent/AgentContext";

export function RunBriefButton() {
  const { killSwitch, state } = useAgent();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const running = state === "acting" || state === "thinking";
  const disabled = killSwitch || busy || running;

  async function run() {
    if (disabled) return;
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/agent/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trigger: "morning_brief" }),
      });
      if (res.ok) {
        setNote("Brief started — it'll appear above shortly.");
      } else if (res.status === 409) {
        setNote("Ryvlo is off — flip the kill switch on to run.");
      } else {
        setNote("Couldn't start the brief.");
      }
    } catch {
      setNote("Couldn't start the brief.");
    } finally {
      setBusy(false);
      setTimeout(() => setNote(null), 5000);
    }
  }

  return (
    <div className="flex items-center gap-3">
      <ClayButton size="sm" variant="ghost" onClick={run} disabled={disabled}>
        {busy ? (
          <Loader2 size={15} strokeWidth={2.5} className="animate-spin" />
        ) : (
          <Play size={15} strokeWidth={2.5} />
        )}
        Run brief now
      </ClayButton>
      {note && <span className="font-sans text-[12px] text-ink-soft">{note}</span>}
    </div>
  );
}
