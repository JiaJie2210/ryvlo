"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

/** Mascot / agent activity state. `off` mirrors the kill switch. */
export type AgentUiState = "idle" | "thinking" | "acting" | "off";

export interface AgentContextValue {
  /** true = kill switch ENGAGED (Ryvlo is off / asleep). */
  killSwitch: boolean;
  dryRun: boolean;
  state: AgentUiState;
  /** Flips the kill switch optimistically; POSTs /api/settings/kill. */
  toggleKill: () => void;
}

const DEFAULTS: AgentContextValue = {
  killSwitch: false,
  dryRun: false,
  state: "idle",
  toggleKill: () => {},
};

const AgentContext = createContext<AgentContextValue>(DEFAULTS);

/** Safe everywhere — returns calm defaults if no provider is mounted. */
export function useAgent(): AgentContextValue {
  return useContext(AgentContext);
}

interface StatusPayload {
  killSwitch: boolean;
  dryRun: boolean;
  state: "idle" | "thinking" | "acting" | "off";
  activeRunId: string | null;
  monthCostUsd: number;
}

const POLL_MS = 5000;

export function AgentProvider({ children }: { children: React.ReactNode }) {
  const [killSwitch, setKillSwitch] = useState(false);
  const [dryRun, setDryRun] = useState(false);
  const [state, setState] = useState<AgentUiState>("idle");
  // While a toggle POST is in flight, ignore poll results so a stale
  // response can't undo the optimistic flip.
  const togglingRef = useRef(false);

  const poll = useCallback(async () => {
    if (togglingRef.current) return;
    try {
      const res = await fetch("/api/agent/status", { cache: "no-store" });
      if (!res.ok) return; // route may not exist yet in dev — stay idle
      const data = (await res.json()) as StatusPayload;
      if (togglingRef.current) return;
      setKillSwitch(Boolean(data.killSwitch));
      setDryRun(Boolean(data.dryRun));
      setState(data.killSwitch ? "off" : (data.state ?? "idle"));
    } catch {
      // Silent: status endpoint unreachable → keep last known / defaults.
    }
  }, []);

  useEffect(() => {
    void poll();
    const id = setInterval(() => {
      if (document.hidden) return; // pause polling while tab is hidden
      void poll();
    }, POLL_MS);
    const onVisible = () => {
      if (!document.hidden) void poll();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [poll]);

  const toggleKill = useCallback(() => {
    setKillSwitch((prev) => {
      const next = !prev;
      // Optimistic UI: flip immediately, no confirm (emergency stop).
      setState(next ? "off" : "idle");
      togglingRef.current = true;
      void fetch("/api/settings/kill", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ on: next }),
      })
        .then((res) => {
          if (!res.ok) throw new Error(String(res.status));
        })
        .catch(() => {
          // Revert silently on failure.
          setKillSwitch(prev);
          setState(prev ? "off" : "idle");
        })
        .finally(() => {
          togglingRef.current = false;
        });
      return next;
    });
  }, []);

  return (
    <AgentContext.Provider value={{ killSwitch, dryRun, state, toggleKill }}>
      {children}
    </AgentContext.Provider>
  );
}
