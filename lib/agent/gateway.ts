// THE action gateway — the single choke point every write tool calls (CLAUDE.md
// hard rule #1). No connector write is ever invoked outside execute().
//
// execute(ctx) runs these checks IN ORDER (design 05 §2-3, critique 1/3/4/14):
//   kill switch → policy enabled → daily cap → scoped cap → money caps
//   → currency guard → entity cooldown → recipient wall
//   → INSERT pending audit row → dry-run short-circuit → execute → finish
//
// Denials are returned as { denied:true, reason } and surfaced by the tool
// handler as a plain tool-result string — the model reports them, never retries.

import { AsyncLocalStorage } from "node:async_hooks";
import { db, uuid } from "@/lib/db";
import {
  actionsToday,
  dryRunOn,
  getPolicy,
  getSetting,
  killSwitchOn,
  lastActionForEntity,
  moneyTodayCents,
} from "@/lib/db/queries";
import { businessDaysAgoUtc, nowIso } from "@/lib/time";
import { notify } from "@/lib/notify";
import type { NotifyCategory } from "@/lib/notify";
import { redact } from "@/lib/secrets";
import type { ActionType } from "@/lib/db/types";

// ---- run context (current agent_runs id, set by the runner per query()) ----

interface RunCtx {
  runId: string;
}
const runStore = new AsyncLocalStorage<RunCtx>();

/** Runner wraps each query() iteration so tool handlers see the active runId. */
export function withRunContext<T>(runId: string, fn: () => Promise<T>): Promise<T> {
  return runStore.run({ runId }, fn);
}

/** Current run id, or null outside a run (e.g. the gateway-test script). */
export function currentRunId(): string | null {
  return runStore.getStore()?.runId ?? null;
}

// ---- types ----

export interface ActionResult {
  /** External id of the created resource (link id, issue id, …), if any. */
  externalId?: string;
  /** Structured result stored on the audit row (redacted before write). */
  data?: Record<string, unknown>;
  /** One-line human summary the feed shows. */
  summary?: string;
}

export type UndoKind =
  | "stripe_deactivate_link"
  | "stripe_void_invoice"
  | "vercel_promote_previous"
  | "sentry_unresolve"
  | "local_restore";

export interface UndoDescriptor {
  kind: UndoKind;
  /** Payload the undo dispatcher needs (link id / issue id / restore spec). */
  [key: string]: unknown;
}

export interface ExecuteCtx {
  actionType: ActionType;
  /** One-line summary for the audit row + feed (no secrets). */
  summary: string;
  /** Zod-validated tool input, stored (redacted) for the feed. */
  input?: unknown;
  amountCents?: number;
  currency?: string;
  recipient?: string;
  /** e.g. 'invoice:in_123' — per-entity cooldown key. */
  entityRef?: string;
  /** e.g. a Make scenario id — scoped cap key. */
  scopeKey?: string;
  /** Per-scope cap (e.g. 3 retries/scenario/day). Requires scopeKey. */
  scopeCapPerDay?: number;
  /** Cooldown window in business days for entityRef (default 3 where set). */
  cooldownBusinessDays?: number;
  /** Recipient must have contacts.auto_email_ok=1 (gmail send wall). */
  requireSendEligible?: boolean;
  /** The actual REST/local mutation. Only called past every guard + not dry-run. */
  exec: () => Promise<ActionResult>;
  undo?: UndoDescriptor;
  /** Notify category for executed (non-dry-run) external actions. */
  notifyCategory?: NotifyCategory;
}

export interface GatewayResult {
  denied?: boolean;
  reason?: string;
  status: "success" | "error" | "blocked" | "dry_run";
  actionId: string | null;
  summary: string;
}

function deny(reason: string): GatewayResult {
  return { denied: true, reason, status: "blocked", actionId: null, summary: reason };
}

/**
 * Write a 'blocked' audit row for a denied action. Without this, a denial returns
 * BEFORE any agent_actions INSERT, so the PostToolUse hook's latestActionForRun()
 * resolves the PREVIOUS write's row and mislabels this blocked tool's chip. With
 * a real row, the hook's existing 'blocked' branch resolves the correct chip.
 */
function recordBlocked(ctx: ExecuteCtx, runId: string | null, reason: string): GatewayResult {
  const actionId = uuid();
  try {
    db.prepare(
      `INSERT INTO agent_actions
         (id, run_id, action_type, status, actor, summary, input_json,
          amount_cents, currency, recipient, entity_ref, scope_key,
          undo_type, undo_json, created_at, finished_at)
       VALUES (?, ?, ?, 'blocked', 'agent', ?, ?, ?, ?, ?, ?, ?, 'none', NULL, ?, ?)`
    ).run(
      actionId,
      runId,
      ctx.actionType,
      redact(reason).slice(0, 500),
      ctx.input !== undefined ? redact(JSON.stringify(ctx.input)) : null,
      ctx.amountCents ?? null,
      ctx.amountCents != null ? (ctx.currency ?? getSetting("default_currency") ?? "USD") : null,
      ctx.recipient ?? null,
      ctx.entityRef ?? null,
      ctx.scopeKey ?? null,
      nowIso(),
      nowIso()
    );
  } catch {
    // Auditing a denial must never itself break the run — fall back to no row.
    return { denied: true, reason, status: "blocked", actionId: null, summary: reason };
  }
  return { denied: true, reason, status: "blocked", actionId, summary: reason };
}

// ---- the choke point ----

export async function execute(ctx: ExecuteCtx): Promise<GatewayResult> {
  const runId = currentRunId();
  const defaultCurrency = getSetting("default_currency") ?? "USD";
  const currency = ctx.currency ?? defaultCurrency;
  // Every denial below records a 'blocked' audit row so the live-feed chip
  // correlates to THIS action (not the prior write's row).
  const blocked = (reason: string) => recordBlocked(ctx, runId, reason);

  // 1. Kill switch — read fresh from SQLite, no cache.
  if (killSwitchOn()) return blocked("Ryvlo is paused (kill switch is engaged).");

  // 2. Policy enabled.
  const policy = getPolicy(ctx.actionType);
  if (!policy || !policy.enabled) return blocked(`${ctx.actionType} is disabled in settings.`);

  // 3. Daily cap (COUNT of counted rows today for this type).
  const usedToday = actionsToday(ctx.actionType);
  if (usedToday >= policy.max_per_day) {
    return blocked(`Daily cap reached for ${ctx.actionType} (${usedToday}/${policy.max_per_day}).`);
  }

  // 4. Scoped cap (e.g. 3/scenario/day). Requires scopeKey + scopeCapPerDay.
  if (ctx.scopeKey && ctx.scopeCapPerDay != null) {
    const usedScoped = actionsToday(ctx.actionType, ctx.scopeKey);
    if (usedScoped >= ctx.scopeCapPerDay) {
      return blocked(
        `Scoped cap reached for ${ctx.actionType} on ${ctx.scopeKey} (${usedScoped}/${ctx.scopeCapPerDay}/day).`
      );
    }
  }

  // 5. Money caps — per-action (policy.max_amount_cents) + per-day (setting).
  if (ctx.amountCents != null) {
    if (policy.max_amount_cents != null && ctx.amountCents > policy.max_amount_cents) {
      return blocked(
        `Amount ${(ctx.amountCents / 100).toFixed(2)} exceeds per-action cap ${(policy.max_amount_cents / 100).toFixed(2)} for ${ctx.actionType}.`
      );
    }
    const dayCap = Number(getSetting("money_max_per_day_cents") ?? "0");
    if (dayCap > 0) {
      const spent = moneyTodayCents();
      if (spent + ctx.amountCents > dayCap) {
        return blocked(
          `Daily money cap would be exceeded: ${(spent / 100).toFixed(2)} + ${(ctx.amountCents / 100).toFixed(2)} > ${(dayCap / 100).toFixed(2)}.`
        );
      }
    }
  }

  // 6. Currency guard — any money action in a non-default currency is denied
  //    (critique #14: mixed-currency SUM caps are meaningless in v1).
  if (ctx.amountCents != null && currency.toUpperCase() !== defaultCurrency.toUpperCase()) {
    return blocked(
      `Currency ${currency} ≠ default ${defaultCurrency}. Multi-currency money actions are denied; prepare it for Jie instead.`
    );
  }

  // 7. Entity cooldown — one action per entity per N business days (critique #4:
  //    no double-chasing the same invoice day after day).
  if (ctx.entityRef) {
    const windowDays = ctx.cooldownBusinessDays ?? 3;
    const last = lastActionForEntity(ctx.actionType, ctx.entityRef);
    if (last) {
      const cutoff = businessDaysAgoUtc(windowDays);
      if (last.created_at >= cutoff) {
        return blocked(
          `Cooldown: ${ctx.actionType} already done for ${ctx.entityRef} within the last ${windowDays} business days.`
        );
      }
    }
  }

  // 8. Recipient wall — direct send only to contacts marked auto_email_ok=1 in
  //    the UI (CLAUDE.md #8). The model cannot override this; non-eligible
  //    recipients must be denied so the caller drafts instead.
  if (ctx.requireSendEligible) {
    if (!ctx.recipient) return blocked("No recipient — cannot send. Create a draft instead.");
    const ok = db
      .prepare(
        `SELECT 1 FROM contacts
         WHERE lower(email) = lower(?) AND auto_email_ok = 1 AND deleted_at IS NULL
         LIMIT 1`
      )
      .get(ctx.recipient) as { 1: number } | undefined;
    if (!ok) {
      return blocked(
        `Recipient ${ctx.recipient} is not marked send-eligible (auto_email_ok). Create a draft for Jie instead.`
      );
    }
  }

  // 9. INSERT the pending audit row BEFORE any network call — a crash mid-action
  //    stays visible (status='pending'), never silently lost.
  const actionId = uuid();
  const createdAt = nowIso();
  const inputJson = ctx.input !== undefined ? redact(JSON.stringify(ctx.input)) : null;
  db.prepare(
    `INSERT INTO agent_actions
       (id, run_id, action_type, status, actor, summary, input_json,
        amount_cents, currency, recipient, entity_ref, scope_key,
        undo_type, undo_json, created_at)
     VALUES (?, ?, ?, 'pending', 'agent', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    actionId,
    runId,
    ctx.actionType,
    redact(ctx.summary).slice(0, 500),
    inputJson,
    ctx.amountCents ?? null,
    ctx.amountCents != null ? currency : null,
    ctx.recipient ?? null,
    ctx.entityRef ?? null,
    ctx.scopeKey ?? null,
    ctx.undo ? "api_call" : "none",
    null,
    createdAt
  );

  // 10. Dry-run short-circuit — logs, never executes (design 05 §2).
  if (dryRunOn()) {
    const summary = `DRY RUN — would have: ${ctx.summary}`;
    db.prepare(
      "UPDATE agent_actions SET status = 'dry_run', summary = ?, finished_at = ? WHERE id = ?"
    ).run(redact(summary).slice(0, 500), nowIso(), actionId);
    return { status: "dry_run", actionId, summary };
  }

  // 11. Execute the real mutation.
  try {
    const result = await ctx.exec();
    const finalSummary = redact(result.summary ?? ctx.summary).slice(0, 500);
    const resultJson = result.data ? redact(JSON.stringify(result.data)) : null;
    const undoJson = buildUndoJson(ctx.undo, result);
    db.prepare(
      `UPDATE agent_actions
         SET status = 'success', summary = ?, result_json = ?, entity_ref = COALESCE(entity_ref, ?),
             undo_type = ?, undo_json = ?, finished_at = ?
       WHERE id = ?`
    ).run(
      finalSummary,
      resultJson,
      result.externalId ? `${ctx.actionType}:${result.externalId}` : null,
      ctx.undo ? "api_call" : "none",
      undoJson,
      nowIso(),
      actionId
    );

    // Notify on executed (non-dry-run) external actions.
    if (ctx.notifyCategory) {
      notify(ctx.notifyCategory, ctx.actionType, finalSummary);
    }
    return { status: "success", actionId, summary: finalSummary };
  } catch (e) {
    const err = redact(e instanceof Error ? e.message : String(e)).slice(0, 1000);
    db.prepare(
      "UPDATE agent_actions SET status = 'error', error = ?, finished_at = ? WHERE id = ?"
    ).run(err, nowIso(), actionId);
    return { status: "error", actionId, summary: `Failed: ${err}` };
  }
}

function buildUndoJson(undo: UndoDescriptor | undefined, result: ActionResult): string | null {
  if (!undo) return null;
  // Fill in the external id captured at execution time if the descriptor needs it.
  const merged: UndoDescriptor = { ...undo };
  if (result.externalId && merged.externalId === undefined) merged.externalId = result.externalId;
  return JSON.stringify(merged);
}

// ---- undo dispatch (POST /api/actions/[id]/undo → here) ----

export interface UndoOutcome {
  ok: boolean;
  message: string;
}

/**
 * Reverse a previously-executed action. Dispatches on undo_json.kind. Only the
 * verified-clean kinds are wired (CLAUDE.md #9); everything else is a no-op note.
 */
export async function undo(actionId: string): Promise<UndoOutcome> {
  const row = db
    .prepare(
      "SELECT id, action_type, status, undo_type, undo_json, undone_at, input_json FROM agent_actions WHERE id = ?"
    )
    .get(actionId) as
    | {
        id: string;
        action_type: ActionType;
        status: string;
        undo_type: string;
        undo_json: string | null;
        undone_at: string | null;
        input_json: string | null;
      }
    | undefined;

  if (!row) return { ok: false, message: "Action not found." };
  if (row.undone_at) return { ok: false, message: "Already undone." };
  if (row.status !== "success")
    return { ok: false, message: `Cannot undo an action in status '${row.status}'.` };
  if (row.undo_type === "none" || !row.undo_json)
    return { ok: false, message: "This action has no undo." };

  let desc: UndoDescriptor;
  try {
    desc = JSON.parse(row.undo_json) as UndoDescriptor;
  } catch {
    return { ok: false, message: "Corrupt undo descriptor." };
  }

  let message: string;
  try {
    switch (desc.kind) {
      case "stripe_deactivate_link": {
        const { stripeDeactivatePaymentLink } = await import("@/lib/connectors/stripe");
        const linkId = String(desc.externalId ?? desc.linkId ?? "");
        if (!linkId) return { ok: false, message: "No payment link id to deactivate." };
        await stripeDeactivatePaymentLink(linkId);
        message = `Deactivated payment link ${linkId}.`;
        break;
      }
      case "stripe_void_invoice": {
        const { stripeVoidInvoice } = await import("@/lib/connectors/stripe");
        const invoiceId = String(desc.externalId ?? desc.invoiceId ?? "");
        if (!invoiceId) return { ok: false, message: "No invoice id to void." };
        await stripeVoidInvoice(invoiceId);
        // Honest copy (finding 12): voiding notifies the client via Stripe.
        message = `Voided invoice ${invoiceId}. Note: Stripe emails the client when an invoice is voided.`;
        break;
      }
      case "vercel_promote_previous": {
        const { vercelRollback } = await import("@/lib/connectors/vercel");
        const projectId = String(desc.projectId ?? "");
        const previousDeploymentId = String(desc.previousDeploymentId ?? "");
        if (!projectId || !previousDeploymentId) {
          return { ok: false, message: "No previous deployment captured to roll back to." };
        }
        await vercelRollback(projectId, previousDeploymentId);
        message = `Rolled production back to deployment ${previousDeploymentId}.`;
        break;
      }
      case "sentry_unresolve": {
        const { sentryUnresolveIssue } = await import("@/lib/connectors/sentry");
        const issueId = String(desc.externalId ?? desc.issueId ?? "");
        if (!issueId) return { ok: false, message: "No Sentry issue id to unresolve." };
        await sentryUnresolveIssue(issueId);
        message = `Reopened Sentry issue ${issueId}.`;
        break;
      }
      case "local_restore": {
        message = restoreLocal(desc);
        break;
      }
      default:
        return { ok: false, message: `Unknown undo kind '${(desc as { kind: string }).kind}'.` };
    }
  } catch (e) {
    return { ok: false, message: redact(e instanceof Error ? e.message : String(e)) };
  }

  db.prepare(
    "UPDATE agent_actions SET status = 'undone', undone_at = ? WHERE id = ?"
  ).run(nowIso(), actionId);
  return { ok: true, message };
}

/**
 * Undo a local CRUD action: restore a soft-deleted row, or revert a column to
 * its prior value. The descriptor carries `{ table, id, prev }`:
 *   - prev === { __created: true } → soft-delete the row we created.
 *   - prev === { field: value, … } → write those columns back (restore prior).
 */
function restoreLocal(desc: UndoDescriptor): string {
  const table = String(desc.table ?? "");
  const id = String(desc.id ?? "");
  const prev = (desc.prev ?? {}) as Record<string, unknown>;
  // Soft-deletable source-of-truth tables key off `id` and have updated_at.
  const SOFT_DELETE = new Set(["tasks", "deals", "clients", "contacts", "notes"]);
  // Mirror tables we may restore a link on key off their own PK and have no updated_at.
  const MIRROR_PK: Record<string, string> = { invoices: "stripe_id", meetings: "calendly_uri" };
  if (!id) return "Nothing to restore.";

  if (SOFT_DELETE.has(table)) {
    if (prev.__created === true) {
      db.prepare(`UPDATE ${table} SET deleted_at = ?, updated_at = ? WHERE id = ?`).run(
        nowIso(),
        nowIso(),
        id
      );
      return `Removed the ${table.replace(/s$/, "")} Ryvlo created.`;
    }
    const cols = Object.keys(prev).filter((c) => /^[a-z_]+$/.test(c));
    if (!cols.length) return "No previous values to restore.";
    const setSql = cols.map((c) => `${c} = ?`).join(", ");
    const params = cols.map((c) => prev[c] as unknown);
    db.prepare(`UPDATE ${table} SET ${setSql}, updated_at = ? WHERE id = ?`).run(
      ...params,
      nowIso(),
      id
    );
    return `Restored previous values on ${table.replace(/s$/, "")} ${id}.`;
  }

  // Mirror link restore (link_mirror_to_client undo): only the client_id link.
  const pk = MIRROR_PK[table];
  if (pk) {
    const prevClient = (prev.client_id ?? null) as string | null;
    db.prepare(`UPDATE ${table} SET client_id = ? WHERE ${pk} = ?`).run(prevClient, id);
    return `Reverted ${table.replace(/s$/, "")} link.`;
  }

  return "Nothing to restore.";
}
