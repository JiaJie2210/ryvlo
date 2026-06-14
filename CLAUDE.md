# Ryvlo — all-in-one Jarvis dashboard for Jie's solo agency

Single-user Next.js app on `localhost:4000`. Tracks the whole agency (CRM, projects, ops, money) in SQLite and runs **Ryvlo**, a full-auto agent on the Claude Agent SDK, with guardrails. Claymorphism 3D UI.

**Design canon lives in `docs/design/`** — read the relevant file before changing that area:
04 data/sync · 05 agent core · 06 UI system · 07/08 critiques (known traps) · 09 SDK verified facts (ignore 01, it's superseded).

## Hard rules (violating any of these is a bug, not a style choice)

1. **All agent write-actions go through `lib/agent/gateway.ts`** — kill switch → toggle → caps → cooldown → currency → recipient wall → audit row BEFORE execution. Never call a connector write from a tool handler directly.
2. **`buildAgentOptions()` in `lib/agent/runner.ts` is the only place SDK `query()` options are built.** It always sets: `settingSources: []`, `strictMcpConfig: true`, env `ENABLE_CLAUDEAI_MCP_SERVERS=false` + `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`, asserts `ANTHROPIC_API_KEY` is absent (it silently hijacks billing from the subscription), `permissionMode: "dontAsk"` + explicit `allowedTools`.
3. **Never use SQLite `date('now')` for business-day logic** — it's UTC. Use `lib/time.ts` day-bounds helpers (local timezone) as query params.
4. **Sync never edits source-of-truth fields.** Mirrors only gain/lose `client_id`/`contact_id` links, and only on unambiguous match (exact email; domain only if non-free-mail and unique). Ambiguous → NULL → "Unlinked items" UI.
5. **One system of record per number:** money = Stripe mirrors; meetings = Calendly mirror; deal values = `deals`. Never cross-compute.
6. **Secrets** live in the SQLite `secrets` table (except `CLAUDE_CODE_OAUTH_TOKEN` in `.env.local`). Apply `redact()` from `lib/secrets.ts` when writing transcripts, audit rows, or sync errors. No agent tool may read the `secrets` table.
7. **Refunds are prepare-only, forever in v1.** No tool calls `POST /v1/refunds`.
8. **Direct email send only to contacts with `auto_email_ok=1`** (UI-set only). Everyone else auto-downgrades to draft. Free-mail domains (gmail/outlook/yahoo/etc.) never match clients by domain.
9. **Undo only where verified clean** (delete Gmail draft, deactivate payment link, Sentry unresolve, local soft-delete restore). Everything else is `manual_note` with honest copy.
10. **External processes never open `data/ryvlo.db` directly** — they call localhost HTTP. One writing process.
11. **Untrusted text** (email bodies, Sentry titles, invitee names) reaches the agent only via read tools that wrap content in `<untrusted>` delimiters. Scheduled-run prompts carry metadata only.
12. **Auth gate is mandatory.** `proxy.ts` (Next "proxy"/middleware) blocks every route + API without a valid HMAC session cookie. `lib/auth.ts` is edge-safe (Web Crypto only, NO db import). The session secret is `RYVLO_AUTH_SECRET` in `.env.local` (git-ignored); the passcode hash is in `settings.auth_passcode_hash`. Never weaken the gate, never expose Ryvlo publicly (it holds tokens + a money-capable agent) — private Tailnet only. See `docs/REMOTE-ACCESS.md`.

## Stack & conventions

Next.js 16 / React 19 / Tailwind v4 (`@theme` in `app/globals.css`, NO tailwind.config) / TypeScript strict / better-sqlite3 (no ORM; WAL; singleton via `globalThis`; migrations = ordered SQL array + `PRAGMA user_version`) / `@anthropic-ai/claude-agent-sdk` / custom SVG charts (no chart lib).

- `@/` path alias; PascalCase components, kebab-case lib files; server components by default, `"use client"` only where hooks/events are needed.
- Types mirror schema in `lib/db/types.ts`; query helpers in `lib/db/queries.ts`; pages read SQLite directly via queries (no HTTP hop), route handlers exist for mutations + agent/scheduler.
- UI: compose the Clay primitives (`components/ui/Clay.tsx`); follow `docs/design/06-ui-clay-design.md` exactly (palette, 4-layer shadows, motion restraint: squish-on-press only, hover lift ≤2px, mascot is the only ambient animation).
- IDs: `crypto.randomUUID()` for local rows; external id is PK for mirror rows; ISO-8601 UTC TEXT timestamps everywhere (display converts to local).

## Run

`npm run dev` (port 4000, scheduler OFF — use the "tick now" dev button) · `npm run ryvlo` = build + start with scheduler ON. `RYVLO_PORT` overrides. DB file: `data/ryvlo.db` (gitignored, chmod 600 dir).
