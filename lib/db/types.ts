// Types mirror the schema in migrations.ts (Hook convention). Keep in lockstep.

export type ClientStatus = "prospect" | "active" | "past";
export type DealStage = "lead" | "qualified" | "proposal" | "negotiation" | "won" | "lost";
export type ProjectType = "crm_setup" | "website" | "automation" | "other";
export type ProjectStatus = "planned" | "active" | "review" | "delivered" | "archived";
export type TaskStatus = "todo" | "doing" | "done" | "blocked";
export type AlertSeverity = "info" | "warn" | "critical";
export type AlertStatus = "new" | "acked" | "resolved";

// Open list — validated here, not by a SQL CHECK (kinds keep growing)
export type AlertKind =
  | "invoice_overdue"
  | "payment_received"
  | "deploy_failed"
  | "scenario_failed"
  | "sentry_new"
  | "meeting_soon"
  | "meeting_canceled"
  | "task_due"
  | "agent_failed"
  | "token_invalid"
  | "sync_stale"
  | "cap_reached"
  | "backup_failed"
  | "brief_ready"
  | "budget_warning";

export type RunTrigger = "chat" | "morning_brief" | "evening_wrap" | "alert_triage" | "manual";
export type RunStatus = "running" | "succeeded" | "failed" | "killed" | "interrupted";
export type ActionStatus = "pending" | "success" | "error" | "blocked" | "dry_run" | "undone";
export type UndoType = "none" | "api_call" | "manual_note";
export type AuthStatus = "ok" | "invalid" | "unconfigured";

export type ActionType =
  | "gmail_create_draft"
  | "gmail_send_email"
  | "stripe_create_payment_link"
  | "stripe_send_invoice"
  | "stripe_refund_prep"
  | "calendly_single_use_link"
  | "make_retry_dlq"
  | "vercel_redeploy"
  | "sentry_ack_issue"
  | "local_create"
  | "local_update";

export type Provider =
  | "stripe"
  | "calendly"
  | "vercel"
  | "sentry"
  | "gmail"
  | "make"
  | "supabase"
  | "apollo"
  | "posthog"
  | "cloudflare";

export interface Client {
  id: string;
  name: string;
  company: string | null;
  status: ClientStatus;
  website: string | null;
  email_domain: string | null;
  billing_email: string | null;
  notes: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Contact {
  id: string;
  client_id: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  role: string | null;
  source: "manual" | "apollo" | "gmail" | "stripe" | "calendly";
  apollo_id: string | null;
  auto_email_ok: 0 | 1;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Deal {
  id: string;
  client_id: string | null;
  contact_id: string | null;
  title: string;
  value_cents: number | null;
  currency: string;
  stage: DealStage;
  next_step: string | null;
  expected_close: string | null;
  lost_reason: string | null;
  stage_changed_at: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Project {
  id: string;
  client_id: string | null;
  deal_id: string | null;
  name: string;
  type: ProjectType | null;
  status: ProjectStatus;
  due_date: string | null;
  delivered_at: string | null;
  budget_cents: number | null;
  vercel_project_id: string | null;
  sentry_project_slug: string | null;
  make_scenario_ids_json: string | null;
  repo_path: string | null;
  notes: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Task {
  id: string;
  project_id: string | null;
  client_id: string | null;
  title: string;
  details: string | null;
  status: TaskStatus;
  priority: number;
  due_at: string | null;
  source: "manual" | "agent";
  completed_at: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Note {
  id: string;
  kind: "note" | "brief";
  title: string | null;
  body_md: string;
  entity_table: string | null;
  entity_id: string | null;
  pinned: 0 | 1;
  created_by: "user" | "agent";
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Alert {
  id: string;
  kind: AlertKind;
  severity: AlertSeverity;
  title: string;
  body: string | null;
  entity_table: string | null;
  entity_id: string | null;
  status: AlertStatus;
  created_at: string;
  acked_at: string | null;
}

export interface Invoice {
  stripe_id: string;
  client_id: string | null;
  number: string | null;
  customer_email: string | null;
  status: string | null;
  amount_due_cents: number | null;
  amount_paid_cents: number | null;
  currency: string | null;
  due_date: string | null;
  paid_at: string | null;
  hosted_invoice_url: string | null;
  raw_json: string | null;
  synced_at: string;
}

export interface PaymentLink {
  stripe_id: string;
  url: string | null;
  active: 0 | 1 | null;
  amount_cents: number | null;
  currency: string | null;
  created_by_action_id: string | null;
  raw_json: string | null;
  synced_at: string;
}

export interface Meeting {
  calendly_uri: string;
  name: string | null;
  status: string | null;
  start_time: string | null;
  end_time: string | null;
  invitee_name: string | null;
  invitee_email: string | null;
  contact_id: string | null;
  client_id: string | null;
  location_json: string | null;
  reschedule_url: string | null;
  cancel_url: string | null;
  raw_json: string | null;
  synced_at: string;
}

export interface Deployment {
  vercel_id: string;
  project_id_vercel: string | null;
  project_name: string | null;
  state: string | null;
  url: string | null;
  branch: string | null;
  commit_message: string | null;
  created_at_vercel: string | null;
  ready_at: string | null;
  redeployed_by_action_id: string | null;
  raw_json: string | null;
  synced_at: string;
}

export interface ErrorIssue {
  sentry_id: string;
  project_slug: string | null;
  title: string | null;
  culprit: string | null;
  level: string | null;
  status: string | null;
  event_count: number | null;
  user_count: number | null;
  first_seen: string | null;
  last_seen: string | null;
  permalink: string | null;
  acked_by_action_id: string | null;
  raw_json: string | null;
  synced_at: string;
}

export interface SyncState {
  source: string;
  enabled: 0 | 1;
  interval_seconds: number;
  cursor: string | null;
  next_due_at: string;
  last_run_at: string | null;
  last_success_at: string | null;
  last_error: string | null;
  consecutive_failures: number;
  auth_status: AuthStatus;
}

export interface Conversation {
  id: string;
  sdk_session_id: string | null;
  title: string | null;
  created_at: string;
  updated_at: string;
}

export interface AgentRun {
  id: string;
  conversation_id: string | null;
  trigger: RunTrigger;
  prompt: string | null;
  status: RunStatus;
  model: string | null;
  num_turns: number | null;
  cost_usd: number | null;
  tokens_in: number | null;
  tokens_out: number | null;
  summary: string | null;
  error: string | null;
  started_at: string;
  finished_at: string | null;
}

export interface AgentAction {
  id: string;
  run_id: string | null;
  action_type: ActionType;
  status: ActionStatus;
  actor: "agent" | "user";
  summary: string;
  input_json: string | null;
  result_json: string | null;
  error: string | null;
  amount_cents: number | null;
  currency: string | null;
  recipient: string | null;
  entity_ref: string | null;
  scope_key: string | null;
  undo_type: UndoType;
  undo_json: string | null;
  undone_at: string | null;
  created_at: string;
  finished_at: string | null;
}

export interface ActionPolicy {
  action_type: ActionType;
  enabled: 0 | 1;
  max_per_day: number;
  max_amount_cents: number | null;
  updated_at: string;
}

export interface Secret {
  provider: Provider;
  token: string;
  meta_json: string | null;
  status: "ok" | "invalid";
  created_at: string;
  last_verified_at: string | null;
}
