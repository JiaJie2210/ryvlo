// GET /api/settings/export/[table] → CSV download of one whitelisted table.
// Jie's insurance against Ryvlo itself (completeness critique #7). Only the five
// tables named in the task are exportable; the column list per table is fixed
// (never `SELECT *` on an attacker-influenced name). redact() is applied to
// every cell so a token that leaked into any free-text/JSON column can never
// ride out in an export (CLAUDE.md #6 — exports are effectively a log).

import { db } from "@/lib/db";
import { redact } from "@/lib/secrets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// table → ordered, explicit column allowlist (the CSV header order).
const EXPORTABLE: Record<string, string[]> = {
  clients: [
    "id", "name", "company", "status", "website", "email_domain",
    "billing_email", "notes", "deleted_at", "created_at", "updated_at",
  ],
  contacts: [
    "id", "client_id", "name", "email", "phone", "role", "source",
    "apollo_id", "auto_email_ok", "deleted_at", "created_at", "updated_at",
  ],
  deals: [
    "id", "client_id", "contact_id", "title", "value_cents", "currency",
    "stage", "next_step", "expected_close", "lost_reason", "stage_changed_at",
    "deleted_at", "created_at", "updated_at",
  ],
  invoices: [
    "stripe_id", "client_id", "number", "customer_email", "status",
    "amount_due_cents", "amount_paid_cents", "currency", "due_date",
    "paid_at", "hosted_invoice_url", "synced_at",
  ],
  agent_actions: [
    "id", "run_id", "action_type", "status", "actor", "summary",
    "input_json", "result_json", "error", "amount_cents", "currency",
    "recipient", "entity_ref", "scope_key", "undo_type", "undone_at",
    "created_at", "finished_at",
  ],
};

const ORDER_BY: Record<string, string> = {
  clients: "created_at DESC",
  contacts: "created_at DESC",
  deals: "created_at DESC",
  invoices: "synced_at DESC",
  agent_actions: "created_at DESC",
};

/** RFC-4180 cell: quote if it contains comma/quote/newline; double inner quotes. */
function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const s = redact(String(value));
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ table: string }> },
): Promise<Response> {
  const { table } = await ctx.params;
  const cols = EXPORTABLE[table];
  if (!cols) {
    return new Response(JSON.stringify({ error: "table not exportable" }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    });
  }

  const select = cols.map((c) => `"${c}"`).join(", ");
  const rows = db
    .prepare(`SELECT ${select} FROM ${table} ORDER BY ${ORDER_BY[table]}`)
    .all() as Array<Record<string, unknown>>;

  const lines = [cols.join(",")];
  for (const row of rows) {
    lines.push(cols.map((c) => csvCell(row[c])).join(","));
  }
  const csv = lines.join("\r\n");

  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="ryvlo-${table}-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
