// SDK hook callbacks (design 05 §3 audit layer). Wired by buildAgentOptions.
//
//  PreToolUse  → log an 'pre' agent_events row for EVERY tool call (reads too)
//                + hard kill-switch backstop: deny if the switch is engaged.
//  PostToolUse / PostToolUseFailure → log 'post'/'error' + duration, then emit
//                an SSE tool_done event correlated to the gateway's action row.
//
// Tool calls within a single run are sequential (the agent loop runs one tool at
// a time), so for a write tool the most-recent agent_actions row for this run is
// the one this Post hook corresponds to. Read tools have no action row → null.

import type { HookCallbackMatcher, HookEvent, HookInput, HookJSONOutput } from "@anthropic-ai/claude-agent-sdk";
import { db, uuid } from "@/lib/db";
import { killSwitchOn } from "@/lib/db/queries";
import { nowIso } from "@/lib/time";
import { redact } from "@/lib/secrets";
import { emitToolDone } from "@/lib/agent/events";

function logEvent(
  runId: string,
  toolName: string,
  phase: "pre" | "post" | "error",
  payload: unknown,
  durationMs?: number
): void {
  try {
    db.prepare(
      `INSERT INTO agent_events (id, run_id, tool_name, phase, payload_json, duration_ms, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      uuid(),
      runId,
      toolName,
      phase,
      payload !== undefined ? redact(JSON.stringify(payload)).slice(0, 4000) : null,
      durationMs ?? null,
      nowIso()
    );
  } catch {
    /* never let logging break a run */
  }
}

/** Latest action row for this run (the write tool that just resolved). */
function latestActionForRun(runId: string):
  | { id: string; status: string; summary: string; action_type: string }
  | undefined {
  return db
    .prepare(
      "SELECT id, status, summary, action_type FROM agent_actions WHERE run_id = ? ORDER BY created_at DESC LIMIT 1"
    )
    .get(runId) as { id: string; status: string; summary: string; action_type: string } | undefined;
}

function isWriteTool(toolName: string): boolean {
  return toolName.startsWith("mcp__ryvlo__");
}

export function buildHooks(runId: string): Partial<Record<HookEvent, HookCallbackMatcher[]>> {
  const preToolUse = async (input: HookInput): Promise<HookJSONOutput> => {
    const i = input as { tool_name?: string; tool_input?: unknown };
    const toolName = i.tool_name ?? "unknown";
    logEvent(runId, toolName, "pre", i.tool_input);

    // Kill-switch backstop (evaluation order: hooks run before everything).
    if (killSwitchOn() && isWriteTool(toolName)) {
      return {
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "deny",
          permissionDecisionReason: "Ryvlo is paused (kill switch engaged).",
        },
      };
    }
    return {};
  };

  const postCommon = (phase: "post" | "error") => async (input: HookInput): Promise<HookJSONOutput> => {
    const i = input as {
      tool_name?: string;
      tool_response?: unknown;
      duration_ms?: number;
    };
    const toolName = i.tool_name ?? "unknown";
    logEvent(runId, toolName, phase, i.tool_response, i.duration_ms);

    // Emit a tool_done chip-resolution for write tools (reads don't get chips).
    if (isWriteTool(toolName)) {
      const action = latestActionForRun(runId);
      const status =
        action?.status === "success" || action?.status === "dry_run"
          ? (action.status as "success" | "dry_run")
          : action?.status === "blocked"
            ? "blocked"
            : "error";
      emitToolDone({
        runId,
        actionId: action?.id ?? null,
        toolName,
        status,
        summary: action?.summary ?? toolName,
      });
    }
    return {};
  };

  return {
    PreToolUse: [{ hooks: [preToolUse] }],
    PostToolUse: [{ hooks: [postCommon("post")] }],
    PostToolUseFailure: [{ hooks: [postCommon("error")] }],
  };
}
