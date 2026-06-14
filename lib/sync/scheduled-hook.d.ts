// Fallback type for the Lane B module that lib/sync/engine.ts imports
// dynamically. Lane B owns the real "@/lib/agent/scheduled"; until it ships,
// this ambient declaration lets the sync engine typecheck. When the concrete
// module exists, its own types are authoritative; this is only a stand-in.
declare module "@/lib/agent/scheduled" {
  export function maybeRunScheduledAgents(): Promise<void> | void;
}
