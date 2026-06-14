"use client";

// Settings → Security. The lock that protects the keys + agent once Ryvlo is
// reachable from a phone over the tailnet:
//   - change passcode (verifies current, then PATCHes the stored hash)
//   - sign out (POST /api/auth/logout → back to /login)
//   - "lock now" note (sign out = lock; session also expires after 30 days)
//   - last successful login + recent failed-attempt count + lockout state
// Stats come from GET /api/auth/change-passcode (session-protected; never
// returns tokens or the passcode).

import { useEffect, useState } from "react";
import { ShieldCheck, LogOut, KeyRound, Lock } from "lucide-react";
import { Section } from "@/components/settings/Section";
import { ClayButton } from "@/components/ui/Clay";

interface AuthStats {
  hasPasscode: boolean;
  isHttps: boolean;
  lastSuccessAt: string | null;
  recentFailures: number;
  locked: boolean;
  retryAfterSeconds: number;
}

function formatWhen(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const wellInput =
  "clay-well h-11 w-full rounded-[16px] px-4 text-[14px] text-ink outline-none placeholder:text-ink-faint focus:ring-[3px] focus:ring-ryvlo-500/35";

export function SecuritySection() {
  const [stats, setStats] = useState<AuthStats | null>(null);

  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  function loadStats() {
    fetch("/api/auth/change-passcode", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: AuthStats | null) => d && setStats(d))
      .catch(() => {
        /* leave null → shows skeleton */
      });
  }

  useEffect(loadStats, []);

  async function changePasscode(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setDone(false);
    if (next.length < 6) {
      setError("New passcode must be at least 6 characters.");
      return;
    }
    if (next !== confirm) {
      setError("New passcodes don't match.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/auth/change-passcode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ current, next }),
      });
      if (res.ok) {
        setDone(true);
        setCurrent("");
        setNext("");
        setConfirm("");
      } else {
        const d = await res.json().catch(() => ({}));
        setError(d.error ?? "Could not change passcode.");
      }
    } catch {
      setError("Network error.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      window.location.href = "/login";
    }
  }

  return (
    <Section
      title="Security"
      description="Ryvlo is reachable from your phone over your private tailnet. This passcode is the lock on your keys and the agent."
      icon={ShieldCheck}
      tint="ryvlo"
    >
      {/* Status row */}
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-[16px] bg-bg-deep px-4 py-3 shadow-clay-well">
          <div className="font-sans text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-soft">
            Last sign-in
          </div>
          <div className="mt-1 font-sans text-[13px] text-ink tnum">
            {stats ? formatWhen(stats.lastSuccessAt) : "…"}
          </div>
        </div>
        <div className="rounded-[16px] bg-bg-deep px-4 py-3 shadow-clay-well">
          <div className="font-sans text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-soft">
            Recent failed attempts
          </div>
          <div
            className={
              "mt-1 font-sans text-[13px] tnum " +
              (stats && stats.recentFailures > 0 ? "text-warn-deep" : "text-ink")
            }
          >
            {stats ? stats.recentFailures : "…"}
          </div>
        </div>
        <div className="rounded-[16px] bg-bg-deep px-4 py-3 shadow-clay-well">
          <div className="font-sans text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-soft">
            Connection
          </div>
          <div className="mt-1 font-sans text-[13px] text-ink">
            {stats ? (stats.isHttps ? "HTTPS (secure)" : "HTTP (tailnet)") : "…"}
          </div>
        </div>
      </div>

      {stats?.locked && (
        <p className="mb-5 flex items-center gap-2 rounded-[14px] bg-bad-soft px-4 py-3 font-sans text-[12px] text-bad-deep">
          <Lock size={14} strokeWidth={2.5} />
          Login is temporarily locked after repeated failures. It unlocks in about{" "}
          {Math.ceil(stats.retryAfterSeconds / 60)} minute(s).
        </p>
      )}

      {/* Change passcode */}
      <form onSubmit={changePasscode}>
        <div className="mb-2 font-sans text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-soft">
          Change passcode
        </div>
        <div className="space-y-3">
          <input
            type="password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            placeholder="Current passcode"
            autoComplete="current-password"
            className={wellInput}
          />
          <input
            type="password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            placeholder="New passcode (min 6 characters)"
            autoComplete="new-password"
            className={wellInput}
          />
          <input
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="Confirm new passcode"
            autoComplete="new-password"
            className={wellInput}
          />
        </div>

        {error && <p className="mt-3 text-[12px] font-medium text-bad-deep">{error}</p>}
        {done && (
          <p className="mt-3 text-[12px] font-medium text-good-deep">
            Passcode updated. Use it next time you sign in.
          </p>
        )}

        <div className="mt-4">
          <ClayButton type="submit" tone="ryvlo" size="md" disabled={busy}>
            <KeyRound size={16} strokeWidth={2.5} />
            {busy ? "Updating…" : "Update passcode"}
          </ClayButton>
        </div>
      </form>

      {/* Sign out / lock now */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-clay-2 pt-5">
        <p className="max-w-[440px] font-sans text-[12px] text-ink-soft">
          <strong className="text-ink">Lock now:</strong> signing out clears this
          device&apos;s session — the passcode is required again to get back in.
          Sessions also expire on their own after 30 days.
        </p>
        <ClayButton variant="danger" size="md" onClick={signOut} disabled={signingOut}>
          <LogOut size={16} strokeWidth={2.5} />
          {signingOut ? "Signing out…" : "Sign out"}
        </ClayButton>
      </div>
    </Section>
  );
}
