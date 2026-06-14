"use client";

import { useEffect, useState } from "react";
import { Ryvlo } from "@/components/mascot/Ryvlo";

export default function LoginPage() {
  const [mode, setMode] = useState<"loading" | "create" | "enter">("loading");
  const [passcode, setPasscode] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/auth/status")
      .then((r) => r.json())
      .then((d: { hasPasscode: boolean; secretConfigured: boolean }) => {
        if (!d.secretConfigured) {
          setError("Server not configured (RYVLO_AUTH_SECRET missing). Run the autostart installer or set it in .env.local, then restart.");
        }
        setMode(d.hasPasscode ? "enter" : "create");
      })
      .catch(() => setMode("enter"));
  }, []);

  function nextUrl(): string {
    if (typeof window === "undefined") return "/";
    const n = new URLSearchParams(window.location.search).get("next");
    return n && n.startsWith("/") ? n : "/";
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (mode === "create" && passcode !== confirm) {
      setError("Passcodes don't match.");
      return;
    }
    if (passcode.trim().length < 6) {
      setError("Passcode must be at least 6 characters.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passcode }),
      });
      if (res.ok) {
        window.location.href = nextUrl();
        return;
      }
      const d = await res.json().catch(() => ({}));
      setError(d.error ?? "Login failed.");
    } catch {
      setError("Network error.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-bg p-6">
      <form onSubmit={submit} className="clay-float w-full max-w-[380px] p-8 text-center">
        <div className="flex justify-center">
          <Ryvlo size={96} state="idle" />
        </div>
        <h1 className="mt-2 font-display text-[22px] font-extrabold text-ink">
          {mode === "create" ? "Set a passcode for Ryvlo" : "Welcome back"}
        </h1>
        <p className="mt-1 text-[13px] text-ink-soft">
          {mode === "create"
            ? "Ryvlo holds your keys and can act for you. Pick a passcode — you'll use it on every device."
            : "Enter your passcode to unlock Ryvlo."}
        </p>

        <div className="mt-5 space-y-3 text-left">
          <input
            type="password"
            autoFocus
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            placeholder="Passcode"
            autoComplete={mode === "create" ? "new-password" : "current-password"}
            className="clay-well h-11 w-full rounded-[16px] px-4 text-[14px] text-ink outline-none placeholder:text-ink-faint focus:ring-[3px] focus:ring-ryvlo-500/35"
          />
          {mode === "create" && (
            <input
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="Confirm passcode"
              autoComplete="new-password"
              className="clay-well h-11 w-full rounded-[16px] px-4 text-[14px] text-ink outline-none placeholder:text-ink-faint focus:ring-[3px] focus:ring-ryvlo-500/35"
            />
          )}
        </div>

        {error && <p className="mt-3 text-[12px] font-medium text-bad-deep">{error}</p>}

        <button
          type="submit"
          disabled={busy || mode === "loading"}
          className="clay-pressable mt-5 h-11 w-full rounded-[16px] bg-ryvlo-500 font-display text-[14px] font-extrabold text-white disabled:opacity-50"
        >
          {busy ? "…" : mode === "create" ? "Set passcode & unlock" : "Unlock"}
        </button>
      </form>
    </div>
  );
}
