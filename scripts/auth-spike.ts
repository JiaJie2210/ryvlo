// Auth spike: prove the Agent SDK runs headless on the existing Claude Code
// subscription login (Keychain, zero env), with Ryvlo's deterministic options.
// Run: npm run auth-spike

import { query } from "@anthropic-ai/claude-agent-sdk";

async function main() {
  if (process.env.ANTHROPIC_API_KEY) {
    console.error(
      "FAIL: ANTHROPIC_API_KEY is set in this environment. It would silently take over billing from the subscription. Unset it and re-run."
    );
    process.exit(1);
  }

  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && k !== "ANTHROPIC_API_KEY") env[k] = v;
  }
  env.ENABLE_CLAUDEAI_MCP_SERVERS = "false";
  env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = "1";

  console.log("Running headless query() on subscription auth…");
  const started = Date.now();
  let sessionId: string | undefined;
  let gotText = "";
  let ok = false;

  for await (const m of query({
    prompt: 'Reply with exactly: RYVLO-READY',
    options: {
      model: "haiku",
      maxTurns: 1,
      systemPrompt: "You are a connectivity test. Obey the prompt exactly.",
      settingSources: [],
      strictMcpConfig: true,
      permissionMode: "dontAsk",
      disallowedTools: ["*"],
      env,
    },
  })) {
    if (m.type === "system" && m.subtype === "init") {
      sessionId = m.session_id;
      console.log("  session_id:", sessionId);
      console.log("  model:", (m as { model?: string }).model);
    }
    if (m.type === "assistant") {
      const blocks = (m as { message?: { content?: Array<{ type: string; text?: string }> } })
        .message?.content;
      for (const b of blocks ?? []) if (b.type === "text" && b.text) gotText += b.text;
    }
    if (m.type === "result") {
      const r = m as {
        subtype: string;
        total_cost_usd?: number;
        num_turns?: number;
        usage?: unknown;
      };
      ok = r.subtype === "success";
      console.log("  result:", r.subtype);
      console.log("  total_cost_usd:", r.total_cost_usd);
      console.log("  num_turns:", r.num_turns);
      console.log("  usage:", JSON.stringify(r.usage));
    }
  }

  console.log("  text:", JSON.stringify(gotText.trim()));
  console.log("  wall_ms:", Date.now() - started);

  if (ok && gotText.includes("RYVLO-READY")) {
    console.log("\nPASS: subscription auth + deterministic options verified.");
  } else {
    console.error("\nFAIL: query did not complete as expected.");
    process.exit(1);
  }
}

main().catch((e) => {
  console.error("FAIL:", e);
  process.exit(1);
});
