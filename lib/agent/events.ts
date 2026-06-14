// Tiny in-process event bus so PostToolUse/PostToolUseFailure hooks can push
// `tool_done` events into the active SSE stream for the run that produced them.
// Boring Node EventEmitter, keyed by runId. The chat route subscribes for the
// lifetime of one query() and unsubscribes when the stream closes.

import { EventEmitter } from "node:events";

/** A resolved tool-use, emitted by the PostToolUse(/Failure) hook. */
export interface ToolDoneEvent {
  runId: string;
  /** agent_actions.id when the call went through the gateway; null for reads. */
  actionId: string | null;
  toolName: string;
  status: "success" | "error" | "blocked" | "dry_run";
  summary: string;
}

const bus = new EventEmitter();
// One run can fan out to a handful of tool calls; keep headroom for HMR churn.
bus.setMaxListeners(100);

function channel(runId: string): string {
  return `tool_done:${runId}`;
}

/** Hooks call this after a tool resolves. Fire-and-forget. */
export function emitToolDone(ev: ToolDoneEvent): void {
  bus.emit(channel(ev.runId), ev);
}

/** The SSE route subscribes; returns an unsubscribe fn to call on stream close. */
export function onToolDone(runId: string, listener: (ev: ToolDoneEvent) => void): () => void {
  const ch = channel(runId);
  bus.on(ch, listener);
  return () => {
    bus.off(ch, listener);
  };
}
