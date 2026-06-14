// Stripe source sync. Cursor = last seen event id on GET /v1/events. We hydrate
// ONLY the changed invoices + payment_links (read-allocation discipline), then
// apply one synchronous transaction: upserts + diff alerts + cursor.
//
// Diff alerts: payment_received (invoice went paid), invoice_overdue (open +
// past due_date). Auto-link client_id by customer_email (matchClientIdByEmail).

import { db } from "@/lib/db";
import { nowIso } from "@/lib/time";
import { matchClientIdByEmail, raiseAlert } from "@/lib/db/queries";
import type { AlertKind, AlertSeverity, SyncState } from "@/lib/db/types";
import type { SyncResult } from "@/lib/sync/engine";
import {
  stripeListChangedSinceEvents,
  stripeGetInvoice,
  stripeGetPaymentLink,
  type StripeInvoice,
  type StripePaymentLink,
} from "@/lib/connectors/stripe";
import { unixToIso } from "@/lib/sync/sources/shared";

export async function syncStripe(state: SyncState): Promise<SyncResult> {
  // ---- network only ----
  const { events, cursor } = await stripeListChangedSinceEvents(state.cursor);
  const invoiceIds = new Set<string>();
  const linkIds = new Set<string>();
  for (const ev of events) {
    const obj = ev.data.object;
    if (obj.object === "invoice") invoiceIds.add(obj.id);
    else if (obj.object === "payment_link") linkIds.add(obj.id);
  }
  const invoices: StripeInvoice[] = [];
  for (const id of invoiceIds) {
    try {
      invoices.push(await stripeGetInvoice(id));
    } catch {
      /* deleted/inaccessible — skip */
    }
  }
  const links: StripePaymentLink[] = [];
  for (const id of linkIds) {
    try {
      links.push(await stripeGetPaymentLink(id));
    } catch {
      /* skip */
    }
  }

  // ---- one synchronous transaction ----
  const syncedAt = nowIso();
  let changed = 0;
  const tx = db.transaction(() => {
    for (const inv of invoices) {
      changed += upsertInvoice(inv, syncedAt);
    }
    for (const link of links) {
      changed += upsertPaymentLink(link, syncedAt);
    }
  });
  tx();

  return { cursor, changed };
}

function invoiceAmountPaid(inv: StripeInvoice): number | null {
  return typeof inv.amount_paid === "number" ? inv.amount_paid : null;
}

function upsertInvoice(inv: StripeInvoice, syncedAt: string): number {
  const prev = db.prepare("SELECT status, client_id FROM invoices WHERE stripe_id = ?").get(inv.id) as
    | { status: string | null; client_id: string | null }
    | undefined;

  const clientId = prev?.client_id ?? matchClientIdByEmail(inv.customer_email);
  const dueDate = unixToIso(inv.due_date);
  const paidAt = unixToIso(inv.status_transitions?.paid_at ?? null);

  db.prepare(
    `INSERT INTO invoices
       (stripe_id, client_id, number, customer_email, status, amount_due_cents,
        amount_paid_cents, currency, due_date, paid_at, hosted_invoice_url, raw_json, synced_at)
     VALUES (@stripe_id, @client_id, @number, @customer_email, @status, @amount_due_cents,
        @amount_paid_cents, @currency, @due_date, @paid_at, @hosted_invoice_url, @raw_json, @synced_at)
     ON CONFLICT(stripe_id) DO UPDATE SET
        number=excluded.number, customer_email=excluded.customer_email, status=excluded.status,
        amount_due_cents=excluded.amount_due_cents, amount_paid_cents=excluded.amount_paid_cents,
        currency=excluded.currency, due_date=excluded.due_date, paid_at=excluded.paid_at,
        hosted_invoice_url=excluded.hosted_invoice_url, raw_json=excluded.raw_json,
        synced_at=excluded.synced_at,
        client_id=COALESCE(invoices.client_id, excluded.client_id)`
  ).run({
    stripe_id: inv.id,
    client_id: clientId,
    number: inv.number ?? null,
    customer_email: inv.customer_email ?? null,
    status: inv.status ?? null,
    amount_due_cents: inv.amount_due ?? null,
    amount_paid_cents: invoiceAmountPaid(inv),
    currency: inv.currency ?? null,
    due_date: dueDate,
    paid_at: paidAt,
    hosted_invoice_url: inv.hosted_invoice_url ?? null,
    raw_json: JSON.stringify(inv),
    synced_at: syncedAt,
  });

  // ---- diff alerts ----
  // payment_received: transitioned into 'paid'
  if (inv.status === "paid" && prev?.status !== "paid") {
    raise(
      "payment_received",
      "info",
      `Payment received: ${inv.number ?? inv.id}`,
      money(inv.amount_paid ?? inv.amount_due, inv.currency),
      inv.id
    );
  }
  // invoice_overdue: open and past due
  if (inv.status === "open" && dueDate && dueDate < syncedAt) {
    raise(
      "invoice_overdue",
      "warn",
      `Invoice overdue: ${inv.number ?? inv.id}`,
      `${money(inv.amount_due, inv.currency)} due ${dueDate.slice(0, 10)}`,
      inv.id
    );
  }
  return 1;
}

function upsertPaymentLink(link: StripePaymentLink, syncedAt: string): number {
  const amount =
    link.line_items?.data?.[0]?.amount_total ??
    link.line_items?.data?.[0]?.price?.unit_amount ??
    null;
  db.prepare(
    `INSERT INTO payment_links (stripe_id, url, active, amount_cents, currency, raw_json, synced_at)
     VALUES (@stripe_id, @url, @active, @amount_cents, @currency, @raw_json, @synced_at)
     ON CONFLICT(stripe_id) DO UPDATE SET
        url=excluded.url, active=excluded.active, amount_cents=excluded.amount_cents,
        currency=excluded.currency, raw_json=excluded.raw_json, synced_at=excluded.synced_at`
  ).run({
    stripe_id: link.id,
    url: link.url ?? null,
    active: link.active ? 1 : 0,
    amount_cents: amount,
    currency: link.currency ?? null,
    raw_json: JSON.stringify(link),
    synced_at: syncedAt,
  });
  return 1;
}

// local raise wrapper (entity_table fixed to 'invoices')
function raise(kind: AlertKind, sev: AlertSeverity, title: string, body: string, invoiceId: string) {
  raiseAlert(kind, sev, title, body, "invoices", invoiceId);
}

function money(cents: number | null | undefined, currency: string | null | undefined): string {
  if (cents === null || cents === undefined) return "—";
  return `${(cents / 100).toFixed(2)} ${(currency ?? "").toUpperCase()}`.trim();
}
