// POST /api/import/from-mirrors  → seed the CRM from already-synced mirrors
//   (completeness critique #1, the "Ryvlo found N Stripe customers / M Calendly
//   invitees — import?" flow). Creates:
//     - contacts: one per distinct email across invoice customer_emails and
//       Calendly invitees, deduped by email (case-insensitive), source-tagged
//       'stripe' or 'calendly'. Existing contacts (any source) are never
//       duplicated.
//     - clients: one per distinct NON-free-mail email domain that has no client
//       yet (matched on clients.email_domain). Free-mail domains (gmail/outlook/
//       …) never create a client (CLAUDE.md #4 / #8) — those contacts stay
//       client-less.
//   New contacts on a non-free-mail domain are linked to that domain's client
//   (created here or pre-existing). SOT is only ever created here, never
//   overwritten. Idempotent: re-running imports only what's new.

import { NextResponse } from "next/server";
import { db, uuid } from "@/lib/db";
import { nowIso } from "@/lib/time";
import { isFreeMailDomain } from "@/lib/db/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface Candidate {
  email: string; // lowercased
  name: string | null;
  source: "stripe" | "calendly";
}

export async function POST() {
  const now = nowIso();

  // 1. Gather candidates from both mirrors.
  const candidates = new Map<string, Candidate>(); // email(lower) → best candidate
  const add = (rawEmail: string | null, name: string | null, source: "stripe" | "calendly") => {
    if (!rawEmail) return;
    const email = rawEmail.trim().toLowerCase();
    if (!email || !email.includes("@")) return;
    const existing = candidates.get(email);
    if (!existing) {
      candidates.set(email, { email, name: name?.trim() || null, source });
    } else if (!existing.name && name?.trim()) {
      existing.name = name.trim();
    }
  };

  const invoiceRows = db
    .prepare(
      "SELECT DISTINCT customer_email FROM invoices WHERE customer_email IS NOT NULL AND customer_email != ''"
    )
    .all() as Array<{ customer_email: string }>;
  for (const r of invoiceRows) add(r.customer_email, null, "stripe");

  const meetingRows = db
    .prepare(
      "SELECT invitee_email, invitee_name FROM meetings WHERE invitee_email IS NOT NULL AND invitee_email != ''"
    )
    .all() as Array<{ invitee_email: string; invitee_name: string | null }>;
  for (const r of meetingRows) add(r.invitee_email, r.invitee_name, "calendly");

  // 2. Pre-load existing contact emails + clients-by-domain to dedupe.
  const existingEmails = new Set(
    (
      db
        .prepare(
          "SELECT lower(email) AS e FROM contacts WHERE email IS NOT NULL AND deleted_at IS NULL"
        )
        .all() as Array<{ e: string }>
    ).map((r) => r.e)
  );
  const clientByDomain = new Map<string, string>(); // domain → client id
  for (const r of db
    .prepare(
      "SELECT id, lower(email_domain) AS d FROM clients WHERE email_domain IS NOT NULL AND deleted_at IS NULL"
    )
    .all() as Array<{ id: string; d: string }>) {
    if (r.d) clientByDomain.set(r.d, r.id);
  }

  let clientsCreated = 0;
  let contactsCreated = 0;
  const createdClientIds: string[] = [];
  const createdContactIds: string[] = [];

  const run = db.transaction(() => {
    // 3. Create clients for new non-free-mail domains first (so contacts can link).
    const domainsNeedingClient = new Map<string, Candidate>();
    for (const c of candidates.values()) {
      const domain = c.email.split("@")[1];
      if (!domain || isFreeMailDomain(domain)) continue;
      if (clientByDomain.has(domain)) continue;
      // keep one representative candidate per domain (prefer one with a name)
      const cur = domainsNeedingClient.get(domain);
      if (!cur || (!cur.name && c.name)) domainsNeedingClient.set(domain, c);
    }
    for (const [domain, rep] of domainsNeedingClient) {
      const id = uuid();
      // derive a client name from the domain (e.g. acme.com → "Acme")
      const base = domain.split(".")[0] || domain;
      const name = base.charAt(0).toUpperCase() + base.slice(1);
      db.prepare(
        `INSERT INTO clients (id, name, company, status, website, email_domain, billing_email,
                              notes, deleted_at, created_at, updated_at)
         VALUES (?, ?, NULL, 'prospect', NULL, ?, ?, ?, NULL, ?, ?)`
      ).run(
        id,
        name,
        domain,
        rep.source === "stripe" ? rep.email : null, // billing_email best-guess for stripe domains
        `Imported from ${rep.source} mirror`,
        now,
        now
      );
      clientByDomain.set(domain, id);
      createdClientIds.push(id);
      clientsCreated++;
    }

    // 4. Create contacts for new emails, linking by domain when non-free-mail.
    for (const c of candidates.values()) {
      if (existingEmails.has(c.email)) continue;
      const domain = c.email.split("@")[1];
      const clientId =
        domain && !isFreeMailDomain(domain) ? clientByDomain.get(domain) ?? null : null;
      const id = uuid();
      const name = c.name || c.email.split("@")[0];
      db.prepare(
        `INSERT INTO contacts (id, client_id, name, email, phone, role, source, apollo_id,
                               auto_email_ok, deleted_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, NULL, NULL, ?, NULL, 0, NULL, ?, ?)`
      ).run(id, clientId, name, c.email, c.source, now, now);
      existingEmails.add(c.email);
      createdContactIds.push(id);
      contactsCreated++;
    }
  });
  run();

  return NextResponse.json({
    ok: true,
    scanned: { invoiceEmails: invoiceRows.length, meetingInvitees: meetingRows.length },
    clientsCreated,
    contactsCreated,
    createdClientIds,
    createdContactIds,
  });
}
