"use client";

// Card 1 of Setup: the Claude brain. Zero-config — Ryvlo borrows the Claude
// subscription via the Keychain OAuth token (CLAUDE_CODE_OAUTH_TOKEN), so there
// is nothing to paste. "Test brain" runs one 1-turn query() through
// POST /api/setup/test-brain and flips the HealthDot.

import { useState } from "react";
import { Sparkles } from "lucide-react";
import { ClayCard, ClayButton, HealthDot } from "@/components/ui/Clay";

interface TestBrainResponse {
  ok: boolean;
  costUsd?: number;
  error?: string;
}

export function BrainCard({ onConnected }: { onConnected?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<"unknown" | "ok" | "fail">("unknown");
  const [message, setMessage] = useState<string | null>(null);

  async function testBrain() {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/setup/test-brain", { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as TestBrainResponse;
      if (res.ok && body.ok) {
        setState("ok");
        setMessage(
          `Brain online — answered in one turn (${(body.costUsd ?? 0).toFixed(4)} USD).`,
        );
        onConnected?.();
      } else {
        setState("fail");
        setMessage(body.error || "No response — is `claude` signed in on this Mac?");
      }
    } catch (e) {
      setState("fail");
      setMessage(e instanceof Error ? e.message : "Network error.");
    } finally {
      setBusy(false);
    }
  }

  const dot: "good" | "warn" | "bad" =
    state === "ok" ? "good" : state === "fail" ? "bad" : "warn";

  return (
    <ClayCard tint="ryvlo" title="Ryvlo's brain" className="animate-fade-up">
      <div className="-mt-1 flex items-center gap-2">
        <HealthDot
          status={dot}
          size={16}
          label={
            state === "ok"
              ? "Brain online"
              : state === "fail"
                ? "Brain not reachable"
                : "Brain not tested"
          }
        />
        <span className="font-sans text-[12px] text-ink-soft">
          {state === "ok" ? "Online" : state === "fail" ? "Not reachable" : "Untested"}
        </span>
      </div>

      <p className="mt-3 font-sans text-[13px] text-ink-soft">
        No key to paste. Ryvlo thinks with <strong className="text-ink">your Claude
        subscription</strong> — it reads the login token from your Mac&apos;s Keychain
        automatically. Just confirm it&apos;s wired up.
      </p>

      <div className="mt-4 flex items-center gap-2">
        <ClayButton tone="ryvlo" onClick={testBrain} disabled={busy}>
          <Sparkles size={16} strokeWidth={2.5} />
          {busy ? "Thinking…" : "Test brain"}
        </ClayButton>
      </div>

      {message && (
        <div
          className={
            "mt-3 rounded-[14px] px-3 py-2 font-sans text-[13px] " +
            (state === "ok" ? "bg-good-soft text-good-deep" : "bg-bad-soft text-bad-deep")
          }
        >
          {message}
        </div>
      )}
    </ClayCard>
  );
}
