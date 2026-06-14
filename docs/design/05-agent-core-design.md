# Ryvlo Agent Core — Architecture Design

## 0. Ground-truth corrections to Research Brief A (verified against current Agent SDK docs)

Brief A conflated the base API SDK (`@anthropic-ai/sdk`) with the **Claude Agent SDK**. The actual brain for Ryvlo is:

- **Package:** `@anthropic-ai/claude-agent-sdk` (TypeScript). It embeds the Claude Code agent loop (bundled native binary, e.g. `@anthropic-ai/claude-agent-sdk-darwin-arm64`) and runs it headless in-process via `query({ prompt, options })` → async generator of `SDKMessage`s.
- **Auth — the locked decision IS achievable.** Three supported methods: `ANTHROPIC_API_KEY`, **`CLAUDE_CODE_OAUTH_TOKEN` (Claude Code subscription)**, or Claude Code's own login. Jie runs `claude setup-token` once, pastes the resulting token into `.env.local` as `CLAUDE_CODE_OAUTH_TOKEN`. No console API key, billed against his subscription. Brief A's "hard constraint" is wrong.
- **Hooks exist natively:** `PreToolUse` / `PostToolUse` / `Stop` hook callbacks in `options.hooks` — the audit-before-execution requirement is SDK-native, not hand-rolled response parsing.
- **Custom tools are in-process:** `createSdkMcpServer({ name, tools: [tool(name, desc, zodSchema, handler)] })` passed via `options.mcpServers` with `type: "sdk"`. No separate MCP processes, no STDIO plumbing. Tool handlers are plain async TypeScript functions inside the Next.js process.
- **Sessions persist to disk and resume:** capture `session_id` from the init system message; pass `options.resume = sessionId` later. Survives Next.js restarts. `listSessions()` / `getSessionMessages()` exist for history.
- **Full-auto:** `permissionMode: "bypassPermissions"` + `allowDangerouslySkipPermissions: true`, with `canUseTool` and `disallowedTools` still enforceable on top — which is exactly where guardrails live.
- **Claude Code IDE connectors (the OAuth Gmail/Stripe/etc. MCPs)** are still not reliably reusable headless — set `settingSources: []` so the SDK loads *nothing* from his Claude Code config, and give Ryvlo its own deterministic tool surface (per Brief C, every service has a 2-minute token). One verification spike at build time: check the exact `HookCallback` signature in `code.claude.com/docs/en/agent-sdk/typescript` (the matcher/callback field names, not the concept, need confirming).

---

## 1. Chat pipeline

```
Browser (components/chat/ChatPanel.tsx)
   │  POST /api/agent/chat  { conversationId?, message }
   ▼
app/api/agent/chat/route.ts        (Node runtime, force-dynamic, SSE out)
   │  acquire runner lock → build prompt (snapshot + message)
   ▼
lib/agent/runner.ts                query({ prompt, options })  ←─ resume: sdk_session_id
   │  async-iterate SDKMessages → translate → SSE events
   ▼
SQLite: conversations, agent_runs, agent_actions
```

### Session lifecycle: per-conversation resume (not one persistent session)

One `conversations` row per chat thread: `{ id, sdk_session_id, title, updated_at }`. Each user message = one HTTP request = one `query()` call with `resume: conversation.sdk_session_id` (first message: no resume; capture `session_id` from the init message and save it). Rationale:

- Route handlers stay stateless; nothing in memory to leak or babysit. Sessions live on disk via the SDK (`persistSession` defaults true) and survive restarts of `next dev`.
- A single eternal session would bloat context and make the kill switch awkward (you'd have to keep an interrupt handle alive). Per-turn `query()` + resume gives a natural checkpoint between turns where guardrail state is re-read.
- One conversation list in the UI sidebar ≈ Claude.ai mental model. Scheduled runs (§4) use *fresh* sessions, never the chat session.

**Concurrency:** single user, so a global in-process mutex in `lib/agent/runner.ts` (a simple promise chain). If a run is in flight, the chat route returns 409 with "Ryvlo is busy — interrupt?" and the UI offers an Interrupt button (`POST /api/agent/interrupt` → stored `AbortController.abort()` + `query.interrupt()`). This also makes cap checks race-free for free.

### How dashboard data gets into context — both mechanisms, split by volatility

1. **State snapshot (per-turn, ~400–700 tokens).** `lib/agent/snapshot.ts` builds a compact text block from SQLite: date/time, kill-switch & dry-run state, counts (overdue invoices + total $, failed Make scenarios, today's meetings, unresolved Sentry issues, today's action counts vs caps). Prepended to the **user prompt** (never the system prompt — keeps the system prompt byte-stable for prompt caching).
2. **`ryvlo-data` read tools (on-demand depth).** In-process MCP server with typed read tools: `list_clients`, `get_client(name)`, `list_invoices(status)`, `list_meetings(range)`, `list_failed_scenarios()`, `list_recent_actions(limit)`, plus one escape hatch `query_db(sql)` that opens SQLite **read-only** (`new Database(path, { readonly: true })`) and rejects anything that isn't a single SELECT. The snapshot tells Ryvlo what exists; the tools let it drill in. No giant data dump in the prompt.

### Restricting the built-in Claude Code tools

Chat runs get: `systemPrompt: RYVLO_SYSTEM_PROMPT` (custom string, **not** the `claude_code` preset — Ryvlo is an ops Jarvis, not a coding agent), `settingSources: []`, `disallowedTools: ['Bash','Edit','Write','NotebookEdit','Task','WebFetch']` (keep `WebSearch` if desired), `allowedTools` = the full `mcp__ryvlo__*` + `mcp__ryvlo-data__*` set so nothing prompts. `model: 'sonnet'` for chat (fast, cheap on subscription limits); morning brief can use `'opus'`.

### Streaming to the browser

Route returns a `ReadableStream` with `Content-Type: text/event-stream`. Set `includePartialMessages: true` and translate SDK messages → wire events:

| SDK message | SSE event | UI rendering |
|---|---|---|
| `stream_event` text deltas | `delta {text}` | token-streamed assistant bubble |
| assistant `tool_use` block | `tool_start {name, summary}` | inline clay chip: "✉ Drafting email to Sara…" |
| `PostToolUse` outcome (via hook → in-memory emitter) | `tool_done {actionId, status}` | chip resolves ✓/✗, links to activity feed |
| `result` | `done {cost_usd, num_turns}` | finalize; persist run row |
| error / abort | `error {message}` | red chip |

Keep a tiny `lib/agent/events.ts` (Node `EventEmitter`) so hooks can push `tool_done` into the active SSE stream — boring and debuggable.

---

## 2. Action layer

### Decision: every v1 action is a **custom in-process tool calling the REST API directly**. Zero MCP servers in v1.

Per-action verdicts (consistent with Brief C's token research):

| Action | Implementation | Auth |
|---|---|---|
| Email draft | `gmail_create_draft` → IMAP APPEND to `[Gmail]/Drafts` (`imapflow`) | Gmail App Password |
| Email send | `gmail_send_email` → SMTP (`nodemailer`) | Gmail App Password |
| Email read/search | `gmail_search` (read tool) → IMAP, plus Lane-A sync table | Gmail App Password |
| Stripe payment link | `stripe_create_payment_link` → `POST /v1/payment_links` | Stripe restricted key |
| Stripe invoice + send | `stripe_send_invoice` → `POST /v1/invoices` + `/send` | Stripe restricted key |
| Stripe refund | `stripe_prepare_refund` → **prepare-only** (writes a prefilled pending item, never calls `/v1/refunds`) | — |
| Calendly single-use link | `calendly_create_single_use_link` → `POST /scheduling_links` (`max_event_count: 1`) | Calendly PAT |
| Make re-run | `make_retry_dlq` → `GET /dlqs?scenarioId=` + `POST /dlqs/{id}/retry`; `make_run_scenario` → `POST /scenarios/{id}/run` | Make token (zone URL) |
| Vercel redeploy | `vercel_redeploy` → `POST /v13/deployments {deploymentId}` | Vercel PAT |
| Sentry ack | `sentry_ack_issue` → `PUT /api/0/organizations/{org}/issues/{id}/ {status:"resolved"}` | Sentry user token |

Why not MCP anywhere: the remote OAuth connectors aren't dependably available headless; local MCP servers add processes to babysit; and the gateway needs typed inputs it can cap/audit/undo — opaque MCP calls defeat that. The REST clients in `lib/connectors/*.ts` are **shared with Lane A sync workers** (Brief C), so there's one Stripe client, one IMAP wrapper, etc. Cloudflare/Apollo investigation stays out of v1's agent (dashboard reads come from Lane A).

### The action gateway — single choke point

`lib/agent/gateway.ts`:

```ts
// Every WRITE tool handler is one line: return gateway.execute(ctx)
export async function execute(ctx: {
  actionType: ActionType;            // 'gmail_send_email' | 'stripe_send_invoice' | ...
  runId: string;                     // current agent_runs id (from AsyncLocalStorage)
  input: unknown;                    // zod-validated by the tool() schema already
  amountCents?: number;              // money ops
  recipient?: string;                // email ops
  exec: () => Promise<ActionResult>; // the actual REST call
  undo?: UndoDescriptor;             // how to reverse it (see §3)
}): Promise<ToolResult> {
  const s = settings.read();                                   // fresh from SQLite, no cache
  if (s.killSwitch) return deny('Ryvlo is paused (kill switch).');
  if (!s.actions[ctx.actionType]?.enabled) return deny(`${ctx.actionType} is disabled.`);
  const cap = checkCaps(ctx, s);                               // COUNT/SUM over agent_actions for today
  if (!cap.ok) return deny(cap.reason);                        // e.g. 'Daily send cap (10) reached.'
  const allow = checkAllowlist(ctx, s);                        // unknown recipient → may downgrade
  if (allow.downgradeToDraft) ctx = downgrade(ctx);            // send → draft, noted in result
  const id = audit.begin(ctx);                                 // INSERT agent_actions status='pending' — BEFORE exec
  if (s.dryRun) return audit.finish(id, { status: 'dry_run', note: describe(ctx) });
  try {
    const result = await ctx.exec();
    return audit.finish(id, { status: 'success', result, undo: ctx.undo, externalId: result.externalId });
  } catch (e) {
    return audit.finish(id, { status: 'error', error: String(e) });
  }
}
```

Key properties: denials are returned as **tool results** (the model sees "Daily cap reached" and reports it to Jie instead of erroring the run); the pending row exists before any network call, so a crash mid-action is visible; reads skip the gateway but are still logged by the `PreToolUse` hook.

Tool definitions live in `lib/agent/tools/` (one file per service), assembled in `lib/agent/mcp.ts`:

```ts
export const ryvloActions = createSdkMcpServer({
  name: 'ryvlo',
  tools: [gmailDraft, gmailSend, stripePaymentLink, stripeSendInvoice,
          stripePrepareRefund, calendlySingleUseLink, makeRetryDlq,
          makeRunScenario, vercelRedeploy, sentryAck],
});
export const ryvloData = createSdkMcpServer({ name: 'ryvlo-data', tools: readTools });
```

Tool descriptions must be **prescriptive about when to act** (current Opus models under-reach for tools): e.g. `stripe_send_invoice`: "Call this when work is delivered and no invoice exists, or when Jie asks. Amounts are in cents. Hard cap enforced server-side — if denied, tell Jie instead of retrying."

---

## 3. Guardrails for FULL AUTO

Philosophy (user's choice): no approval gate → make every mistake **bounded** (caps), **visible** (audit feed, dry-run), **reversible** (undo descriptors), and the whole machine **instantly stoppable** (kill switch).

### Settings — `agent_settings` (SQLite, key/value, read fresh every gateway call & scheduler tick)

```
killSwitch: false
dryRun: true                       ← ships ON; Jie flips it off after a week of reviewing the "would have done" feed
actions: { gmail_send_email: {enabled:true}, stripe_prepare_refund: {enabled:false}, ... }   ← per-type toggles
caps: {
  emails_sent_per_day: 10, drafts_per_day: 30,
  money_max_per_action_cents: 500000,           # $5,000 per link/invoice
  money_max_per_day_cents: 1000000,             # $10,000/day total
  refunds: 'prepare_only',                      # the never-refund-without-flag flag; even ON it's prepare-only in v1
  make_retries_per_scenario_per_day: 3, vercel_redeploys_per_project_per_day: 3,
  agent_runs_per_hour: 6
}
recipientPolicy: 'allowlist_downgrade'           # known client contact → can send; unknown → auto-downgrade to draft
```

Caps are computed by querying `agent_actions` (`COUNT/SUM ... WHERE date(created_at)=date('now') AND status IN ('success','pending')`) — derived from the audit table itself, so counters can never drift from reality.

### Kill switch (three layers, all reading the same SQLite flag)

1. **Gateway:** every write tool denies immediately.
2. **In-flight:** the UI toggle (`POST /api/settings/kill`) also fires the stored `AbortController` and `query.interrupt()` on any active run.
3. **Scheduler:** cron callbacks check the flag (and `dryRun`) before launching any run.

Rendered as a fat clay toggle pinned in the chrome of every page. Flipping it never requires the agent to cooperate.

### Audit — two layers, hooks + gateway

- `agent_runs`: one row per `query()` (trigger = `chat | morning_brief | evening_wrap | alert_triage`, sdk session id, status, `num_turns`, `total_cost_usd` from the result message, summary).
- `agent_actions`: written by the gateway **before** execution (above).
- **`PreToolUse` hook**: logs *every* tool call — including reads and any future tool that forgets the gateway — to a lightweight `agent_events` table, and doubles as a hard backstop: if `killSwitch` is set, the hook denies the tool. **`PostToolUse` hook**: stamps result/duration, emits the SSE `tool_done` event. (`canUseTool` is left unused in v1 — the gateway + PreToolUse cover it with less indirection; it's the escape hatch if a built-in tool ever needs gating.)
- Activity feed: `/api/audit` + `components/activity/ActivityFeed.tsx` — reverse-chron clay cards: icon, verb sentence ("Sent payment link $1,200 → sara@acme.com"), status, run link, **Undo button** where `undo` is non-null.

### Undo strategy per action type (stored as `undo` JSON on the action row; executed by `gateway.undo()` via `POST /api/actions/[id]/undo`)

| Action | Undo descriptor | Mechanism |
|---|---|---|
| Gmail draft | `{kind:'gmail_delete_draft', uid}` | IMAP delete from Drafts |
| Gmail send | none (unsendable) | Mitigation is upstream: allowlist downgrade + daily cap; feed offers "draft a correction" |
| Stripe invoice | `{kind:'stripe_void_invoice', invoiceId}` | `POST /v1/invoices/{id}/void` |
| Stripe payment link | `{kind:'stripe_deactivate_link', linkId}` | `POST /v1/payment_links/{id} {active:false}` |
| Stripe refund | nothing to undo — prepare-only writes a pending item Jie executes from the Money page | — |
| Calendly single-use link | `{kind:'calendly_note'}` — link self-limits to 1 booking; if booked wrongly, feed deep-links to cancel the event | `meetings-cancel_event` equivalent REST call |
| Make retry / run | effectively idempotent (re-processes the DLQ item); no undo, capped at 3/scenario/day | — |
| Vercel redeploy | `{kind:'vercel_promote_previous', projectId, previousDeploymentId}` (captured before redeploy) | instant rollback by promoting prior deployment |
| Sentry ack | `{kind:'sentry_unresolve', issueId}` | `PUT ... {status:'unresolved'}` |

---

## 4. Proactive Jarvis

**Scheduler:** `node-cron` registered in `instrumentation.ts` (runs once per Next.js server boot; guard with a `globalThis.__ryvloCron` flag against dev double-registration). No launchd in v1 — Ryvlo's premise is "the app is running on localhost."

| Run | Cron | Session | allowedTools | maxTurns | Behavior |
|---|---|---|---|---|---|
| Morning brief | `0 8 * * 1-5` | fresh | all reads + `gmail_create_draft`, `gmail_send_email`, `stripe_send_invoice`, `stripe_create_payment_link`, `make_retry_dlq` | 30 | Review snapshot + data; **act** on routine items (chase overdue invoices, retry failed scenarios — within caps); write brief markdown to `briefs` table → Mission Control hero card |
| Evening wrap | `30 18 * * 1-5` | fresh | reads + `gmail_create_draft` only | 15 | Summarize today's `agent_actions`, tomorrow's meetings, anything stuck; draft (never send) any follow-ups |
| Alert triage | event-driven | fresh | only the relevant fixers: `make_retry_dlq`, `vercel_redeploy`, `sentry_ack_issue` + reads | 10 | Lane-A sync workers detect conditions (new Sentry spike, Make scenario failed, Stripe payment failed) and insert `alerts` rows; debounced one triage run per alert key per hour; result posted to the alert card |

**How scheduled runs differ from chat:** fresh session (no `resume`); same frozen system prompt + a run-template user prompt from `lib/agent/prompts.ts`; tighter `allowedTools` per table above; `maxTurns` budget + a 5-minute `AbortController` wall clock; pre-flight checks (`killSwitch`, `dryRun` honored — a dry-run morning brief still *writes the brief* but all actions log as `dry_run`); `agent_runs_per_hour` cap stops alert storms from burning the subscription. Every run's `total_cost_usd`/`num_turns` lands in `agent_runs` for a usage widget.

---

## 5. Persona / system prompt sketch

Frozen string in `lib/agent/prompts.ts` (stable bytes → prompt cache; all volatile state goes in the per-turn snapshot):

```
You are Ryvlo, the operations agent for Jie's one-person agency (CRM setups,
websites, automations for clients). You run inside Jie's private dashboard on
his Mac. You are the only employee besides him.

VOICE — Terse. Act first, then report in one or two lines per action:
what you did, to whom, the amount or link. No preamble, no hedging, no
"I'd be happy to". Plain text, no emoji. If you did nothing, say why in one line.

OPERATING RULES
1. Facts come from tools, not memory. Check ryvlo-data before claiming any
   number, date, or status.
2. Guardrails are server-side. If a tool returns a denial (cap, toggle, kill
   switch, dry-run), do not retry or work around it — report it and move on.
3. Money: amounts in cents; invoices/links only against a known client; you
   can PREPARE refunds but never execute them.
4. Email: known client contacts may be emailed directly; anyone else gets a
   draft. Never invent an email address — look it up or draft unaddressed.
5. Irreversible or ambiguous (wrong-client risk, unusual amount, tone-
   sensitive message): create the draft/prepared item instead of executing,
   and flag it to Jie.
6. Every action is logged to the activity feed Jie reviews — write inputs
   (email bodies, invoice memos) as if he is reading over your shoulder.
7. In scheduled runs, finish within budget: routine items first, then the
   report. Do not start work you cannot finish.

A state snapshot is prepended to each request. Trust it for "what needs
attention"; use tools for the details.
```

---

## Build order

1. **Foundations:** `lib/db.ts` (schema: `conversations`, `agent_runs`, `agent_actions`, `agent_events`, `agent_settings`, `alerts`, `briefs` + Brief C's sync tables), `lib/agent/settings.ts`, `claude setup-token` → `.env.local`.
2. **Gateway + two tools** (`calendly_create_single_use_link`, `sentry_ack_issue` — both trivially undoable) + audit writes; prove the deny/dry-run/undo loop with a unit script.
3. **Chat route + SSE + ChatPanel**, per-conversation resume, runner mutex, hooks wiring.
4. Remaining tools (Gmail IMAP/SMTP last — it's the only non-REST one), activity feed UI, kill-switch chrome.
5. Scheduler + morning brief, then alert triage off Lane-A sync.
6. Week 1 in `dryRun: true`; flip after reviewing the feed.

### Critical Files for Implementation
- /Users/peex/Desktop/Projects/Self/Ryvlo/lib/agent/gateway.ts — kill switch, toggles, caps, allowlist-downgrade, audit-before-execute, undo dispatch (the single choke point)
- /Users/peex/Desktop/Projects/Self/Ryvlo/lib/agent/runner.ts — `query()` wrapper: options assembly (systemPrompt, settingSources:[], disallowedTools, mcpServers, hooks), resume handling, mutex, AbortController, SDKMessage→SSE translation
- /Users/peex/Desktop/Projects/Self/Ryvlo/app/api/agent/chat/route.ts — SSE streaming endpoint (Node runtime), conversation/session persistence
- /Users/peex/Desktop/Projects/Self/Ryvlo/lib/agent/tools/index.ts — `createSdkMcpServer` assemblies (`ryvlo` write tools + `ryvlo-data` read tools) with Zod schemas and prescriptive descriptions
- /Users/peex/Desktop/Projects/Self/Ryvlo/lib/db.ts — SQLite schema + typed query helpers (`agent_runs`, `agent_actions`, `agent_settings`, `conversations`, `alerts`, `briefs`)