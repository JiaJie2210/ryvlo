// POST /api/setup/test-brain → runs a single 1-turn query() to prove the Claude
// brain is wired up via the Keychain OAuth token (zero config — no API key).
// Returns { ok, costUsd, error? }. Used by the Setup screen's "Test brain"
// button to flip the Ryvlo-brain card's HealthDot.
//
// This is a PURE liveness probe, not an agent run: no MCP servers, no tools, no
// audit row, no gateway. It still honors every CLAUDE.md rule-2 invariant
// (settingSources:[], strictMcpConfig:true, the two suppress env flags,
// ANTHROPIC_API_KEY-absent assertion, permissionMode:'dontAsk') by constructing
// minimal Options inline — buildAgentOptions() is for real runs that need a
// run row + the ryvlo/ryvlo-data servers, which a "say ready" probe must not
// touch.

import { query, type Options, type SDKMessage } from "@anthropic-ai/claude-agent-sdk";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** process.env minus the API key, plus the two suppress flags (CLAUDE.md #2). */
function buildEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && k !== "ANTHROPIC_API_KEY") env[k] = v;
  }
  env.ENABLE_CLAUDEAI_MCP_SERVERS = "false";
  env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = "1";
  return env;
}

export async function POST(): Promise<Response> {
  // CLAUDE.md #2: the API key silently hijacks billing off the subscription.
  if (process.env.ANTHROPIC_API_KEY) {
    return new Response(
      JSON.stringify({
        ok: false,
        error:
          "ANTHROPIC_API_KEY is set — unset it so Ryvlo uses your Claude subscription, then retry.",
      }),
      { status: 400, headers: { "Content-Type": "application/json" } },
    );
  }

  const abort = new AbortController();
  const wall = setTimeout(() => abort.abort(), 30_000);

  const options: Options = {
    model: "sonnet",
    systemPrompt: "You are a connection probe. Reply with the single word: ready.",
    settingSources: [],
    strictMcpConfig: true,
    permissionMode: "dontAsk",
    allowedTools: [],
    disallowedTools: ["Bash", "Edit", "Write", "NotebookEdit", "Task", "WebFetch"],
    mcpServers: {},
    maxTurns: 1,
    abortController: abort,
    env: buildEnv(),
  };

  let costUsd = 0;
  let ok = false;
  let error: string | undefined;

  try {
    for await (const m of query({ prompt: "Say ready.", options }) as AsyncIterable<SDKMessage>) {
      if (m.type === "result") {
        costUsd = m.total_cost_usd ?? 0;
        ok = m.subtype === "success";
        if (!ok) {
          error =
            "errors" in m && Array.isArray(m.errors) && m.errors.length
              ? m.errors.join("; ")
              : m.subtype;
        }
      }
    }
  } catch (e) {
    ok = false;
    error = e instanceof Error ? e.message : String(e);
  } finally {
    clearTimeout(wall);
  }

  return new Response(JSON.stringify({ ok, costUsd, error }), {
    status: ok ? 200 : 502,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
