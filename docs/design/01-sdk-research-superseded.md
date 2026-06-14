Based on my research, here's the comprehensive brief on the Claude Agent SDK for Ryvlo:

---

# RYVLO — Claude Agent SDK Architecture Brief

## FACTS (Verified from Documentation)

### 1. NPM Package & Core API

**Package:** `@anthropic-ai/sdk` (TypeScript)

**Core classes:**
- `Anthropic` client class (standard Messages API)
- `client.beta.messages.create()` for single requests
- `client.beta.sessions.create()` for multi-turn, resumable conversations (beta)
- `client.messages.stream()` for streaming responses

**Minimal example:**

```typescript
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

// Single-shot
const response = await client.messages.create({
  model: "claude-opus-4-8",
  max_tokens: 1024,
  messages: [{ role: "user", content: "Your prompt" }]
});

// Multi-turn session (beta, resumable)
const session = await client.beta.sessions.create({
  model: "claude-opus-4-8"
});

const thread = await client.beta.sessions.threads.create(session.id, {
  messages: [{ role: "user", content: "Continue..." }]
});

// Streaming
const stream = await client.messages.stream({
  model: "claude-opus-4-8",
  max_tokens: 1024,
  messages: [{ role: "user", content: "Your prompt" }]
});
```

**Streaming output:** Available via `.messages.stream()` and `.toolResults` handlers.

### 2. Claude Code Login Credentials → Agent SDK

**CRITICAL FINDING:** The Agent SDK **requires an explicit `ANTHROPIC_API_KEY` environment variable.** It does NOT automatically pick up Claude Code's keychain credentials.

**Why:** Claude Code's authentication is session-bound to the IDE and uses OAuth tokens managed by the IDE's keychain. The Agent SDK, running as a headless Node.js process, has no access to Claude Code's session context or keychain.

**For Ryvlo's architecture:** Jie will need to:
1. Obtain an **API key** from https://console.anthropic.com (linked to his Claude subscription account)
2. Store it as `ANTHROPIC_API_KEY` in his local machine (e.g., `.env` file in the Ryvlo project, or shell profile)
3. Pass it to the SDK at initialization

**No automatic bridge exists** between Claude Code (IDE) login and Agent SDK (Node.js process). This is a hard constraint.

### 3. MCP Servers in Headless Agent SDK Runs

**Three integration patterns exist:**

#### Pattern A: Remote HTTP MCP servers via MCP Connector (beta)
- The Agent SDK (via Messages API) can connect to **remote, HTTP-exposed MCP servers** using the `mcp_servers` parameter (requires beta header `mcp-client-2025-11-20`)
- Syntax: Pass `mcp_servers` array with `type: "url"`, `url: "https://..."`, `authorization_token` (if needed)
- Tool configuration: Allowlist/denylist/per-tool enable/disable via `tools` array with `mcp_toolset` objects

```typescript
const response = await client.beta.messages.create({
  model: "claude-opus-4-8",
  max_tokens: 1000,
  messages: [...],
  mcp_servers: [
    {
      type: "url",
      url: "https://my-mcp-server.com/sse",
      name: "my-server",
      authorization_token: "oauth-token-if-needed"
    }
  ],
  tools: [
    {
      type: "mcp_toolset",
      mcp_server_name: "my-server",
      default_config: { enabled: true },
      configs: {
        dangerous_tool: { enabled: false }  // Denylist pattern
      }
    }
  ],
  betas: ["mcp-client-2025-11-20"]
});
```

#### Pattern B: Local STDIO MCP servers via SDK helpers
- The SDK provides `mcpTools()` helper to convert STDIO-based MCP servers (local processes)
- Requires manual MCP client setup with `@modelcontextprotocol/sdk`
- Not directly supported in the Messages API; requires wrapper code

#### **CRITICAL CONSTRAINT FOR RYVLO:**
Jie's connectors (Gmail, Stripe, Calendly, etc.) are **Claude Code IDE connectors** — they live inside Claude Code's OAuth context and are NOT accessible to headless Agent SDK runs. 

**This means:**
- Headless Agent SDK runs cannot reuse those Claude Code connectors
- To use those services from Ryvlo's Agent, Jie must either:
  1. **Deploy his own MCP servers** that wrap those services (with separate OAuth setup)
  2. **Use Anthropic-provided tools** (web_search, code_execution, bash, etc.) if applicable
  3. **Implement custom tool handlers** in the Node.js app that call Stripe/Gmail/Calendly APIs directly (using stored API keys, not Claude Code's OAuth tokens)

**No .mcp.json auto-load for headless runs.** The project's `.mcp.json` (used in Claude Code IDE) is NOT automatically loaded by the Agent SDK; it must be explicitly configured in the SDK call.

### 4. Tool Restrictions, Audit Logging & Guardrails

**Restriction mechanisms:**

1. **Allowlist/denylist via MCP toolset config:**
   ```typescript
   {
     type: "mcp_toolset",
     mcp_server_name: "example",
     default_config: { enabled: false },  // Deny all by default
     configs: {
       safe_tool_1: { enabled: true },
       safe_tool_2: { enabled: true }
     }
   }
   ```

2. **Tool choice forcing:** Use `tool_choice: "required"` or `tool_choice: "none"` in messages.create() to control whether Claude must call tools

3. **Strict tool use:** Enable `strict: true` in tool definitions to enforce schema compliance

**Audit logging / tracking:**
- The SDK's Messages API does **NOT have built-in PreToolUse/PostToolUse hooks** in the Messages API layer
- **You must implement audit logging in your Node.js host:** After each `client.messages.create()` call, inspect `response.content` array for `tool_use` blocks, log them to SQLite before execution, then log results after tool execution
- No native "event stream" or "hook" system exists for this — you build it in your app logic

**Per-action-type toggles & caps:**
- Must be implemented in your Node.js route handlers (e.g., check a `enabledActions` config before calling the agent)
- Example: before calling agent, check if `email_send` is enabled, and if daily count < max

### 5. Running Agent SDK from Inside Next.js

**Setup:**

```typescript
// app/api/agent/route.ts
import { NextRequest, NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';

export async function POST(req: NextRequest) {
  const client = new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY
  });

  const body = await req.json();
  const response = await client.messages.create({
    model: "claude-opus-4-8",
    max_tokens: 2048,
    messages: body.messages
  });

  return NextResponse.json(response);
}
```

**Gotchas:**

- **Long-running processes:** Vercel serverless functions timeout at 60s (pro) or 900s (enterprise). For longer agent runs, use **Vercel Workflow** or trigger async tasks via a background queue
- **Streaming to browser:** Use Server-Sent Events (SSE) or WebSocket to stream agent responses. Standard request/response won't work for streaming
  ```typescript
  const stream = await client.messages.stream({...});
  for await (const event of stream) {
    // Stream events to client
  }
  ```
- **Concurrent sessions:** Each agent run needs its own client instance or session ID; no global state issues (Node.js handles this normally)
- **Cost tracking:** The SDK returns `usage` object (`{input_tokens, output_tokens, cache_*}`) on every response — log this to track subscription consumption
- **Rate limits:** Subscription-based auth (if possible) would share org-level limits; API keys have per-key limits. Monitor `RateLimitError` exceptions

### 6. Scheduled / Background Runs

**Best options for a local Node.js app on Mac:**

1. **In-process cron (Node.js library):**
   - Use `node-cron` or `node-schedule` npm packages
   - Runs in the same process as your Next.js app
   - Simplest for Ryvlo; suitable for localhost-only, single-user
   - Example: `cron.schedule('0 9 * * *', () => agent.runDaily())`

2. **launchd (macOS native):**
   - Create a `.plist` file to schedule a script/command
   - More robust for system-level scheduling
   - Decouples from Next.js process lifecycle

3. **Claude Code scheduled tasks:**
   - The `/schedule` command in Claude Code can run scripts on a cron schedule
   - Could trigger Ryvlo's API endpoints via HTTP calls
   - Not directly supported by Agent SDK

**For Ryvlo:** Start with **in-process cron** (`node-cron`) — zero setup, works localhost, easy to test. Graduate to **launchd** if Ryvlo outlives the Next.js process.

---

## UNCERTAIN (Could Not Verify)

1. **Can subscription-based auth (OAuth user login) work with the Agent SDK?**
   - Documentation shows API key auth only
   - No clear statement about whether a user's subscription login (like Jie's paid Claude account) can be used for SDK auth without a separate API key
   - **Best assumption:** API key is required; subscription login does not automatically grant SDK auth

2. **Cost breakdown: SDK API key calls vs. subscription usage?**
   - Is an agent run via SDK API key billed against a separate "API usage" pool, or does it draw from a Claude subscription's monthly allowance?
   - Docs mention both "subscription" and "API usage" but don't clarify the billing model interaction
   - **Assumption:** If Jie gets an API key linked to his account, it will consume his subscription's token limit

3. **Session resume / state persistence across Node.js restarts?**
   - Sessions API is in beta; unclear how long session state persists or whether it survives across server restarts
   - Docs don't specify retention or lifecycle
   - **Assumption:** Sessions persist server-side (Anthropic's servers) and can be resumed by ID

4. **MCP OAuth token refresh in headless mode?**
   - Docs mention "API consumers are expected to handle OAuth flow and obtain tokens prior to making the API call, and to refresh tokens as needed"
   - No built-in refresh mechanism in the SDK — your app must track and refresh tokens
   - Critical for long-running Ryvlo (e.g., if a Gmail MCP server needs a fresh token)

5. **Managed Agents API vs. Messages API for scheduled/autonomous runs?**
   - Separate "Managed Agents API" exists (requires `managed-agents-2026-04-01` beta header)
   - Different from Messages API; seems geared toward enterprise deployments
   - Unclear if Jie's use case (solo developer, local localhost) should use Managed Agents or plain Messages API

---

## RECOMMENDED PATTERN FOR RYVLO

### Architecture

```
Ryvlo (Next.js on localhost:4000)
  ├─ API routes (app/api/agent/*)
  │   ├─ POST /api/agent/query         (single-shot)
  │   ├─ POST /api/agent/run-action    (full-auto action, with audit log)
  │   └─ GET  /api/agent/audit         (activity feed, reversals)
  │
  ├─ SQLite DB (ryvlo.db, on disk)
  │   ├─ actions table (id, type, status, input, output, result, timestamp, user_id)
  │   ├─ action_configs (action_type, enabled, max_daily, description)
  │   ├─ audit_log (id, action_id, event, details, timestamp)
  │
  ├─ Services (lib/agent/)
  │   ├─ agentClient.ts      (Anthropic SDK instantiation, error handling)
  │   ├─ actionHandlers/     (route action type → tool call + audit log)
  │   │   ├─ emailHandler.ts (draft & send via custom tool)
  │   │   ├─ moneyHandler.ts (Stripe API calls, custom tool)
  │   │   ├─ scheduleHandler.ts (Calendly custom tool)
  │   │   └─ ...
  │   └─ auditLog.ts         (log every tool invocation & result)
  │
  └─ Claude Code scheduled task
      └─ /schedule run /api/agent/scheduled
```

### Authentication

1. **API Key Setup:**
   - Jie obtains API key from console.anthropic.com
   - Stores in `.env.local` (gitignored): `ANTHROPIC_API_KEY=sk-...`
   - Next.js server reads via `process.env.ANTHROPIC_API_KEY`
   - **Do NOT rely on Claude Code keychain**

2. **Service API Keys:**
   - Stripe, Gmail, Calendly, etc. — store as separate env vars (`.env.local`)
   - Agent SDK does NOT have access to Claude Code's connectors
   - Implement custom tool handlers that use these keys directly (not via MCP)

### Tool Integration (Workaround for No MCP Auto-Load)

Since Claude Code connectors are inaccessible, implement **tool handlers as TypeScript functions**:

```typescript
// lib/agent/tools/emailTool.ts
export async function draftEmail(to: string, subject: string): Promise<string> {
  // Call Gmail API directly using stored GMAIL_API_KEY
  const response = await gmail.drafts.create({
    userId: 'me',
    requestBody: { message: { raw: base64Encode(...) } }
  });
  return response.id;
}

// lib/agent/actionHandlers/emailHandler.ts
export async function handleEmailAction(input: any) {
  // Claude agent calls this as a tool
  const draftId = await draftEmail(input.to, input.subject);
  // Log to audit DB
  await auditLog.log('email_draft', { draftId, to: input.to });
  return { draftId, status: 'drafted' };
}
```

Tell the agent about these via **custom tool definitions**:

```typescript
const tools = [
  {
    name: "draft_email",
    description: "Draft an email (requires approval before send)",
    input_schema: {
      type: "object",
      properties: {
        to: { type: "string" },
        subject: { type: "string" },
        body: { type: "string" }
      }
    }
  },
  // ... other tools
];

const response = await client.messages.create({
  model: "claude-opus-4-8",
  tools: tools,
  messages: [...]
});
```

### Guardrails Implementation

```typescript
// lib/agent/actionConfig.ts
const actionConfigs = {
  email_send: { enabled: true, maxPerDay: 20, requiresApproval: true },
  stripe_refund: { enabled: true, maxPerDay: 5, maxAmount: 5000, requiresApproval: true },
  calendly_link_create: { enabled: true, maxPerDay: 100, requiresApproval: false },
  sentry_acknowledge: { enabled: true, maxPerDay: 999, requiresApproval: false }
};

// In route handler
export async function POST(req: NextRequest) {
  const { actionType, ...input } = await req.json();
  
  // Check kill switch
  if (!process.env.RYVLO_AGENT_ENABLED) {
    return NextResponse.json({ error: "Agent disabled" }, { status: 403 });
  }
  
  // Check per-action toggle
  const config = actionConfigs[actionType];
  if (!config?.enabled) {
    return NextResponse.json({ error: `${actionType} is disabled` }, { status: 403 });
  }
  
  // Check daily cap
  const todayCount = await db.countActionsToday(actionType);
  if (todayCount >= config.maxPerDay) {
    return NextResponse.json({ error: `Daily limit (${config.maxPerDay}) exceeded` }, { status: 429 });
  }
  
  // Log + execute
  const actionId = await db.createAction(actionType, input);
  const result = await executeAction(actionType, input);
  await auditLog.log('action_executed', { actionId, result });
  
  return NextResponse.json({ actionId, result });
}
```

### Scheduling

```typescript
// lib/agent/scheduler.ts
import cron from 'node-cron';

export function initScheduler() {
  // Every morning at 9 AM
  cron.schedule('0 9 * * *', async () => {
    const dailyBrief = await agent.runDaily();
    await auditLog.log('daily_brief', dailyBrief);
  });

  // Every 30 mins: check Sentry alerts
  cron.schedule('*/30 * * * *', async () => {
    const alerts = await agent.runCheck('sentry_alerts');
    await auditLog.log('sentry_check', alerts);
  });
}

// In your main Next.js startup
initScheduler();
```

### Audit & Reversal

```typescript
// lib/agent/auditLog.ts
export async function log(eventType: string, details: any) {
  await db.audit_log.create({
    event: eventType,
    details: JSON.stringify(details),
    timestamp: new Date(),
    reversible: ['email_draft', 'calendar_link'].includes(eventType)
  });
}

// app/api/audit/route.ts
export async function GET() {
  const events = await db.audit_log.findRecent(100);
  return NextResponse.json(events);
}

export async function DELETE(req: NextRequest) {
  const { eventId } = await req.json();
  const event = await db.audit_log.findById(eventId);
  
  if (event.event === 'email_draft') {
    await gmail.drafts.delete({ id: event.details.draftId });
  }
  // ... other reversals
  
  await db.audit_log.markReversed(eventId);
  return NextResponse.json({ ok: true });
}
```

---

## Summary Table

| Question | Answer |
|----------|--------|
| **SDK Package** | `@anthropic-ai/sdk` (TypeScript) |
| **Core API** | `client.messages.create()` (single), `client.beta.sessions.create()` (multi-turn, beta) |
| **Claude Code Login → SDK?** | **NO**. Requires separate API key from console.anthropic.com |
| **MCP for Claude Code connectors?** | **NO**. Connectors live in Claude Code IDE; not accessible to headless SDK. Build custom tool handlers instead. |
| **Tool restrictions** | Via allowlist/denylist in SDK call; audit logging built in your app, not the SDK |
| **Next.js integration** | Route handlers call `client.messages.create()`; streaming via SSE; long runs need async queue or Vercel Workflow |
| **Scheduling** | `node-cron` (in-process) or launchd (macOS) |
| **Kill switch / per-action toggles** | Implement in route handler before calling agent |

**URLs:**
- MCP Connector: https://platform.claude.com/docs/en/agents-and-tools/mcp-connector.md
- Sessions API (beta): https://platform.claude.com/docs/en/managed-agents/sessions.md
- Tool use overview: https://platform.claude.com/docs/en/build-with-claude/tool-use.md
- SDK examples (first fetch): Initial WebFetch showed package installation and basic examples