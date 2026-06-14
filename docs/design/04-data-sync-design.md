# Ryvlo — Data & Sync Architecture (v1)

## 1. SQLite layer

**Pick: raw `better-sqlite3`, no ORM.** It's synchronous (perfect fit for a single-process localhost app — zero async ceremony, transactions are plain functions), and it matches Jie's existing Hook pattern of hand-written `interface` types mirroring the schema in `lib/db.ts`, which Claude Code edits reliably. Drizzle adds a codegen/migration toolchain and a second schema language for zero benefit at one-user scale.

- **Pragmas on open:** `journal_mode = WAL`, `busy_timeout = 5000`, `foreign_keys = ON`, `synchronous = NORMAL`.
- **DB file:** `/Users/peex/Desktop/Projects/Self/Ryvlo/data/ryvlo.db` (`data/` gitignored). Project-local keeps everything in one folder Jie can see; WAL sidecar files (`-wal`, `-shm`) live next to it.
- **Migrations:** dependency-free — `lib/db/migrations.ts` exports an ordered array of SQL strings; on boot, run every migration above `PRAGMA user_version`, bump it. Same pattern Hook used for its "v2 CRM columns".
- **Backups:** nightly in-process job calls better-sqlite3's native online backup `db.backup('data/backups/ryvlo-YYYY-MM-DD.db')`, keep last 14, prune older. Do **not** use plain `cp` (can tear a WAL-mode db mid-checkpoint) and skip litestream — overkill for a Mac that's already in Time Machine.

Conventions (carried over from Hook): TEXT uuid PKs via `crypto.randomUUID()` for local tables, **external id as PK for mirror tables**, ISO-8601 TEXT timestamps, TEXT status enums with `CHECK`, JSON blobs in `*_json` TEXT columns.

## 2. Schema

Two classes of table, and the rule that makes everything simple:

- **SOURCE-OF-TRUTH (SOT)** — Ryvlo owns it, user/agent edits it, never overwritten by sync: `clients`, `contacts`, `deals`, `projects`, `tasks`, `notes`, `alerts`, `agent_*`, `action_policies`, `settings`.
- **MIRROR** — read-only copy of an external API, sync upserts blindly, edits happen upstream (via agent actions) and flow back on next sync: `invoices`, `payments`, `payment_links` (Stripe), `meetings` (Calendly), `automation_scenarios`/`automation_runs` (Make), `deployments` (Vercel), `error_issues` (Sentry), `emails` (Gmail IMAP). Every mirror keeps `raw_json` + `synced_at`.

The join glue between worlds: mirrors get nullable `client_id`/`project_id` FKs that a small matcher fills (by email domain / Vercel project id / Sentry slug), and projects store their external resource ids.

```sql
-- ===== SOURCE OF TRUTH =====

CREATE TABLE clients (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, company TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('prospect','active','past')),
  website TEXT, email_domain TEXT,           -- used to auto-link emails/invoices/meetings
  notes TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);

CREATE TABLE contacts (
  id TEXT PRIMARY KEY, client_id TEXT REFERENCES clients(id),
  name TEXT NOT NULL, email TEXT, phone TEXT, role TEXT,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','apollo','gmail')),
  apollo_id TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);

CREATE TABLE deals (                          -- the CRM pipeline
  id TEXT PRIMARY KEY, client_id TEXT REFERENCES clients(id), contact_id TEXT REFERENCES contacts(id),
  title TEXT NOT NULL, value_cents INTEGER, currency TEXT NOT NULL DEFAULT 'USD',
  stage TEXT NOT NULL DEFAULT 'lead'
    CHECK (stage IN ('lead','qualified','proposal','negotiation','won','lost')),
  next_step TEXT, expected_close TEXT, lost_reason TEXT,
  stage_changed_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);

CREATE TABLE projects (
  id TEXT PRIMARY KEY, client_id TEXT REFERENCES clients(id), deal_id TEXT REFERENCES deals(id),
  name TEXT NOT NULL, type TEXT CHECK (type IN ('crm_setup','website','automation','other')),
  status TEXT NOT NULL DEFAULT 'planned'
    CHECK (status IN ('planned','active','review','delivered','archived')),
  due_date TEXT, delivered_at TEXT, budget_cents INTEGER,
  vercel_project_id TEXT, sentry_project_slug TEXT, make_scenario_ids_json TEXT, -- ops linkage
  repo_path TEXT, notes TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);

CREATE TABLE tasks (
  id TEXT PRIMARY KEY, project_id TEXT REFERENCES projects(id), client_id TEXT REFERENCES clients(id),
  title TEXT NOT NULL, details TEXT,
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','doing','done','blocked')),
  priority INTEGER NOT NULL DEFAULT 1, due_at TEXT,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','agent')),
  completed_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);

CREATE TABLE notes (                          -- notes + daily briefs
  id TEXT PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'note' CHECK (kind IN ('note','brief')),
  title TEXT, body_md TEXT NOT NULL,
  entity_table TEXT, entity_id TEXT,          -- polymorphic attach (client/deal/project)
  pinned INTEGER NOT NULL DEFAULT 0, created_by TEXT NOT NULL DEFAULT 'user',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);

CREATE TABLE alerts (                         -- Mission Control feed, written by sync diffing
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('invoice_overdue','payment_received','deploy_failed',
    'scenario_failed','sentry_new','meeting_soon','meeting_canceled','task_due','agent_failed')),
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info','warn','critical')),
  title TEXT NOT NULL, body TEXT, entity_table TEXT, entity_id TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','acked','resolved')),
  created_at TEXT NOT NULL, acked_at TEXT,
  UNIQUE (kind, entity_table, entity_id, status)  -- dedupe: one open alert per thing
);

-- ===== MIRRORS (external id = PK, raw_json + synced_at on all) =====

CREATE TABLE invoices (                       -- Stripe
  stripe_id TEXT PRIMARY KEY, client_id TEXT REFERENCES clients(id),
  number TEXT, customer_email TEXT, status TEXT,        -- draft|open|paid|void|uncollectible
  amount_due_cents INTEGER, amount_paid_cents INTEGER, currency TEXT,
  due_date TEXT, paid_at TEXT, hosted_invoice_url TEXT,
  raw_json TEXT, synced_at TEXT NOT NULL
);

CREATE TABLE payments (                       -- Stripe charges/payment_intents
  stripe_id TEXT PRIMARY KEY, invoice_id TEXT, client_id TEXT,
  amount_cents INTEGER, currency TEXT, status TEXT, description TEXT,
  receipt_url TEXT, created_at_stripe TEXT, raw_json TEXT, synced_at TEXT NOT NULL
);

CREATE TABLE payment_links (                  -- Stripe; note the audit back-reference
  stripe_id TEXT PRIMARY KEY, url TEXT, active INTEGER, amount_cents INTEGER, currency TEXT,
  created_by_action_id TEXT REFERENCES agent_actions(id),
  raw_json TEXT, synced_at TEXT NOT NULL
);

CREATE TABLE meetings (                       -- Calendly scheduled events
  calendly_uri TEXT PRIMARY KEY, name TEXT, status TEXT,    -- active|canceled
  start_time TEXT, end_time TEXT, invitee_name TEXT, invitee_email TEXT,
  contact_id TEXT REFERENCES contacts(id), client_id TEXT REFERENCES clients(id),
  location_json TEXT, reschedule_url TEXT, cancel_url TEXT,
  raw_json TEXT, synced_at TEXT NOT NULL
);

CREATE TABLE automation_scenarios (           -- Make.com
  make_id TEXT PRIMARY KEY, name TEXT, is_active INTEGER,
  project_id TEXT REFERENCES projects(id), client_id TEXT REFERENCES clients(id),
  raw_json TEXT, synced_at TEXT NOT NULL
);

CREATE TABLE automation_runs (                -- Make executions + DLQ entries
  make_execution_id TEXT PRIMARY KEY, scenario_id TEXT,
  status TEXT,                                -- success|warning|error|incomplete
  started_at TEXT, finished_at TEXT, operations INTEGER,
  dlq_id TEXT,                                -- present => retryable via POST /dlqs/{id}/retry
  retried_by_action_id TEXT REFERENCES agent_actions(id),
  raw_json TEXT, synced_at TEXT NOT NULL
);

CREATE TABLE deployments (                    -- Vercel
  vercel_id TEXT PRIMARY KEY, project_id_vercel TEXT, project_name TEXT,
  state TEXT,                                 -- READY|ERROR|BUILDING|QUEUED|CANCELED
  url TEXT, branch TEXT, commit_message TEXT, created_at_vercel TEXT, ready_at TEXT,
  redeployed_by_action_id TEXT REFERENCES agent_actions(id),
  raw_json TEXT, synced_at TEXT NOT NULL
);

CREATE TABLE error_issues (                   -- Sentry
  sentry_id TEXT PRIMARY KEY, project_slug TEXT, title TEXT, culprit TEXT, level TEXT,
  status TEXT,                                -- unresolved|resolved|ignored
  event_count INTEGER, user_count INTEGER, first_seen TEXT, last_seen TEXT, permalink TEXT,
  acked_by_action_id TEXT REFERENCES agent_actions(id),
  raw_json TEXT, synced_at TEXT NOT NULL
);

CREATE TABLE emails (                         -- Gmail via IMAP (read lane only)
  id TEXT PRIMARY KEY, gmail_uid INTEGER, folder TEXT NOT NULL DEFAULT 'INBOX',
  message_id TEXT, from_email TEXT, from_name TEXT, subject TEXT, snippet TEXT,
  received_at TEXT, is_read INTEGER,
  contact_id TEXT REFERENCES contacts(id), client_id TEXT REFERENCES clients(id),
  synced_at TEXT NOT NULL, UNIQUE (folder, gmail_uid)
);

-- ===== ENGINE / AGENT / GUARDRAILS =====

CREATE TABLE sync_state (
  source TEXT PRIMARY KEY,                    -- 'stripe'|'calendly'|'make'|'vercel'|'sentry'|'gmail'|'supabase'|'apollo'|'posthog'
  enabled INTEGER NOT NULL DEFAULT 1,
  interval_seconds INTEGER NOT NULL,          -- stripe 900, calendly/make/vercel/sentry 600, gmail 300, rest 3600
  cursor TEXT,                                -- Stripe event id, Calendly page token, IMAP last UID, ISO ts...
  next_due_at TEXT NOT NULL,
  last_run_at TEXT, last_success_at TEXT,
  last_error TEXT, consecutive_failures INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE agent_runs (                     -- one row per chat turn / scheduled run
  id TEXT PRIMARY KEY, trigger TEXT NOT NULL CHECK (trigger IN ('chat','schedule','manual')),
  prompt TEXT, status TEXT NOT NULL DEFAULT 'running'
    CHECK (status IN ('running','succeeded','failed','killed')),
  model TEXT, tokens_in INTEGER, tokens_out INTEGER,
  transcript_json TEXT, started_at TEXT NOT NULL, finished_at TEXT
);

CREATE TABLE agent_actions (                  -- THE audit log; write row BEFORE executing
  id TEXT PRIMARY KEY, run_id TEXT REFERENCES agent_runs(id),
  action_type TEXT NOT NULL,                  -- 'gmail_draft','stripe_payment_link','stripe_invoice_send',
                                              -- 'stripe_refund_prep','calendly_single_use_link',
                                              -- 'make_retry_dlq','vercel_redeploy','sentry_resolve', ...
  status TEXT NOT NULL DEFAULT 'executing'
    CHECK (status IN ('executing','succeeded','failed','blocked','undone')),
  actor TEXT NOT NULL DEFAULT 'agent' CHECK (actor IN ('agent','user')),
  summary TEXT NOT NULL,                      -- human-readable one-liner for the feed
  input_json TEXT, result_json TEXT, error TEXT,
  amount_cents INTEGER,                       -- set for money actions => cap checks
  undo_type TEXT NOT NULL DEFAULT 'none' CHECK (undo_type IN ('none','api_call','manual_note')),
  undo_json TEXT,                             -- e.g. {"kind":"gmail_delete_draft","draft_id":"..."} or prior Sentry status
  undone_at TEXT, created_at TEXT NOT NULL, finished_at TEXT
);

CREATE TABLE action_policies (                -- per-action-type guardrails (UI toggles)
  action_type TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 1,
  max_per_day INTEGER NOT NULL DEFAULT 10, max_amount_cents INTEGER,  -- NULL = n/a
  updated_at TEXT NOT NULL
);

CREATE TABLE settings (                       -- KV, Hook convention. kill_switch lives here.
  key TEXT PRIMARY KEY, value TEXT NOT NULL   -- 'kill_switch' => 'off'|'on'
);

-- Indexes
CREATE INDEX idx_deals_stage ON deals(stage);
CREATE INDEX idx_tasks_open ON tasks(status, due_at);
CREATE INDEX idx_invoices_status ON invoices(status, due_date);
CREATE INDEX idx_meetings_start ON meetings(start_time);
CREATE INDEX idx_alerts_open ON alerts(status, created_at);
CREATE INDEX idx_actions_feed ON agent_actions(created_at DESC);
CREATE INDEX idx_actions_caps ON agent_actions(action_type, created_at);  -- daily-cap counting
CREATE INDEX idx_emails_recv ON emails(received_at DESC);
```

Notes on intent:

- **Daily caps are derived, not stored**: `SELECT COUNT(*) FROM agent_actions WHERE action_type=? AND created_at >= date('now') AND status != 'blocked'` against `action_policies.max_per_day`. No counter table to drift.
- **Undo is data, not code paths scattered everywhere**: every reversible action writes `undo_json` at execution time; the undo endpoint dispatches on `undo_json.kind`. Irreversible actions (sent invoice) get `undo_type='manual_note'` so the feed is honest about it.
- **Mirror→audit back-references** (`created_by_action_id`, `retried_by_action_id`, etc.) let the UI show "this payment link was created by Ryvlo on Tuesday" inline in the Money module.
- Apollo/PostHog/Supabase get no dedicated tables in v1 — Apollo writes into `contacts` (`source='apollo'`), Supabase health and PostHog roll into `alerts`/agent-mediated queries, per research brief C.

## 3. Sync engine

**Scheduler: a single 30-second `setInterval` tick started from `instrumentation.ts`, driven by `sync_state.next_due_at`.** No node-cron — cadences are plain intervals, and DB-persisted due-times give crash-resume and "Sync now" for free.

```ts
// instrumentation.ts (Next.js instrumentation hook)
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startScheduler } = await import('@/lib/sync/engine');
    startScheduler(); // guards with globalThis.__ryvloScheduler to survive dev HMR double-imports
  }
}
```

**Engine loop** (`lib/sync/engine.ts`):
1. Each tick, read `sync_state` rows where `enabled=1 AND next_due_at <= now`.
2. Run due connectors **sequentially** (not parallel — total work is seconds, and it eliminates ordering questions). An in-memory `isTicking` flag prevents overlapping ticks.
3. Per connector: `try { await connector.sync(cursor) } catch` — errors never escape the loop. On success: `consecutive_failures=0`, `last_success_at=now`, `next_due_at = now + interval`. On failure: store `last_error`, increment failures, exponential backoff `next_due_at = now + interval * min(2^failures, 16)`, and after 3 consecutive failures emit an `alerts` row.
4. The nightly backup is just another `sync_state` row (`source='_backup'`, interval 86400).

**Connector contract** (`lib/sync/connectors/*.ts`): `async sync(cursor: string|null): Promise<{ cursor: string, changed: number }>`. Critical shape: **all network I/O happens first with zero DB writes; then one short synchronous `db.transaction()`** applies upserts + diff-detected `alerts` + the new cursor atomically. This keeps the (synchronous) better-sqlite3 work to milliseconds so the event loop never blocks during fetches, and makes cursor-advance crash-safe.

Per-source cursor strategy (from brief C): Stripe = last seen event id on `GET /v1/events` (hydrate only changed objects — respects the read-allocation limit); Gmail = last IMAP UID per folder; Vercel/Sentry/Make/Calendly = `since`-style timestamps or page tokens; upserts are `INSERT ... ON CONFLICT(pk) DO UPDATE`.

**Staleness for the UI:** `GET /api/sync/status` returns `sync_state` verbatim; a `SyncBadge` component renders fresh / amber (`now - last_success_at > 2×interval`) / red (`> 6×interval` or `consecutive_failures ≥ 3`, with `last_error` in a tooltip). Every module header shows its sources' badges.

**Manual "Sync now":** `POST /api/sync/run` (body: `{ source?: string }`) sets `next_due_at = now` for the source(s) and invokes the tick inline, awaiting it so the UI can refresh on response.

**Lock contention — the single-writer-process rule:**
- One shared `better-sqlite3` connection, singleton via `globalThis.__ryvloDb` in `lib/db/index.ts`, used by route handlers, server components, the sync loop, **and agent tool handlers** — which, per the Agent SDK design (brief A), execute inside the Next.js process as custom tool callbacks, not in child processes. Because better-sqlite3 is synchronous, every statement serializes on the one event loop: there is *no* intra-process contention by construction.
- If any agent work ever does run as a separate OS process (launchd job, Claude Code script), the rule is: **it never opens `ryvlo.db` directly — it calls `localhost:4000` HTTP endpoints.** One writing process, always.
- WAL + `busy_timeout=5000` are still set as a seatbelt: WAL lets external *readers* (sqlite3 CLI, Claude Code inspecting data during development, the backup API) coexist safely, and busy_timeout absorbs the rare rule violation instead of throwing `SQLITE_BUSY`.

## 4. API surface

Read pattern: **pages are React Server Components reading SQLite directly through `lib/db/queries.ts`** (no HTTP hop). Route handlers exist for client-side mutations, polling refresh, and as the single door for agent/scheduled processes. All under `app/api/`.

**Mission Control**
- `GET /api/today` — aggregate: due tasks, today's meetings, open alerts, overdue invoices, last agent actions
- `GET /api/alerts?status=new` · `POST /api/alerts/[id]/ack`

**CRM & Sales**
- `GET|POST /api/clients` · `GET|PATCH|DELETE /api/clients/[id]`
- `GET|POST /api/contacts` · `PATCH|DELETE /api/contacts/[id]`
- `GET|POST /api/deals` · `GET|PATCH|DELETE /api/deals/[id]` (PATCH `{stage}` = kanban drag; sets `stage_changed_at`)

**Projects & Delivery**
- `GET|POST /api/projects` · `GET|PATCH /api/projects/[id]` (PATCH includes linking `vercel_project_id` / `sentry_project_slug` / Make scenario ids)
- `GET|POST /api/tasks` · `PATCH|DELETE /api/tasks/[id]`

**Money** (mirrors are read-only; all writes go through agent actions)
- `GET /api/money/summary` (MRR-ish rollup, outstanding, overdue) · `GET /api/invoices` · `GET /api/payments` · `GET /api/payment-links`

**Ops**
- `GET /api/ops/automations` (scenarios + recent runs + DLQ count) · `GET /api/ops/deployments` · `GET /api/ops/issues`

**Sync**
- `GET /api/sync/status` · `POST /api/sync/run`

**Agent & Guardrails**
- `POST /api/agent/chat` — SSE stream; creates `agent_runs` row
- `POST /api/agent/action` — the one choke point all tool executions pass through: kill-switch check → `action_policies` enabled check → daily-cap count → amount cap → write `agent_actions` row → execute → update row. Returns `{status:'blocked', reason}` rather than 4xx to the agent so it can explain itself in chat.
- `GET /api/agent/actions?limit=100` (activity feed) · `POST /api/agent/actions/[id]/undo`
- `GET|PATCH /api/agent/policies` (per-type toggles + caps) · `POST /api/agent/kill-switch` (`{on:boolean}`)

**Settings / Onboarding**
- `GET|PATCH /api/settings` · `POST /api/settings/secrets` (paste-token onboarding; writes `.env.local`-style secrets store, then flips `sync_state.enabled` and triggers a first sync) · `GET /api/settings/secrets/status` (which providers configured, never echoes tokens)
- `GET|POST /api/notes` · `PATCH|DELETE /api/notes/[id]`

**Build order:** `lib/db` (connection + migrations + types) → `sync_state` + engine + Stripe connector end-to-end (proves the cursor/transaction/staleness loop) → remaining connectors (mechanical clones) → CRUD routes → agent choke point + audit feed.

### Critical Files for Implementation
- /Users/peex/Desktop/Projects/Self/Ryvlo/lib/db/index.ts — better-sqlite3 singleton (globalThis), pragmas, migration runner
- /Users/peex/Desktop/Projects/Self/Ryvlo/lib/db/migrations.ts — ordered DDL above, `PRAGMA user_version` tracking
- /Users/peex/Desktop/Projects/Self/Ryvlo/lib/sync/engine.ts — tick loop, backoff, sync_state handling, backup job
- /Users/peex/Desktop/Projects/Self/Ryvlo/lib/sync/connectors/stripe.ts — `/v1/events` cursor pattern; template for all other connectors
- /Users/peex/Desktop/Projects/Self/Ryvlo/app/api/agent/action/route.ts — guardrail choke point (kill switch, policies, caps, audit write)

Reference for conventions: /Users/peex/Desktop/Projects/Self/Hook/src/lib/db.ts (types-mirror-schema, settings KV, uuid/now helpers).