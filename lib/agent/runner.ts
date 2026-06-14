// THE query() wrapper. buildAgentOptions(runType) is the ONLY place SDK options
// are constructed (CLAUDE.md #2 / critique #11). It always sets the deterministic
// invariants: settingSources:[], strictMcpConfig:true, env minus ANTHROPIC_API_KEY
// plus the two suppress flags, permissionMode:'dontAsk', the ryvlo/ryvlo-data
// allowedTools wildcards, the disallowed built-ins, the frozen system prompt,
// hooks, and a per-runType maxTurns.
//
// Concurrency: a global promise-chain mutex. Chat queues (never interrupts a
// scheduled run); scheduled runs defer 2 min if a chat ran in the last 5 min
// (critique #10). A module-global AbortController backs the kill switch + a
// 5-min wall clock on scheduled runs.

import { query, type Options, type SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { db, uuid } from "@/lib/db";
import { killSwitchOn } from "@/lib/db/queries";
import { nowIso } from "@/lib/time";
import { redact } from "@/lib/secrets";
import { ryvloActions, ryvloData } from "@/lib/agent/tools";
import { buildSnapshot } from "@/lib/agent/snapshot";
import { RYVLO_SYSTEM_PROMPT } from "@/lib/agent/prompts";
import { withRunContext } from "@/lib/agent/gateway";
import { buildHooks } from "@/lib/agent/hooks";
import { onToolDone } from "@/lib/agent/events";
import type { RunTrigger } from "@/lib/db/types";

// ---- boot assertion: ANTHROPIC_API_KEY must be absent (CLAUDE.md #2) ----

if (process.env.ANTHROPIC_API_KEY) {
  throw new Error(
    "ANTHROPIC_API_KEY is set — it silently hijacks billing from the Claude subscription. Unset it before running Ryvlo."
  );
}

export type RunType = "chat" | "morning_brief" | "evening_wrap" | "alert_triage";

const MAX_TURNS: Record<RunType, number> = {
  chat: 20,
  morning_brief: 30,
  evening_wrap: 15,
  alert_triage: 10,
};

const ALLOWED_TOOLS: Record<RunType, string[]> = {
  // Chat and briefs get the full surface; the gateway/policies do the real
  // restriction (disabled action types are denied server-side anyway).
  chat: ["mcp__ryvlo__*", "mcp__ryvlo-data__*"],
  morning_brief: ["mcp__ryvlo__*", "mcp__ryvlo-data__*"],
  evening_wrap: ["mcp__ryvlo__*", "mcp__ryvlo-data__*"],
  alert_triage: ["mcp__ryvlo__*", "mcp__ryvlo-data__*"],
};

const DISALLOWED = ["Bash", "Edit", "Write", "NotebookEdit", "Task", "WebFetch"];

/** Build the agent env: process.env minus the API key, plus suppress flags. */
function buildEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && k !== "ANTHROPIC_API_KEY") env[k] = v;
  }
  env.ENABLE_CLAUDEAI_MCP_SERVERS = "false";
  env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = "1";
  return env;
}

/**
 * THE options factory. runId threads the active agent_runs id into hooks (audit
 * + SSE). abortController backs the kill switch + wall clock. resume continues a
 * conversation's SDK session.
 */
export function buildAgentOptions(args: {
  runType: RunType;
  runId: string;
  abortController: AbortController;
  resume?: string;
}): Options {
  // Defensive: never construct options with the API key present.
  if (process.env.ANTHROPIC_API_KEY) {
    throw new Error("ANTHROPIC_API_KEY present at options build — refusing to start a run.");
  }
  const model =
    args.runType === "morning_brief"
      ? readSetting("brief_model", "opus")
      : readSetting("chat_model", "sonnet");

  return {
    model,
    systemPrompt: RYVLO_SYSTEM_PROMPT,
    settingSources: [],
    strictMcpConfig: true,
    permissionMode: "dontAsk",
    allowedTools: ALLOWED_TOOLS[args.runType],
    disallowedTools: DISALLOWED,
    mcpServers: { ryvlo: ryvloActions, "ryvlo-data": ryvloData },
    hooks: buildHooks(args.runId),
    maxTurns: MAX_TURNS[args.runType],
    includePartialMessages: true,
    abortController: args.abortController,
    env: buildEnv(),
    ...(args.resume ? { resume: args.resume } : {}),
  };
}

function readSetting(key: string, fallback: string): string {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as
    | { value: string }
    | undefined;
  return row?.value || fallback;
}

// ---- SSE wire events (route → browser) ----

export type WireEvent =
  | { type: "delta"; text: string }
  | { type: "tool_start"; name: string; summary: string }
  | { type: "tool_done"; actionId: string | null; status: string; summary: string }
  | { type: "done"; runId: string; costUsd: number; numTurns: number }
  | { type: "error"; message: string };

// ---- mutex + active-run tracking ----

interface ActiveRun {
  runId: string;
  trigger: RunTrigger;
  abort: AbortController;
}

let chain: Promise<unknown> = Promise.resolve();
let active: ActiveRun | null = null;
let lastChatFinishedAt = 0;

/** Serialize all runs through one promise chain (single-user). */
function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  // keep the chain alive even if a run rejects
  chain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

/** Status for /api/agent/status. */
export function getActiveRun(): { runId: string; trigger: RunTrigger } | null {
  return active ? { runId: active.runId, trigger: active.trigger } : null;
}

/** True if a chat run finished within the last `ms` (scheduled-defer policy). */
export function chatRanWithin(ms: number): boolean {
  return Date.now() - lastChatFinishedAt < ms;
}

/** Abort whatever run is in flight (kill switch layer 2). No-op if idle. */
export async function abortActiveRun(): Promise<void> {
  const a = active;
  if (!a) return;
  try {
    a.abort.abort();
  } catch {
    /* ignore */
  }
}

// ---- run lifecycle (agent_runs row) ----

function startRunRow(args: {
  trigger: RunTrigger;
  conversationId: string | null;
  prompt: string;
  model: string;
}): string {
  const id = uuid();
  db.prepare(
    `INSERT INTO agent_runs (id, conversation_id, trigger, prompt, status, model, started_at)
     VALUES (?, ?, ?, ?, 'running', ?, ?)`
  ).run(id, args.conversationId, args.trigger, redact(args.prompt).slice(0, 4000), args.model, nowIso());
  return id;
}

function finishRunRow(
  runId: string,
  patch: {
    status: "succeeded" | "failed" | "killed" | "interrupted";
    numTurns?: number;
    costUsd?: number;
    tokensIn?: number;
    tokensOut?: number;
    summary?: string;
    error?: string;
  }
): void {
  db.prepare(
    `UPDATE agent_runs
       SET status = ?, num_turns = ?, cost_usd = ?, tokens_in = ?, tokens_out = ?,
           summary = ?, error = ?, finished_at = ?
     WHERE id = ?`
  ).run(
    patch.status,
    patch.numTurns ?? null,
    patch.costUsd ?? null,
    patch.tokensIn ?? null,
    patch.tokensOut ?? null,
    patch.summary ? redact(patch.summary).slice(0, 4000) : null,
    patch.error ? redact(patch.error).slice(0, 2000) : null,
    nowIso(),
    runId
  );
}

// ---- the core driver: one query(), translating SDKMessage → WireEvent ----

interface DriveResult {
  runId: string;
  sessionId: string | null;
  costUsd: number;
  numTurns: number;
  status: "succeeded" | "failed" | "killed";
}

async function drive(args: {
  runType: RunType;
  trigger: RunTrigger;
  conversationId: string | null;
  prompt: string;
  resume?: string;
  wallMs?: number;
  emit: (ev: WireEvent) => void;
}): Promise<DriveResult> {
  const abort = new AbortController();
  const model =
    args.runType === "morning_brief"
      ? readSetting("brief_model", "opus")
      : readSetting("chat_model", "sonnet");
  const runId = startRunRow({
    trigger: args.trigger,
    conversationId: args.conversationId,
    prompt: args.prompt,
    model,
  });
  active = { runId, trigger: args.trigger, abort };

  // Wall clock for scheduled runs (5 min); chat is bounded by maxTurns only.
  let wallTimer: ReturnType<typeof setTimeout> | null = null;
  if (args.wallMs) {
    wallTimer = setTimeout(() => abort.abort(), args.wallMs);
  }

  let sessionId: string | null = null;
  let costUsd = 0;
  let numTurns = 0;
  let tokensIn = 0;
  let tokensOut = 0;
  let resultText = "";
  let status: "succeeded" | "failed" | "killed" = "succeeded";
  let errorMsg = "";

  // Tool-use blocks we've announced (tool_start) so PostToolUse can resolve them.
  const announced = new Set<string>();

  // Bridge: hooks emit tool_done into the run's event bus; forward to SSE here.
  const unsubscribe = onToolDone(runId, (ev) => {
    args.emit({
      type: "tool_done",
      actionId: ev.actionId,
      status: ev.status,
      summary: ev.summary,
    });
  });

  const options = buildAgentOptions({
    runType: args.runType,
    runId,
    abortController: abort,
    resume: args.resume,
  });

  try {
    await withRunContext(runId, async () => {
      for await (const m of query({ prompt: args.prompt, options }) as AsyncIterable<SDKMessage>) {
        if (abort.signal.aborted && killSwitchOn()) status = "killed";

        if (m.type === "system" && m.subtype === "init") {
          sessionId = m.session_id;
          continue;
        }

        if (m.type === "stream_event") {
          const text = extractDelta(m);
          if (text) args.emit({ type: "delta", text });
          continue;
        }

        if (m.type === "assistant") {
          // Announce any new tool_use blocks as tool_start chips.
          const blocks = extractContentBlocks(m);
          for (const b of blocks) {
            if (b.type === "tool_use" && b.id && !announced.has(b.id)) {
              announced.add(b.id);
              args.emit({
                type: "tool_start",
                name: prettyToolName(b.name ?? "tool"),
                summary: toolStartSummary(b.name ?? "tool", b.input),
              });
            }
          }
          continue;
        }

        if (m.type === "result") {
          numTurns = m.num_turns ?? 0;
          costUsd = m.total_cost_usd ?? 0;
          const usage = (m as { usage?: { input_tokens?: number; output_tokens?: number } }).usage;
          tokensIn = usage?.input_tokens ?? 0;
          tokensOut = usage?.output_tokens ?? 0;
          if (m.subtype === "success") {
            resultText = m.result ?? "";
          } else {
            status = killSwitchOn() ? "killed" : "failed";
            errorMsg = ("errors" in m && Array.isArray(m.errors) ? m.errors.join("; ") : m.subtype) || m.subtype;
          }
          continue;
        }
      }
    });
  } catch (e) {
    if (killSwitchOn() || abort.signal.aborted) {
      status = killSwitchOn() ? "killed" : "failed";
    } else {
      status = "failed";
    }
    errorMsg = e instanceof Error ? e.message : String(e);
  } finally {
    if (wallTimer) clearTimeout(wallTimer);
    unsubscribe();
    active = null;
    if (args.trigger === "chat") lastChatFinishedAt = Date.now();
  }

  finishRunRow(runId, {
    status,
    numTurns,
    costUsd,
    tokensIn,
    tokensOut,
    summary: resultText.slice(0, 4000) || undefined,
    error: errorMsg || undefined,
  });

  if (status === "succeeded") {
    args.emit({ type: "done", runId, costUsd, numTurns });
  } else {
    args.emit({
      type: "error",
      message: redact(errorMsg || (status === "killed" ? "Stopped (kill switch)." : "Run did not complete.")),
    });
  }

  // Persist the captured session id for resume (first chat turn).
  if (sessionId && args.conversationId) {
    db.prepare("UPDATE conversations SET sdk_session_id = ?, updated_at = ? WHERE id = ?").run(
      sessionId,
      nowIso(),
      args.conversationId
    );
  }

  return { runId, sessionId, costUsd, numTurns, status };
}

// ---- public: chat run (queued; preempts nothing) ----

/**
 * Run one chat turn. Single rolling conversation in Phase 1. Streams WireEvents
 * via `emit`. If a run is already active, this QUEUES behind it (never 409s the
 * user away — critique #10) and runs when the chain frees up.
 */
export async function runChat(args: {
  message: string;
  emit: (ev: WireEvent) => void;
}): Promise<DriveResult> {
  const conversationId = ensureRollingConversation();
  // Resolve resume / snapshot / prompt INSIDE the enqueued closure: a 2nd turn
  // queued while the 1st is still running must observe the sdk_session_id that
  // drive() persists only AFTER the preceding turn finishes. Reading them eagerly
  // would capture sdk_session_id=null (fresh session, dropped context) and a
  // stale snapshot by the time the queued run actually executes.
  return enqueue(() =>
    drive({
      runType: "chat",
      trigger: "chat",
      conversationId,
      prompt: `${buildSnapshot()}\n\n---\n\nJie: ${args.message}`,
      resume: getConversationSession(conversationId) ?? undefined,
      emit: args.emit,
    })
  );
}

// ---- public: scheduled run (fresh session, 5-min wall, defers to recent chat) ----

/**
 * Run a scheduled-type run (morning brief / evening wrap / manual dev button).
 * Fresh SDK session (no resume). Caller (scheduled.ts) has already checked kill
 * switch / budget / per-hour caps. Events are collected (no live SSE consumer).
 */
export async function runScheduled(args: {
  runType: "morning_brief" | "evening_wrap";
  trigger: RunTrigger;
  prompt: string;
}): Promise<DriveResult> {
  return enqueue(() =>
    drive({
      runType: args.runType,
      trigger: args.trigger,
      conversationId: null,
      prompt: `${buildSnapshot()}\n\n---\n\n${args.prompt}`,
      wallMs: 5 * 60_000,
      emit: () => {
        /* no live consumer for scheduled runs; tool_done still hits the bus */
      },
    })
  );
}

// ---- conversation helpers (single rolling conversation, Phase 1) ----

function ensureRollingConversation(): string {
  const row = db
    .prepare("SELECT id FROM conversations ORDER BY updated_at DESC LIMIT 1")
    .get() as { id: string } | undefined;
  if (row) return row.id;
  const id = uuid();
  const now = nowIso();
  db.prepare(
    "INSERT INTO conversations (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)"
  ).run(id, "Chat with Ryvlo", now, now);
  return id;
}

function getConversationSession(conversationId: string): string | null {
  const row = db
    .prepare("SELECT sdk_session_id FROM conversations WHERE id = ?")
    .get(conversationId) as { sdk_session_id: string | null } | undefined;
  return row?.sdk_session_id ?? null;
}

// ---- SDK message parsing helpers (defensive — shapes are runtime-checked) ----

interface ContentBlock {
  type: string;
  id?: string;
  name?: string;
  input?: unknown;
  text?: string;
}

function extractContentBlocks(m: unknown): ContentBlock[] {
  const message = (m as { message?: { content?: unknown } }).message;
  const content = message?.content;
  if (!Array.isArray(content)) return [];
  return content.filter((b): b is ContentBlock => typeof b === "object" && b !== null && "type" in b);
}

function extractDelta(m: unknown): string | null {
  const ev = (m as { event?: { type?: string; delta?: { type?: string; text?: string } } }).event;
  if (ev?.type === "content_block_delta" && ev.delta?.type === "text_delta") {
    return ev.delta.text ?? null;
  }
  return null;
}

function prettyToolName(raw: string): string {
  // mcp__ryvlo__stripe_create_payment_link → "stripe_create_payment_link"
  const parts = raw.split("__");
  return parts[parts.length - 1] || raw;
}

function toolStartSummary(rawName: string, input: unknown): string {
  const name = prettyToolName(rawName);
  const inObj = (input ?? {}) as Record<string, unknown>;
  switch (name) {
    case "stripe_create_payment_link":
      return `Creating payment link${inObj.description ? `: ${inObj.description}` : ""}`;
    case "gmail_create_draft":
      return `Drafting email${inObj.to ? ` to ${inObj.to}` : ""}`;
    case "sentry_ack_issue":
      return "Acking Sentry issue";
    case "calendly_create_single_use_link":
      return "Creating booking link";
    case "stripe_prepare_refund":
      return "Preparing refund";
    default:
      if (name.startsWith("list_") || name.startsWith("get_")) return `Reading ${name.replace(/_/g, " ")}`;
      return `Running ${name.replace(/_/g, " ")}`;
  }
}
