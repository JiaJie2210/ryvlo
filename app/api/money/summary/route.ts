// GET /api/money/summary → Stripe-mirror money rollup. Source of record for all
//   money numbers is the Stripe mirror tables ONLY — never cross-computed from
//   deals (CLAUDE.md #5). Uses local-timezone day bounds for "today"/"this
//   month" math (CLAUDE.md #3).
//
// Returns: outstanding (open invoices, due not yet covered), overdue (open +
//   past due), paid amounts (today / this month), invoice status counts, and
//   active payment-link count. All amounts in cents; currency from the default.

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { nowIso, dayBoundsUtc, ryvloTimezone } from "@/lib/time";
import { getSetting } from "@/lib/db/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function monthStartUtc(): string {
  // First local-calendar-day of the current month, as a UTC bound.
  const tz = ryvloTimezone();
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const year = get("year");
  const month = get("month");
  // day=1 local-midnight → reuse dayBoundsUtc by constructing that local date.
  // Build a Date at noon UTC on the 1st to avoid TZ flipping the calendar day,
  // then take the local-day start.
  const firstNoon = new Date(Date.UTC(year, month - 1, 1, 12, 0, 0));
  return dayBoundsUtc(firstNoon, tz).startUtc;
}

export function GET() {
  const now = nowIso();
  const { startUtc: dayStart, endUtc: dayEnd } = dayBoundsUtc();
  const monthStart = monthStartUtc();

  const outstanding = db
    .prepare(
      `SELECT COALESCE(SUM(amount_due_cents - COALESCE(amount_paid_cents, 0)), 0) AS cents,
              COUNT(*) AS count
         FROM invoices WHERE status = 'open'`
    )
    .get() as { cents: number; count: number };

  const overdue = db
    .prepare(
      `SELECT COALESCE(SUM(amount_due_cents - COALESCE(amount_paid_cents, 0)), 0) AS cents,
              COUNT(*) AS count
         FROM invoices
        WHERE status = 'open' AND due_date IS NOT NULL AND due_date < ?`
    )
    .get(now) as { cents: number; count: number };

  const paidToday = db
    .prepare(
      `SELECT COALESCE(SUM(amount_paid_cents), 0) AS cents
         FROM invoices
        WHERE status = 'paid' AND paid_at IS NOT NULL AND paid_at >= ? AND paid_at < ?`
    )
    .get(dayStart, dayEnd) as { cents: number };

  const paidThisMonth = db
    .prepare(
      `SELECT COALESCE(SUM(amount_paid_cents), 0) AS cents, COUNT(*) AS count
         FROM invoices
        WHERE status = 'paid' AND paid_at IS NOT NULL AND paid_at >= ?`
    )
    .get(monthStart) as { cents: number; count: number };

  const statusRows = db
    .prepare("SELECT status, COUNT(*) AS n FROM invoices GROUP BY status")
    .all() as Array<{ status: string | null; n: number }>;
  const byStatus: Record<string, number> = {};
  for (const r of statusRows) byStatus[r.status ?? "unknown"] = r.n;

  const activeLinks = db
    .prepare("SELECT COUNT(*) AS n FROM payment_links WHERE active = 1")
    .get() as { n: number };

  return NextResponse.json({
    currency: getSetting("default_currency") ?? "USD",
    outstandingCents: outstanding.cents,
    outstandingCount: outstanding.count,
    overdueCents: overdue.cents,
    overdueCount: overdue.count,
    paidTodayCents: paidToday.cents,
    paidThisMonthCents: paidThisMonth.cents,
    paidThisMonthCount: paidThisMonth.count,
    invoicesByStatus: byStatus,
    activePaymentLinks: activeLinks.n,
  });
}
