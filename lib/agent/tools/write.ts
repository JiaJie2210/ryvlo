// Write tools for the 'ryvlo' MCP server. EVERY external/local mutation routes
// through gateway.execute() — no connector write is called directly here
// (CLAUDE.md #1). Descriptions are prescriptive about WHEN to act (design 05 §2:
// current models under-reach for tools). Denials come back as gateway results
// the handler returns verbatim — the model reports them and does not retry.

import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { db, uuid } from "@/lib/db";
import { nowIso } from "@/lib/time";
import { execute, type ActionResult, type GatewayResult } from "@/lib/agent/gateway";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

// ---- result helpers ----

function text(s: string): CallToolResult {
  return { content: [{ type: "text", text: s }] };
}

/** Render a gateway outcome (success / dry_run / blocked / error) as a tool result. */
function fromGateway(g: GatewayResult): CallToolResult {
  if (g.denied || g.status === "blocked") {
    return text(`DENIED: ${g.reason ?? g.summary}`);
  }
  if (g.status === "error") {
    return { content: [{ type: "text", text: g.summary }], isError: true };
  }
  // success | dry_run
  return text(g.summary);
}

// ---- Stripe payment link ----

const stripeCreatePaymentLink = tool(
  "stripe_create_payment_link",
  `Create a Stripe payment link for a known client. Call this when Jie asks to bill a client or send a payment link, or during a brief when an invoice is owed and a link would help collection. Amount is in CENTS (e.g. 120000 = $1,200). Only against an existing client; never invent one. The per-action and daily money caps and the single default currency are enforced server-side — if denied, tell Jie the reason instead of retrying or splitting the amount.`,
  {
    client_id: z.string().describe("clients.id this bill is for (look it up with ryvlo-data)"),
    amount_cents: z.number().int().positive().describe("amount in cents"),
    currency: z.string().length(3).default("USD").describe("ISO currency, must equal the default"),
    description: z.string().min(1).max(200).describe("what the payment is for (client-visible)"),
  },
  async (args): Promise<CallToolResult> => {
    const client = db
      .prepare("SELECT id, name FROM clients WHERE id = ? AND deleted_at IS NULL")
      .get(args.client_id) as { id: string; name: string } | undefined;
    if (!client) return text(`DENIED: no client ${args.client_id}.`);

    const g = await execute({
      actionType: "stripe_create_payment_link",
      summary: `Payment link $${(args.amount_cents / 100).toFixed(2)} → ${client.name}: ${args.description}`,
      input: args,
      amountCents: args.amount_cents,
      currency: args.currency,
      recipient: client.name,
      entityRef: `client:${client.id}`,
      notifyCategory: "sends",
      exec: async (): Promise<ActionResult> => {
        const { stripeCreatePaymentLink: create } = await import("@/lib/connectors/stripe");
        const r = await create({
          amountCents: args.amount_cents,
          currency: args.currency,
          description: args.description,
        });
        return {
          externalId: r.id,
          data: { url: r.url, id: r.id },
          summary: `Payment link $${(args.amount_cents / 100).toFixed(2)} for ${client.name}: ${r.url}`,
        };
      },
      undo: { kind: "stripe_deactivate_link" },
    });
    return fromGateway(g);
  }
);

// ---- Stripe refund prepare-only (NEVER calls Stripe) ----

const stripePrepareRefund = tool(
  "stripe_prepare_refund",
  `PREPARE a refund for Jie to execute himself — this NEVER calls Stripe and never moves money. Call it when a refund is clearly warranted (duplicate charge, agreed cancellation) so Jie has a prefilled item on the Money page. Amount in cents. It only writes an audit row; there is nothing to undo.`,
  {
    invoice_or_charge_id: z.string().describe("Stripe invoice or charge id being refunded"),
    amount_cents: z.number().int().positive().describe("amount to refund, in cents"),
    reason: z.string().min(1).max(200).describe("why a refund is warranted"),
  },
  async (args): Promise<CallToolResult> => {
    const g = await execute({
      actionType: "stripe_refund_prep",
      summary: `Prepared refund $${(args.amount_cents / 100).toFixed(2)} on ${args.invoice_or_charge_id}: ${args.reason}`,
      input: args,
      amountCents: args.amount_cents,
      entityRef: `charge:${args.invoice_or_charge_id}`,
      // No exec network call — prepare-only writes the audit row and stops.
      exec: async (): Promise<ActionResult> => ({
        summary: `Prepared refund $${(args.amount_cents / 100).toFixed(2)} on ${args.invoice_or_charge_id} — execute it from the Money page.`,
      }),
    });
    return fromGateway(g);
  }
);

// ---- Calendly single-use link ----

const calendlySingleUseLink = tool(
  "calendly_create_single_use_link",
  `Create a single-use Calendly scheduling link (good for one booking). Call this when Jie wants to offer a specific person a time to book, e.g. a discovery call. The link self-limits to one booking. No undo is needed.`,
  {
    purpose: z.string().min(1).max(120).describe("what the meeting is for, for the audit feed"),
    for_name: z.string().max(120).optional().describe("who the link is for (optional, feed only)"),
  },
  async (args): Promise<CallToolResult> => {
    const g = await execute({
      actionType: "calendly_single_use_link",
      summary: `Single-use booking link${args.for_name ? ` for ${args.for_name}` : ""}: ${args.purpose}`,
      input: args,
      notifyCategory: "sends",
      exec: async (): Promise<ActionResult> => {
        const { calendlyCreateSingleUseLink } = await import("@/lib/connectors/calendly");
        const r = await calendlyCreateSingleUseLink();
        return {
          externalId: r.bookingUrl,
          data: { bookingUrl: r.bookingUrl },
          summary: `Single-use booking link${args.for_name ? ` for ${args.for_name}` : ""}: ${r.bookingUrl}`,
        };
      },
    });
    return fromGateway(g);
  }
);

// ---- Sentry acknowledge (resolve) issue ----

const sentryAckIssue = tool(
  "sentry_ack_issue",
  `Acknowledge (resolve) a Sentry issue. Call this when an error issue is understood, already fixed/deployed, or noise that Jie wants cleared. Pass the Sentry issue id from ryvlo-data or the snapshot. This is reversible — the feed offers Undo (reopen).`,
  {
    issue_id: z.string().describe("Sentry issue id (sentry_id) to resolve"),
    note: z.string().max(200).optional().describe("why it's being acked (feed only)"),
  },
  async (args): Promise<CallToolResult> => {
    const issue = db
      .prepare("SELECT sentry_id, title FROM error_issues WHERE sentry_id = ?")
      .get(args.issue_id) as { sentry_id: string; title: string | null } | undefined;
    const label = issue?.title ?? args.issue_id;
    const g = await execute({
      actionType: "sentry_ack_issue",
      summary: `Acked Sentry issue: ${label}${args.note ? ` — ${args.note}` : ""}`,
      input: args,
      entityRef: `sentry:${args.issue_id}`,
      notifyCategory: "failures",
      exec: async (): Promise<ActionResult> => {
        const { sentryResolveIssue } = await import("@/lib/connectors/sentry");
        await sentryResolveIssue(args.issue_id);
        return {
          externalId: args.issue_id,
          summary: `Acked Sentry issue ${args.issue_id}.`,
        };
      },
      undo: { kind: "sentry_unresolve", issueId: args.issue_id },
    });
    return fromGateway(g);
  }
);

// ---- Gmail draft (Phase 1: store a local note, no SMTP) ----

const gmailCreateDraft = tool(
  "gmail_create_draft",
  `Draft an email for Jie to review and send himself. Phase 1 stores the draft as a note in Ryvlo (no email is sent). Use this for any outbound message: it is the safe default whenever you are unsure, when the recipient is not a confirmed send-eligible contact, or when the message is tone-sensitive. Write the body as if Jie is reading over your shoulder.`,
  {
    to: z.string().describe("recipient email or name"),
    subject: z.string().min(1).max(200).describe("email subject"),
    body: z.string().min(1).max(4000).describe("plain-text email body"),
  },
  async (args): Promise<CallToolResult> => {
    const g = await execute({
      actionType: "gmail_create_draft",
      summary: `Email draft to ${args.to}: ${args.subject}`,
      input: args,
      recipient: args.to,
      exec: async (): Promise<ActionResult> => {
        const id = uuid();
        const now = nowIso();
        const bodyMd = `**To:** ${args.to}\n\n${args.body}`;
        db.prepare(
          `INSERT INTO notes (id, kind, title, body_md, created_by, created_at, updated_at)
           VALUES (?, 'note', ?, ?, 'agent', ?, ?)`
        ).run(id, `Email draft: ${args.subject}`, bodyMd, now, now);
        return { externalId: id, summary: `Saved email draft to ${args.to}: "${args.subject}".` };
      },
    });
    return fromGateway(g);
  }
);

// ---- Local CRUD (action_type local_create / local_update; undo local_restore) ----

const createTask = tool(
  "create_task",
  `Create a task on Jie's board. Call this when something needs doing that isn't an external action — a follow-up, a reminder, a piece of project work. Keep titles short and actionable.`,
  {
    title: z.string().min(1).max(200),
    details: z.string().max(2000).optional(),
    client_id: z.string().optional().describe("link to a client if relevant"),
    project_id: z.string().optional().describe("link to a project if relevant"),
    due_at: z.string().optional().describe("ISO-8601 UTC due time"),
    priority: z.number().int().min(0).max(3).default(1),
  },
  async (args): Promise<CallToolResult> => {
    const g = await execute({
      actionType: "local_create",
      summary: `Created task: ${args.title}`,
      input: args,
      exec: async (): Promise<ActionResult> => {
        const id = uuid();
        const now = nowIso();
        db.prepare(
          `INSERT INTO tasks (id, project_id, client_id, title, details, status, priority, due_at, source, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'todo', ?, ?, 'agent', ?, ?)`
        ).run(
          id,
          args.project_id ?? null,
          args.client_id ?? null,
          args.title,
          args.details ?? null,
          args.priority,
          args.due_at ?? null,
          now,
          now
        );
        return { externalId: id, summary: `Created task "${args.title}".` };
      },
      undo: { kind: "local_restore", table: "tasks", id: "", prev: { __created: true } },
    });
    return rewriteLocalUndoId(g, "tasks");
  }
);

const completeTask = tool(
  "complete_task",
  `Mark a task done. Call this when Jie says a task is finished or when you complete one yourself.`,
  { task_id: z.string().describe("tasks.id to complete") },
  async (args): Promise<CallToolResult> => {
    const prev = db
      .prepare("SELECT status, completed_at FROM tasks WHERE id = ? AND deleted_at IS NULL")
      .get(args.task_id) as { status: string; completed_at: string | null } | undefined;
    if (!prev) return text(`DENIED: no task ${args.task_id}.`);
    const g = await execute({
      actionType: "local_update",
      summary: `Completed task ${args.task_id}`,
      input: args,
      exec: async (): Promise<ActionResult> => {
        const now = nowIso();
        db.prepare(
          "UPDATE tasks SET status = 'done', completed_at = ?, updated_at = ? WHERE id = ?"
        ).run(now, now, args.task_id);
        return { externalId: args.task_id, summary: `Completed task ${args.task_id}.` };
      },
      undo: {
        kind: "local_restore",
        table: "tasks",
        id: args.task_id,
        prev: { status: prev.status, completed_at: prev.completed_at },
      },
    });
    return fromGateway(g);
  }
);

const createDeal = tool(
  "create_deal",
  `Create a sales deal in the pipeline. Call this when a new opportunity appears (an inbound lead, a quote Jie is preparing). Value is in cents and optional.`,
  {
    title: z.string().min(1).max(200),
    client_id: z.string().optional(),
    value_cents: z.number().int().nonnegative().optional(),
    currency: z.string().length(3).default("USD"),
    stage: z
      .enum(["lead", "qualified", "proposal", "negotiation", "won", "lost"])
      .default("lead"),
    next_step: z.string().max(200).optional(),
  },
  async (args): Promise<CallToolResult> => {
    const g = await execute({
      actionType: "local_create",
      summary: `Created deal: ${args.title}`,
      input: args,
      exec: async (): Promise<ActionResult> => {
        const id = uuid();
        const now = nowIso();
        db.prepare(
          `INSERT INTO deals (id, client_id, title, value_cents, currency, stage, next_step, stage_changed_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          id,
          args.client_id ?? null,
          args.title,
          args.value_cents ?? null,
          args.currency,
          args.stage,
          args.next_step ?? null,
          now,
          now,
          now
        );
        return { externalId: id, summary: `Created deal "${args.title}" (${args.stage}).` };
      },
      undo: { kind: "local_restore", table: "deals", id: "", prev: { __created: true } },
    });
    return rewriteLocalUndoId(g, "deals");
  }
);

const updateDealStage = tool(
  "update_deal_stage",
  `Move a deal to a new pipeline stage. Call this when an opportunity progresses or is won/lost. Capture a lost_reason when marking lost.`,
  {
    deal_id: z.string(),
    stage: z.enum(["lead", "qualified", "proposal", "negotiation", "won", "lost"]),
    lost_reason: z.string().max(200).optional(),
  },
  async (args): Promise<CallToolResult> => {
    const prev = db
      .prepare("SELECT stage, lost_reason, stage_changed_at FROM deals WHERE id = ? AND deleted_at IS NULL")
      .get(args.deal_id) as
      | { stage: string; lost_reason: string | null; stage_changed_at: string | null }
      | undefined;
    if (!prev) return text(`DENIED: no deal ${args.deal_id}.`);
    const g = await execute({
      actionType: "local_update",
      summary: `Deal ${args.deal_id} → ${args.stage}`,
      input: args,
      exec: async (): Promise<ActionResult> => {
        const now = nowIso();
        db.prepare(
          "UPDATE deals SET stage = ?, lost_reason = COALESCE(?, lost_reason), stage_changed_at = ?, updated_at = ? WHERE id = ?"
        ).run(args.stage, args.lost_reason ?? null, now, now, args.deal_id);
        return { externalId: args.deal_id, summary: `Deal ${args.deal_id} moved to ${args.stage}.` };
      },
      undo: {
        kind: "local_restore",
        table: "deals",
        id: args.deal_id,
        prev: { stage: prev.stage, lost_reason: prev.lost_reason, stage_changed_at: prev.stage_changed_at },
      },
    });
    return fromGateway(g);
  }
);

const createClient = tool(
  "create_client",
  `Create a client record. Call this when a new client or prospect should be tracked. email_domain is used for matching — only set it to a company domain, never a free-mail domain like gmail.com.`,
  {
    name: z.string().min(1).max(200),
    company: z.string().max(200).optional(),
    status: z.enum(["prospect", "active", "past"]).default("active"),
    email_domain: z.string().max(120).optional(),
    billing_email: z.string().max(200).optional(),
    notes: z.string().max(2000).optional(),
  },
  async (args): Promise<CallToolResult> => {
    const g = await execute({
      actionType: "local_create",
      summary: `Created client: ${args.name}`,
      input: args,
      exec: async (): Promise<ActionResult> => {
        const id = uuid();
        const now = nowIso();
        db.prepare(
          `INSERT INTO clients (id, name, company, status, email_domain, billing_email, notes, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          id,
          args.name,
          args.company ?? null,
          args.status,
          args.email_domain ?? null,
          args.billing_email ?? null,
          args.notes ?? null,
          now,
          now
        );
        return { externalId: id, summary: `Created client "${args.name}".` };
      },
      undo: { kind: "local_restore", table: "clients", id: "", prev: { __created: true } },
    });
    return rewriteLocalUndoId(g, "clients");
  }
);

const createContact = tool(
  "create_contact",
  `Create a contact. Call this when you learn of a new person at a client. Note: contacts created here are NOT send-eligible — only Jie can mark a contact for direct email in the UI.`,
  {
    name: z.string().min(1).max(200),
    email: z.string().max(200).optional(),
    phone: z.string().max(60).optional(),
    role: z.string().max(120).optional(),
    client_id: z.string().optional(),
  },
  async (args): Promise<CallToolResult> => {
    const g = await execute({
      actionType: "local_create",
      summary: `Created contact: ${args.name}`,
      input: args,
      exec: async (): Promise<ActionResult> => {
        const id = uuid();
        const now = nowIso();
        db.prepare(
          `INSERT INTO contacts (id, client_id, name, email, phone, role, source, auto_email_ok, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'manual', 0, ?, ?)`
        ).run(
          id,
          args.client_id ?? null,
          args.name,
          args.email ?? null,
          args.phone ?? null,
          args.role ?? null,
          now,
          now
        );
        return { externalId: id, summary: `Created contact "${args.name}".` };
      },
      undo: { kind: "local_restore", table: "contacts", id: "", prev: { __created: true } },
    });
    return rewriteLocalUndoId(g, "contacts");
  }
);

const createNote = tool(
  "create_note",
  `Write a note. Use kind 'note' for a general note, and kind 'brief' when writing a morning brief or evening wrap (this is how scheduled runs record their report). Markdown body.`,
  {
    title: z.string().max(200).optional(),
    body_md: z.string().min(1).max(8000),
    kind: z.enum(["note", "brief"]).default("note"),
    entity_table: z.string().max(60).optional(),
    entity_id: z.string().max(120).optional(),
  },
  async (args): Promise<CallToolResult> => {
    const g = await execute({
      actionType: "local_create",
      summary: `Wrote ${args.kind}: ${args.title ?? args.body_md.slice(0, 40)}`,
      input: { title: args.title, kind: args.kind },
      exec: async (): Promise<ActionResult> => {
        const id = uuid();
        const now = nowIso();
        db.prepare(
          `INSERT INTO notes (id, kind, title, body_md, entity_table, entity_id, created_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'agent', ?, ?)`
        ).run(
          id,
          args.kind,
          args.title ?? null,
          args.body_md,
          args.entity_table ?? null,
          args.entity_id ?? null,
          now,
          now
        );
        return { externalId: id, summary: `Wrote ${args.kind} "${args.title ?? id}".` };
      },
      undo: { kind: "local_restore", table: "notes", id: "", prev: { __created: true } },
    });
    return rewriteLocalUndoId(g, "notes");
  }
);

const linkMirrorToClient = tool(
  "link_mirror_to_client",
  `Link an unlinked mirror row (an invoice or meeting that couldn't be auto-matched) to a client. Call this when Jie confirms which client an unlinked item belongs to. Only sets the client_id link; never edits source-of-truth fields.`,
  {
    mirror_table: z.enum(["invoices", "meetings"]),
    mirror_id: z.string().describe("stripe_id for invoices, calendly_uri for meetings"),
    client_id: z.string().describe("clients.id to link to"),
  },
  async (args): Promise<CallToolResult> => {
    const pk = args.mirror_table === "invoices" ? "stripe_id" : "calendly_uri";
    const prevRow = db
      .prepare(`SELECT client_id FROM ${args.mirror_table} WHERE ${pk} = ?`)
      .get(args.mirror_id) as { client_id: string | null } | undefined;
    if (!prevRow) return text(`DENIED: no ${args.mirror_table} row ${args.mirror_id}.`);
    const client = db
      .prepare("SELECT name FROM clients WHERE id = ? AND deleted_at IS NULL")
      .get(args.client_id) as { name: string } | undefined;
    if (!client) return text(`DENIED: no client ${args.client_id}.`);
    const g = await execute({
      actionType: "local_update",
      summary: `Linked ${args.mirror_table} ${args.mirror_id} → ${client.name}`,
      input: args,
      exec: async (): Promise<ActionResult> => {
        db.prepare(`UPDATE ${args.mirror_table} SET client_id = ? WHERE ${pk} = ?`).run(
          args.client_id,
          args.mirror_id
        );
        return { summary: `Linked ${args.mirror_table} item to ${client.name}.` };
      },
      // Restore by primary key column, not 'id' — handled via table+id where id is the PK value.
      undo: {
        kind: "local_restore",
        table: args.mirror_table,
        id: args.mirror_id,
        pk,
        prev: { client_id: prevRow.client_id },
      },
    });
    return fromGateway(g);
  }
);

/**
 * Local-create undo descriptors need the freshly-generated row id, which only
 * exists after exec(). The gateway already merges result.externalId into the
 * undo JSON via `externalId`, but local_restore keys off `id`. Patch the stored
 * undo_json's `id` from the externalId captured on the action row.
 */
function rewriteLocalUndoId(g: GatewayResult, _table: string): CallToolResult {
  if (g.actionId && (g.status === "success")) {
    const row = db
      .prepare("SELECT result_json, undo_json FROM agent_actions WHERE id = ?")
      .get(g.actionId) as { result_json: string | null; undo_json: string | null } | undefined;
    if (row?.undo_json) {
      try {
        const undo = JSON.parse(row.undo_json) as { id?: string; externalId?: string };
        if (undo.externalId && (!undo.id || undo.id === "")) {
          undo.id = undo.externalId;
          db.prepare("UPDATE agent_actions SET undo_json = ? WHERE id = ?").run(
            JSON.stringify(undo),
            g.actionId
          );
        }
      } catch {
        /* leave as-is */
      }
    }
  }
  return fromGateway(g);
}

export const writeTools = [
  stripeCreatePaymentLink,
  stripePrepareRefund,
  calendlySingleUseLink,
  sentryAckIssue,
  gmailCreateDraft,
  createTask,
  completeTask,
  createDeal,
  updateDealStage,
  createClient,
  createContact,
  createNote,
  linkMirrorToClient,
];
