// Canonical Ryvlo schema — the single source of truth (docs/design/04 merged with
// 05's gateway semantics + 07/08 critique fixes). Ordered migrations; on boot,
// every entry above PRAGMA user_version runs in one transaction, then the
// version is bumped. Never edit a shipped migration — append a new one.

export const migrations: string[] = [
  // ===== v1: full Phase 1 schema =====
  `
-- ============ SOURCE OF TRUTH (Ryvlo owns; sync never edits) ============

CREATE TABLE clients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  company TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('prospect','active','past')),
  website TEXT,
  email_domain TEXT,             -- used by the matcher; free-mail domains never match
  billing_email TEXT,            -- UI-confirmed; money actions require it
  notes TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE contacts (
  id TEXT PRIMARY KEY,
  client_id TEXT REFERENCES clients(id),
  name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  role TEXT,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','apollo','gmail','stripe','calendly')),
  apollo_id TEXT,
  auto_email_ok INTEGER NOT NULL DEFAULT 0,  -- ONLY the UI may set this; gateway send-wall
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE deals (
  id TEXT PRIMARY KEY,
  client_id TEXT REFERENCES clients(id),
  contact_id TEXT REFERENCES contacts(id),
  title TEXT NOT NULL,
  value_cents INTEGER,
  currency TEXT NOT NULL DEFAULT 'USD',
  stage TEXT NOT NULL DEFAULT 'lead'
    CHECK (stage IN ('lead','qualified','proposal','negotiation','won','lost')),
  next_step TEXT,
  expected_close TEXT,
  lost_reason TEXT,
  stage_changed_at TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  client_id TEXT REFERENCES clients(id),
  deal_id TEXT REFERENCES deals(id),
  name TEXT NOT NULL,
  type TEXT CHECK (type IN ('crm_setup','website','automation','other')),
  status TEXT NOT NULL DEFAULT 'planned'
    CHECK (status IN ('planned','active','review','delivered','archived')),
  due_date TEXT,
  delivered_at TEXT,
  budget_cents INTEGER,
  vercel_project_id TEXT,
  sentry_project_slug TEXT,
  make_scenario_ids_json TEXT,
  repo_path TEXT,
  notes TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES projects(id),
  client_id TEXT REFERENCES clients(id),
  title TEXT NOT NULL,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','doing','done','blocked')),
  priority INTEGER NOT NULL DEFAULT 1,
  due_at TEXT,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','agent')),
  completed_at TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE notes (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'note' CHECK (kind IN ('note','brief')),
  title TEXT,
  body_md TEXT NOT NULL,
  entity_table TEXT,
  entity_id TEXT,
  pinned INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL DEFAULT 'user' CHECK (created_by IN ('user','agent')),
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- kind has NO CHECK (open list, validated in TypeScript — completeness critique #4)
CREATE TABLE alerts (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info','warn','critical')),
  title TEXT NOT NULL,
  body TEXT,
  entity_table TEXT,
  entity_id TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','acked','resolved')),
  created_at TEXT NOT NULL,
  acked_at TEXT
);
-- one OPEN alert per condition; INSERT OR IGNORE keeps sync transactions safe (critique #13)
CREATE UNIQUE INDEX idx_alerts_open_unique
  ON alerts(kind, entity_table, entity_id) WHERE status != 'resolved';

-- ============ MIRRORS (external id = PK; sync upserts blindly) ============

CREATE TABLE invoices (
  stripe_id TEXT PRIMARY KEY,
  client_id TEXT REFERENCES clients(id),
  number TEXT,
  customer_email TEXT,
  status TEXT,                   -- draft|open|paid|void|uncollectible
  amount_due_cents INTEGER,
  amount_paid_cents INTEGER,
  currency TEXT,
  due_date TEXT,
  paid_at TEXT,
  hosted_invoice_url TEXT,
  raw_json TEXT,
  synced_at TEXT NOT NULL
);

CREATE TABLE payment_links (
  stripe_id TEXT PRIMARY KEY,
  url TEXT,
  active INTEGER,
  amount_cents INTEGER,
  currency TEXT,
  created_by_action_id TEXT,
  raw_json TEXT,
  synced_at TEXT NOT NULL
);

CREATE TABLE meetings (
  calendly_uri TEXT PRIMARY KEY,
  name TEXT,
  status TEXT,                   -- active|canceled
  start_time TEXT,
  end_time TEXT,
  invitee_name TEXT,
  invitee_email TEXT,
  contact_id TEXT REFERENCES contacts(id),
  client_id TEXT REFERENCES clients(id),
  location_json TEXT,
  reschedule_url TEXT,
  cancel_url TEXT,
  raw_json TEXT,
  synced_at TEXT NOT NULL
);

CREATE TABLE automation_scenarios (
  make_id TEXT PRIMARY KEY,
  name TEXT,
  is_active INTEGER,
  project_id TEXT REFERENCES projects(id),
  client_id TEXT REFERENCES clients(id),
  raw_json TEXT,
  synced_at TEXT NOT NULL
);

CREATE TABLE automation_runs (
  make_execution_id TEXT PRIMARY KEY,
  scenario_id TEXT,
  status TEXT,                   -- success|warning|error|incomplete
  started_at TEXT,
  finished_at TEXT,
  operations INTEGER,
  dlq_id TEXT,
  retried_by_action_id TEXT,
  raw_json TEXT,
  synced_at TEXT NOT NULL
);

CREATE TABLE deployments (
  vercel_id TEXT PRIMARY KEY,
  project_id_vercel TEXT,
  project_name TEXT,
  state TEXT,                    -- READY|ERROR|BUILDING|QUEUED|CANCELED
  url TEXT,
  branch TEXT,
  commit_message TEXT,
  created_at_vercel TEXT,
  ready_at TEXT,
  redeployed_by_action_id TEXT,
  raw_json TEXT,
  synced_at TEXT NOT NULL
);

CREATE TABLE error_issues (
  sentry_id TEXT PRIMARY KEY,
  project_slug TEXT,
  title TEXT,
  culprit TEXT,
  level TEXT,
  status TEXT,                   -- unresolved|resolved|ignored
  event_count INTEGER,
  user_count INTEGER,
  first_seen TEXT,
  last_seen TEXT,
  permalink TEXT,
  acked_by_action_id TEXT,
  raw_json TEXT,
  synced_at TEXT NOT NULL
);

-- ============ ENGINE / AGENT / GUARDRAILS ============

CREATE TABLE sync_state (
  source TEXT PRIMARY KEY,       -- 'stripe'|'calendly'|'vercel'|'sentry'|'_backup'|'_agent_morning_brief'|...
  enabled INTEGER NOT NULL DEFAULT 1,
  interval_seconds INTEGER NOT NULL,
  cursor TEXT,
  next_due_at TEXT NOT NULL,
  last_run_at TEXT,
  last_success_at TEXT,
  last_error TEXT,
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  auth_status TEXT NOT NULL DEFAULT 'ok' CHECK (auth_status IN ('ok','invalid','unconfigured'))
);

CREATE TABLE conversations (
  id TEXT PRIMARY KEY,
  sdk_session_id TEXT,
  title TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE agent_runs (
  id TEXT PRIMARY KEY,
  conversation_id TEXT REFERENCES conversations(id),
  trigger TEXT NOT NULL CHECK (trigger IN ('chat','morning_brief','evening_wrap','alert_triage','manual')),
  prompt TEXT,
  status TEXT NOT NULL DEFAULT 'running'
    CHECK (status IN ('running','succeeded','failed','killed','interrupted')),
  model TEXT,
  num_turns INTEGER,
  cost_usd REAL,
  tokens_in INTEGER,
  tokens_out INTEGER,
  summary TEXT,
  error TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT
);

-- THE audit log. Row INSERTed with status='pending' BEFORE any network call.
CREATE TABLE agent_actions (
  id TEXT PRIMARY KEY,
  run_id TEXT REFERENCES agent_runs(id),
  action_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','success','error','blocked','dry_run','undone')),
  actor TEXT NOT NULL DEFAULT 'agent' CHECK (actor IN ('agent','user')),
  summary TEXT NOT NULL,
  input_json TEXT,
  result_json TEXT,
  error TEXT,
  amount_cents INTEGER,
  currency TEXT,
  recipient TEXT,
  entity_ref TEXT,               -- e.g. 'invoice:in_123' — per-entity cooldowns (critique #4)
  scope_key TEXT,                -- e.g. make scenario id — scoped caps
  undo_type TEXT NOT NULL DEFAULT 'none' CHECK (undo_type IN ('none','api_call','manual_note')),
  undo_json TEXT,
  undone_at TEXT,
  created_at TEXT NOT NULL,
  finished_at TEXT
);

-- every tool call (reads included), written by PreToolUse/PostToolUse hooks
CREATE TABLE agent_events (
  id TEXT PRIMARY KEY,
  run_id TEXT,
  tool_name TEXT NOT NULL,
  phase TEXT NOT NULL CHECK (phase IN ('pre','post','error')),
  payload_json TEXT,
  duration_ms INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE action_policies (
  action_type TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 1,
  max_per_day INTEGER NOT NULL DEFAULT 10,
  max_amount_cents INTEGER,      -- NULL = not a money action
  updated_at TEXT NOT NULL
);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- tokens; never readable by any agent tool; redact() on every log writer
CREATE TABLE secrets (
  provider TEXT PRIMARY KEY,
  token TEXT NOT NULL,
  meta_json TEXT,                -- org slug / zone url / team id discovered after token test
  status TEXT NOT NULL DEFAULT 'ok' CHECK (status IN ('ok','invalid')),
  created_at TEXT NOT NULL,
  last_verified_at TEXT
);

-- ============ INDEXES ============
CREATE INDEX idx_contacts_email ON contacts(email);
CREATE INDEX idx_deals_stage ON deals(stage) WHERE deleted_at IS NULL;
CREATE INDEX idx_tasks_open ON tasks(status, due_at) WHERE deleted_at IS NULL;
CREATE INDEX idx_invoices_status ON invoices(status, due_date);
CREATE INDEX idx_meetings_start ON meetings(start_time);
CREATE INDEX idx_alerts_feed ON alerts(status, created_at);
CREATE INDEX idx_actions_feed ON agent_actions(created_at DESC);
CREATE INDEX idx_actions_caps ON agent_actions(action_type, created_at);
CREATE INDEX idx_actions_entity ON agent_actions(entity_ref, action_type, created_at);
CREATE INDEX idx_events_run ON agent_events(run_id, created_at);

-- ============ SEED ============
INSERT INTO settings (key, value) VALUES
  ('kill_switch', 'off'),
  ('dry_run', 'on'),
  ('dry_run_started_at', ''),
  ('onboarding_complete', '0'),
  ('default_currency', 'USD'),
  ('timezone', ''),
  ('money_max_per_day_cents', '1000000'),
  ('agent_runs_per_hour', '6'),
  ('monthly_budget_usd', '50'),
  ('chat_model', 'sonnet'),
  ('brief_model', 'opus'),
  ('brief_hour', '8'),
  ('wrap_hour', '18'),
  ('quiet_hours', '22-7'),
  ('notify_sends', 'on'),
  ('notify_critical', 'on'),
  ('notify_failures', 'on'),
  ('notify_brief', 'on');

INSERT INTO action_policies (action_type, enabled, max_per_day, max_amount_cents, updated_at) VALUES
  ('gmail_create_draft',        1, 30, NULL,   strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('gmail_send_email',          0, 10, NULL,   strftime('%Y-%m-%dT%H:%M:%fZ','now')),  -- Phase 2: off until inbox mirror + auto_email_ok flow
  ('stripe_create_payment_link',1, 10, 500000, strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('stripe_send_invoice',       0, 10, 500000, strftime('%Y-%m-%dT%H:%M:%fZ','now')),  -- Phase 2
  ('stripe_refund_prep',        1,  5, 500000, strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('calendly_single_use_link',  1, 20, NULL,   strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('make_retry_dlq',            0,  9, NULL,   strftime('%Y-%m-%dT%H:%M:%fZ','now')),  -- Phase 2; scoped 3/scenario/day in gateway
  ('vercel_redeploy',           0,  9, NULL,   strftime('%Y-%m-%dT%H:%M:%fZ','now')),  -- Phase 2; scoped 3/project/day in gateway
  ('sentry_ack_issue',          1, 30, NULL,   strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('local_create',              1, 200, NULL,  strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('local_update',              1, 200, NULL,  strftime('%Y-%m-%dT%H:%M:%fZ','now'));

INSERT INTO sync_state (source, enabled, interval_seconds, next_due_at, auth_status) VALUES
  ('stripe',   0, 900,  strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'unconfigured'),
  ('calendly', 0, 600,  strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'unconfigured'),
  ('vercel',   0, 600,  strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'unconfigured'),
  ('sentry',   0, 600,  strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'unconfigured'),
  ('_backup',  1, 86400, strftime('%Y-%m-%dT%H:%M:%fZ','now', '+1 day'), 'ok');
`,
  // ===== v2: Phase-2 Make sync, auth rate-limiting, demo-data tracking =====
  `
-- login attempt log for rate-limiting / lockout
CREATE TABLE auth_attempts (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  ok INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_auth_attempts_at ON auth_attempts(at);

-- precise tracking of demo/sample rows so "Clear sample data" removes exactly them
CREATE TABLE demo_rows (
  table_name TEXT NOT NULL,
  row_id TEXT NOT NULL
);
CREATE INDEX idx_demo_rows ON demo_rows(table_name);

-- Make.com becomes a syncable source (Phase 2), disabled until a token is added
INSERT OR IGNORE INTO sync_state (source, enabled, interval_seconds, next_due_at, auth_status)
VALUES ('make', 0, 600, strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'unconfigured');
`,
  // ===== v3: enable Phase-2 actions =====
  // The agent may now PREPARE these (send invoice/email, retry scenario,
  // redeploy). They stay safe behind the dry_run flag (ships 'on'), the
  // per-action caps, the recipient wall (gmail_send needs contacts.auto_email_ok),
  // and a configured token — so nothing executes for real until the owner turns
  // dry-run off in Settings. Enabling the toggles just lets Ryvlo show, in the
  // Activity feed, exactly what it would do.
  `
UPDATE action_policies
SET enabled = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE action_type IN ('gmail_send_email','stripe_send_invoice','make_retry_dlq','vercel_redeploy');
`,
];
