/**
 * Client-side chat model — the shapes ChatDrawer holds in React state.
 * Mirrors the SSE wire contract (route → browser); see lib/agent/runner.ts
 * `WireEvent` and docs/design/05-agent-core-design.md §1 (streaming table).
 *
 * NOTE: this conversation is in-memory only. It resets on page reload — Phase 1
 * keeps a single rolling server-side conversation, but the *transcript* the user
 * sees lives in client state and is intentionally not rehydrated. (The agent
 * still resumes its SDK session server-side; we just don't replay old bubbles.)
 */

/** One action receipt chip inside a Ryvlo bubble, fed by tool_start/tool_done. */
export interface ChatReceipt {
  /** Stable key for this chip within a bubble. */
  key: string;
  /** Pretty tool name from the wire (e.g. "stripe_create_payment_link"). */
  name: string;
  /** Human summary from the wire ("Drafting email to Sara…" then "Draft created"). */
  summary: string;
  /** "running" until tool_done arrives, then the wire status string. */
  status: "running" | "success" | "error" | string;
  /** agent_actions id once known — lets the chip deep-link to /activity. */
  actionId: string | null;
}

export type ChatRole = "user" | "ryvlo";

export interface ChatMessage {
  id: string;
  role: ChatRole;
  /** Accumulated assistant/user text. */
  text: string;
  /** Receipts only ever live on Ryvlo messages. */
  receipts: ChatReceipt[];
  /** true while this Ryvlo turn is still streaming (drives the three-dot dots). */
  streaming: boolean;
  /** true → render as a red error bubble (disconnect / wire error / busy). */
  error: boolean;
  /** Subtle cost footnote shown once the `done` event lands. */
  costUsd: number | null;
}
