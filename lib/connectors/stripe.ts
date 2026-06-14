// Stripe REST client (Lane A). Thin typed wrappers over lib/connectors/http.
// Token read at call time via lib/secrets. 401/403 → AuthError (engine flips
// auth_status='invalid'). Read path is event-cursor based to respect Stripe's
// read-request allocation (design 03 §Stripe): poll GET /v1/events once per
// cycle, hydrate only the changed invoices + payment_links.
//
// EXPORTS the write functions the agent gateway imports:
//   stripeCreatePaymentLink, stripeDeactivatePaymentLink,
//   stripeCreateAndSendInvoice, stripeVoidInvoice
// plus the read helpers the sync engine uses:
//   stripeListChangedSinceEvents, stripeGetInvoice, stripeGetPaymentLink.

import { formEncode, httpJson, requireToken } from "@/lib/connectors/http";

const BASE = "https://api.stripe.com";

function authHeaders(): Record<string, string> {
  return { Authorization: `Bearer ${requireToken("stripe")}` };
}

// ===== minimal typed shapes (only fields Ryvlo persists) =====

export interface StripeEvent {
  id: string;
  type: string; // e.g. 'invoice.paid', 'payment_link.created'
  created: number;
  data: { object: { id: string; object: string } & Record<string, unknown> };
}

export interface StripeInvoice {
  id: string;
  object: "invoice";
  number: string | null;
  customer_email: string | null;
  status: string | null; // draft|open|paid|void|uncollectible
  amount_due: number | null;
  amount_paid: number | null;
  currency: string | null;
  due_date: number | null; // unix seconds
  status_transitions?: { paid_at: number | null } | null;
  hosted_invoice_url: string | null;
  [k: string]: unknown;
}

export interface StripePaymentLink {
  id: string;
  object: "payment_link";
  url: string | null;
  active: boolean;
  currency?: string | null;
  line_items?: { data: Array<{ amount_total?: number; price?: { unit_amount?: number } }> } | null;
  [k: string]: unknown;
}

interface StripeList<T> {
  object: "list";
  data: T[];
  has_more: boolean;
}

// only the event types Ryvlo mirrors (invoices + payment links)
const MIRRORED_EVENT_TYPES = [
  "invoice.created",
  "invoice.updated",
  "invoice.paid",
  "invoice.payment_failed",
  "invoice.finalized",
  "invoice.voided",
  "invoice.marked_uncollectible",
  "payment_link.created",
  "payment_link.updated",
];

// ===== read path: events cursor =====

/**
 * Page through GET /v1/events newer than `cursor` (the last seen event id),
 * oldest-first so the cursor advances monotonically. Returns the events plus
 * the new cursor (latest event id seen, or the old cursor if nothing changed).
 *
 * Stripe returns events newest-first; we page with `starting_after` (toward
 * older events) until we reach the cursor event, collecting everything newer,
 * then reverse the accumulated list to apply oldest-first.
 */
export async function stripeListChangedSinceEvents(
  cursor: string | null
): Promise<{ events: StripeEvent[]; cursor: string | null }> {
  const collected: StripeEvent[] = [];
  // Fetch newest-first pages (Stripe default). Stop once we reach the cursor
  // event. Bounded at 5 pages (500 events) per tick to keep work small.
  let startingAfter: string | undefined = undefined;
  for (let page = 0; page < 5; page++) {
    const res: StripeList<StripeEvent> = await httpJson<StripeList<StripeEvent>>(
      "stripe",
      `${BASE}/v1/events`,
      {
        headers: authHeaders(),
        query: {
          limit: 100,
          // only the object types Ryvlo mirrors — repeated `types[]` params
          "types[]": MIRRORED_EVENT_TYPES,
          starting_after: startingAfter,
        },
      }
    );
    let hitCursor = false;
    for (const ev of res.data) {
      if (cursor && ev.id === cursor) {
        hitCursor = true;
        break;
      }
      collected.push(ev);
    }
    if (hitCursor || !res.has_more || res.data.length === 0) break;
    startingAfter = res.data[res.data.length - 1].id;
  }
  // collected is newest-first; reverse to oldest-first for monotonic apply
  collected.reverse();
  const newCursor = collected.length ? collected[collected.length - 1].id : cursor;
  return { events: collected, cursor: newCursor };
}

export async function stripeGetInvoice(id: string): Promise<StripeInvoice> {
  return httpJson<StripeInvoice>("stripe", `${BASE}/v1/invoices/${id}`, { headers: authHeaders() });
}

export async function stripeGetPaymentLink(id: string): Promise<StripePaymentLink> {
  return httpJson<StripePaymentLink>("stripe", `${BASE}/v1/payment_links/${id}`, {
    headers: authHeaders(),
    query: { "expand[]": ["line_items"] },
  });
}

// ===== verify (cheap authed GET) =====

export interface StripeAccount {
  id: string;
  business_profile?: { name?: string | null } | null;
  email?: string | null;
  default_currency?: string | null;
}

export async function stripeGetAccount(): Promise<StripeAccount> {
  return httpJson<StripeAccount>("stripe", `${BASE}/v1/account`, { headers: authHeaders() });
}

// ===== write path (gateway-only callers) =====

export interface CreatePaymentLinkArgs {
  amountCents: number;
  currency: string;
  description: string;
}

/**
 * Create a Stripe payment link for an ad-hoc amount via an inline price.
 * Accepts either positional args (the Lane-A contract signature) or a single
 * options object (the Lane-B gateway call site) — both resolve identically.
 */
export async function stripeCreatePaymentLink(
  amountCentsOrArgs: number | CreatePaymentLinkArgs,
  currency?: string,
  description?: string
): Promise<StripePaymentLink> {
  const amountCents =
    typeof amountCentsOrArgs === "number" ? amountCentsOrArgs : amountCentsOrArgs.amountCents;
  const cur = typeof amountCentsOrArgs === "number" ? currency! : amountCentsOrArgs.currency;
  const desc =
    typeof amountCentsOrArgs === "number" ? description ?? "" : amountCentsOrArgs.description;
  return createPaymentLinkImpl(amountCents, cur, desc);
}

async function createPaymentLinkImpl(
  amountCents: number,
  currency: string,
  description: string
): Promise<StripePaymentLink> {
  // Payment links require a Price; create a one-off price first.
  const price = await httpJson<{ id: string }>("stripe", `${BASE}/v1/prices`, {
    method: "POST",
    headers: { ...authHeaders(), "Content-Type": "application/x-www-form-urlencoded" },
    body: formEncode({
      currency: currency.toLowerCase(),
      unit_amount: Math.round(amountCents),
      product_data: { name: description.slice(0, 250) || "Payment" },
    }),
  });
  return httpJson<StripePaymentLink>("stripe", `${BASE}/v1/payment_links`, {
    method: "POST",
    headers: { ...authHeaders(), "Content-Type": "application/x-www-form-urlencoded" },
    body: formEncode({ line_items: [{ price: price.id, quantity: 1 }] }),
  });
}

/** Deactivate (the only clean payment-link undo, hard rule #9). */
export async function stripeDeactivatePaymentLink(id: string): Promise<StripePaymentLink> {
  return httpJson<StripePaymentLink>("stripe", `${BASE}/v1/payment_links/${id}`, {
    method: "POST",
    headers: { ...authHeaders(), "Content-Type": "application/x-www-form-urlencoded" },
    body: formEncode({ active: false }),
  });
}

function formHeaders(): Record<string, string> {
  return { ...authHeaders(), "Content-Type": "application/x-www-form-urlencoded" };
}

/** Find an existing Stripe customer by email, or create one. Used for invoicing. */
async function resolveCustomer(email: string, name?: string): Promise<string> {
  const found = await httpJson<StripeList<{ id: string }>>("stripe", `${BASE}/v1/customers`, {
    headers: authHeaders(),
    query: { email, limit: 1 },
  });
  if (found.data[0]?.id) return found.data[0].id;
  const created = await httpJson<{ id: string }>("stripe", `${BASE}/v1/customers`, {
    method: "POST",
    headers: formHeaders(),
    body: formEncode({ email, name: name?.slice(0, 250) }),
  });
  return created.id;
}

export interface CreateInvoiceArgs {
  /** Client billing email — the Stripe customer is resolved/created from it. */
  customerEmail: string;
  customerName?: string;
  amountCents: number;
  currency: string;
  description: string;
  daysUntilDue?: number;
}

/**
 * Create an invoice for a customer and SEND it (collection_method=send_invoice).
 * Flow: resolve customer → invoice item → draft invoice → finalize is implicit on
 * /send. Returns the finalized invoice. The undo is stripe_void_invoice.
 * (Gateway-only caller; never invoked outside execute().)
 */
export async function stripeCreateAndSendInvoice(
  args: CreateInvoiceArgs
): Promise<StripeInvoice> {
  const customer = await resolveCustomer(args.customerEmail, args.customerName);

  // One-off invoice item against the customer.
  await httpJson<{ id: string }>("stripe", `${BASE}/v1/invoiceitems`, {
    method: "POST",
    headers: formHeaders(),
    body: formEncode({
      customer,
      amount: Math.round(args.amountCents),
      currency: args.currency.toLowerCase(),
      description: args.description.slice(0, 250) || "Services",
    }),
  });

  // Draft invoice pulling pending items; send-style collection with a due date.
  const invoice = await httpJson<StripeInvoice>("stripe", `${BASE}/v1/invoices`, {
    method: "POST",
    headers: formHeaders(),
    body: formEncode({
      customer,
      collection_method: "send_invoice",
      days_until_due: args.daysUntilDue ?? 14,
      description: args.description.slice(0, 1500),
      pending_invoice_items_behavior: "include",
    }),
  });

  // Finalize + email the invoice to the customer.
  return httpJson<StripeInvoice>("stripe", `${BASE}/v1/invoices/${invoice.id}/send`, {
    method: "POST",
    headers: formHeaders(),
    body: "",
  });
}

/**
 * Void an open invoice (undo for stripe_send_invoice). NOTE: voiding triggers a
 * Stripe email to the customer — the feed copy must say so (finding 12). Only
 * 'open' invoices can be voided; paid ones cannot.
 */
export async function stripeVoidInvoice(id: string): Promise<StripeInvoice> {
  return httpJson<StripeInvoice>("stripe", `${BASE}/v1/invoices/${id}/void`, {
    method: "POST",
    headers: formHeaders(),
    body: "",
  });
}
