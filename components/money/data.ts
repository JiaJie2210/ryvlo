// Money read layer — server-only. System-of-record rules (CLAUDE.md #5):
//   • money figures come from Stripe invoice mirrors,
//   • "booked" future revenue comes from `deals` (deal values live there).
// Never cross-compute the two. Local-tz day bounds via lib/time (never SQL now()).

import { db } from "@/lib/db";
import { dayBoundsUtc } from "@/lib/time";
import type { Invoice, PaymentLink, AgentAction } from "@/lib/db/types";

export interface MoneyHero {
  thisMonthPaidCents: number;
  outstandingCents: number;
  overdueCount: number;
  next30dBookedCents: number;
  currency: string;
}

function defaultCurrency(): string {
  const row = db
    .prepare("SELECT value FROM settings WHERE key = 'default_currency'")
    .get() as { value: string } | undefined;
  return (row?.value || "USD").toUpperCase();
}

/** UTC ISO bounds of the local calendar month containing `at`. */
function monthBoundsUtc(at = new Date()): { startUtc: string; endUtc: string } {
  const firstOfMonth = new Date(at.getFullYear(), at.getMonth(), 1);
  const firstOfNext = new Date(at.getFullYear(), at.getMonth() + 1, 1);
  // Use dayBoundsUtc to anchor at local midnight of each boundary day.
  const start = dayBoundsUtc(firstOfMonth).startUtc;
  const end = dayBoundsUtc(firstOfNext).startUtc;
  return { startUtc: start, endUtc: end };
}

export function moneyHero(): MoneyHero {
  const currency = defaultCurrency();
  const { startUtc, endUtc } = monthBoundsUtc();

  const paid = db
    .prepare(
      `SELECT COALESCE(SUM(amount_paid_cents), 0) AS total FROM invoices
       WHERE paid_at IS NOT NULL AND paid_at >= ? AND paid_at < ?`,
    )
    .get(startUtc, endUtc) as { total: number };

  const outstanding = db
    .prepare(
      `SELECT
         COALESCE(SUM(amount_due_cents - COALESCE(amount_paid_cents, 0)), 0) AS total,
         COALESCE(SUM(CASE WHEN due_date IS NOT NULL AND due_date < ? THEN 1 ELSE 0 END), 0) AS overdue
       FROM invoices WHERE status = 'open'`,
    )
    .get(new Date().toISOString()) as { total: number; overdue: number };

  // "Booked" = open deal pipeline expected to close in the next 30 days.
  const in30 = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
  const booked = db
    .prepare(
      `SELECT COALESCE(SUM(value_cents), 0) AS total FROM deals
       WHERE deleted_at IS NULL
         AND stage IN ('qualified','proposal','negotiation')
         AND expected_close IS NOT NULL AND expected_close >= ? AND expected_close < ?`,
    )
    .get(new Date().toISOString(), in30) as { total: number };

  return {
    thisMonthPaidCents: paid.total,
    outstandingCents: outstanding.total,
    overdueCount: outstanding.overdue,
    next30dBookedCents: booked.total,
    currency,
  };
}

export interface RevenueWeek {
  /** ISO date of the week's Monday (local). */
  weekStart: string;
  cents: number;
  label: string; // "Jun 9"
}

/** 12 weeks of paid revenue, oldest → newest, bucketed from invoices.paid_at. */
export function revenueByWeek(weeks = 12): RevenueWeek[] {
  // Build local week buckets (Mon-anchored) going back `weeks-1` from this week.
  const now = new Date();
  const day = (now.getDay() + 6) % 7; // 0 = Monday
  const thisMonday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - day);

  const buckets: RevenueWeek[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const wkStart = new Date(thisMonday.getFullYear(), thisMonday.getMonth(), thisMonday.getDate() - i * 7);
    buckets.push({
      weekStart: dayBoundsUtc(wkStart).startUtc,
      cents: 0,
      label: wkStart.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
    });
  }

  const rangeStart = buckets[0].weekStart;
  const rows = db
    .prepare(
      `SELECT paid_at, amount_paid_cents FROM invoices
       WHERE paid_at IS NOT NULL AND paid_at >= ? AND amount_paid_cents IS NOT NULL`,
    )
    .all(rangeStart) as Array<{ paid_at: string; amount_paid_cents: number }>;

  for (const r of rows) {
    const t = Date.parse(r.paid_at);
    // Find the last bucket whose start <= t.
    let idx = -1;
    for (let i = 0; i < buckets.length; i++) {
      if (Date.parse(buckets[i].weekStart) <= t) idx = i;
      else break;
    }
    if (idx >= 0) buckets[idx].cents += r.amount_paid_cents;
  }

  return buckets;
}

/** Collected vs invoiced, all-time across non-void invoices, as a percentage. */
export function collectedVsInvoiced(): { collectedCents: number; invoicedCents: number; pct: number } {
  const row = db
    .prepare(
      `SELECT
         COALESCE(SUM(amount_paid_cents), 0) AS collected,
         COALESCE(SUM(amount_due_cents), 0) AS invoiced
       FROM invoices WHERE status IN ('open','paid','uncollectible')`,
    )
    .get() as { collected: number; invoiced: number };
  const pct = row.invoiced > 0 ? Math.round((row.collected / row.invoiced) * 100) : 0;
  return { collectedCents: row.collected, invoicedCents: row.invoiced, pct };
}

export interface InvoiceRow extends Invoice {
  client_name: string | null;
}

/** Invoice table rows — newest activity first, with client name joined in. */
export function invoiceRows(limit = 50): InvoiceRow[] {
  return db
    .prepare(
      `SELECT i.*, c.name AS client_name FROM invoices i
       LEFT JOIN clients c ON c.id = i.client_id
       ORDER BY
         CASE i.status WHEN 'open' THEN 0 WHEN 'uncollectible' THEN 1 WHEN 'paid' THEN 2 ELSE 3 END,
         COALESCE(i.due_date, i.paid_at, i.synced_at) DESC
       LIMIT ?`,
    )
    .all(limit) as InvoiceRow[];
}

/** "Prepared by Ryvlo" refund suggestions still live (success + not undone). */
export function preparedRefunds(): AgentAction[] {
  return db
    .prepare(
      `SELECT * FROM agent_actions
       WHERE action_type = 'stripe_refund_prep' AND status = 'success' AND undone_at IS NULL
       ORDER BY created_at DESC`,
    )
    .all() as AgentAction[];
}

export function paymentLinks(limit = 20): PaymentLink[] {
  return db
    .prepare(
      `SELECT * FROM payment_links ORDER BY synced_at DESC LIMIT ?`,
    )
    .all(limit) as PaymentLink[];
}

/** Whether ANY money data exists yet (drives the empty → /setup branch). */
export function hasMoneyData(): boolean {
  const row = db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM invoices) +
         (SELECT COUNT(*) FROM payment_links) AS n`,
    )
    .get() as { n: number };
  return row.n > 0;
}
