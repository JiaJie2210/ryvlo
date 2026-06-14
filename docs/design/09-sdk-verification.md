# Claude Agent SDK — verified facts (supersedes 01-sdk-research-superseded.md)

Verified June 12, 2026 against code.claude.com/docs/en/agent-sdk/* (canonical home after redirects from docs.claude.com / platform.claude.com). File 01 researched the wrong package (`@anthropic-ai/sdk`); **this file is authoritative.**

## Package & runtime

- `npm install @anthropic-ai/claude-agent-sdk` — TypeScript, Node 18+. **Bundles a native Claude Code binary** as an optional dependency (`@anthropic-ai/claude-agent-sdk-darwin-arm64`); no separate CLI install required. Escape hatch: `pathToClaudeCodeExecutable`.
- Each `query()` spawns a supervised `claude` subprocess over stdio. 1 session = 1 subprocess; JSONL transcripts at `~/.claude/projects/` (or `CLAUDE_CONFIG_DIR`).
- Long-lived Node server is the documented pattern: map session → live `query()`, `streamInput()` for follow-ups, no built-in timeout (bound with `maxTurns` + AbortController).

## Auth (subscription, no API key) — VERIFIED WORKING

Credential precedence in the spawned CLI:
1. Cloud provider envs (Bedrock/Vertex/Foundry)
2. `ANTHROPIC_AUTH_TOKEN`
3. **`ANTHROPIC_API_KEY` — always used when present in non-interactive mode; it silently shadows the subscription. Ryvlo must assert it is ABSENT from the agent env.**
4. `apiKeyHelper`
5. `CLAUDE_CODE_OAUTH_TOKEN` (mint with `claude setup-token` — 1-year token, Pro/Max+, printed once, inference-only scope)
6. **Subscription OAuth from `/login`** — macOS Keychain. This Mac is logged in (`~/.claude.json` has `oauthAccount`), so zero-env works today.

Subscription SDK use is officially sanctioned. **From June 15, 2026** it draws from a separate monthly Agent SDK credit (Pro $20/mo, Max 5x $100/mo, Max 20x $200/mo; one-time opt-in claim, no rollover, overflow → pay-as-you-go unless disabled). Until then it draws from normal plan limits. Offering YOUR users claude.ai login in a product requires Anthropic approval — irrelevant for Ryvlo (own subscription, own Mac).

## Core API

```ts
import { query } from "@anthropic-ai/claude-agent-sdk";
let sessionId: string | undefined;
for await (const m of query({
  prompt: "...",
  options: { model: "sonnet", cwd, maxTurns: 20, systemPrompt: "...custom string...",
             allowedTools: [...], mcpServers: {...} },
})) {
  if (m.type === "system" && m.subtype === "init") sessionId = m.session_id;
  if (m.type === "result") {/* total_cost_usd, usage, num_turns, permission_denials */}
}
// resume: query({ prompt, options: { resume: sessionId } }); forkSession: true branches
```

- `Query` object exposes `interrupt()`, `setPermissionMode()`, `setModel()`, `streamInput()`, `close()`.
- `systemPrompt` omitted = minimal prompt (NOT the Claude Code preset) — Ryvlo passes its own string.
- Session helpers: `continue: true`, `sessionId` pinning, `persistSession`, `listSessions()`, `getSessionMessages()`.
- Partial streaming: message union includes `SDKPartialAssistantMessage` / stream events; historically `includePartialMessages: true` — **verify exact flag name in the installed version's types during the auth spike.**

## MCP & tool surface (CRITICAL for determinism)

- `mcpServers`: stdio / `{type:"sse",url,headers}` / `{type:"http",url,headers}` / **in-process** `createSdkMcpServer({ name, version, tools: [tool(name, desc, zodRawShape, handler)] })`.
- MCP tool names: `mcp__<server>__<tool>`; allow with wildcards `mcp__ryvlo__*` (unanchored `"*"` in allow rules is ignored). Docs recommend allowedTools wildcards over bypassPermissions.
- **`settingSources` default = `["user","project","local"]`** — loads ~/.claude settings, skills, user CLAUDE.md, project .mcp.json/CLAUDE.md. Ryvlo sets `settingSources: []`.
- **Loaded REGARDLESS of settingSources:** managed policy, `~/.claude.json`, auto-memory (disable: `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`), and **claude.ai connectors when auth is subscription — `mcpServers: {}` does NOT suppress them. Suppress with `strictMcpConfig: true` and/or `ENABLE_CLAUDEAI_MCP_SERVERS=false` in env.** (Jie's connected Stripe connector has a live `create_refund` tool — this suppression is a guardrail invariant.)
- In TS, `env` REPLACES the subprocess env — spread `...process.env` then override.

## Permissions & hooks

Evaluation order: **hooks → deny rules → ask rules → permission mode → allow rules → `canUseTool`**. Deny always wins, even in bypassPermissions.

- `permissionMode`: `default` | `dontAsk` (deny anything not pre-approved; canUseTool never called) | `acceptEdits` | `bypassPermissions` (needs `allowDangerouslySkipPermissions: true`) | `plan` | `auto`. **Ryvlo uses `dontAsk` + explicit allowedTools.**
- `disallowedTools: ["Bash"]` removes the tool from context entirely; `["Bash(rm *)"]` denies matching calls in every mode; `["*"]` removes every tool (hard kill). `"mcp__*"` kills all MCP tools.
- `canUseTool(toolName, input, {signal, toolUseID})` → `{behavior:"allow", updatedInput?}` | `{behavior:"deny", message, interrupt?}`.
- Hooks: `PreToolUse` / `PostToolUse` / `PostToolUseFailure` with omitted matcher fire for EVERY tool call; return `{}` to allow, `{async:true}` for fire-and-forget logging, or `{hookSpecificOutput:{hookEventName:"PreToolUse", permissionDecision:"deny", permissionDecisionReason:"..."}}` to block. Most restrictive decision wins.

## Ryvlo invariants derived from the above

`buildAgentOptions(runType)` (lib/agent/runner.ts) is the ONLY place options are constructed, and always sets:
1. `settingSources: []`
2. `strictMcpConfig: true` + env `ENABLE_CLAUDEAI_MCP_SERVERS: "false"`, `CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1"`
3. env = `{...process.env}` minus `ANTHROPIC_API_KEY` (assert absent; throw if set at boot so billing never silently switches)
4. `permissionMode: "dontAsk"`, `allowedTools: ["mcp__ryvlo__*", "mcp__ryvlo-data__*"]` (per run type), `disallowedTools: ["Bash","Edit","Write","NotebookEdit","Task","WebFetch"]`
5. `hooks`: PreToolUse (audit + kill-switch backstop), PostToolUse (+Failure) (result stamp + SSE)
6. Custom `systemPrompt` string (frozen), `maxTurns` per run type, AbortController wall clock.
