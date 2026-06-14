// Demo / sample dataset — a realistic but clearly-fake solo-agency world so the
// owner can try Ryvlo before wiring real connectors. Server-only (better-sqlite3
// is synchronous). Every inserted row id is recorded in `demo_rows` (migration
// v2) so clearDemo() removes EXACTLY what loadDemo() created and nothing else.
//
// Guardrails respected:
//  • This only writes plain data rows (clients/deals/invoices/etc.) and *audit*
//    agent_actions with status 'dry_run' or 'success'+manual — it never calls a
//    connector, never touches the gateway, never flips a policy or kill switch.
//  • Money figures land in the Stripe invoice MIRROR (system of record per #5);
//    booked pipeline lands in `deals`. We never cross-compute.
//  • Clearly fake: names are obvious demos, emails are @*.example.com, the
//    DataSection warns this is for trying things out.
//
// Idempotent: loadDemo() clears any prior demo rows first, so repeated loads
// never duplicate. All timestamps are ISO-8601 UTC, anchored to "now" so the
// 12-week revenue chart, overdue invoices and upcoming meetings all light up.

import { db, uuid } from "@/lib/db";
import { nowIso } from "@/lib/time";

/* ------------------------------------------------------------------ helpers */

const DAY = 24 * 3600 * 1000;

/** ISO string `days` in the past (negative = future). */
function daysAgo(days: number, base = Date.now()): string {
  return new Date(base - days * DAY).toISOString();
}

/** ISO string `hours` from now (negative = past). */
function hoursFromNow(hours: number, base = Date.now()): string {
  return new Date(base + hours * 3600 * 1000).toISOString();
}

/** Track an inserted row so clearDemo() can delete exactly it. */
type Tracker = (table: string, id: string) => void;

/* --------------------------------------------------------------- the loader */

export interface DemoResult {
  inserted: number;
  byTable: Record<string, number>;
}

/**
 * Insert the sample agency dataset in one transaction. Clears any existing demo
 * rows first (idempotent). Returns per-table counts.
 */
export function loadDemo(): DemoResult {
  const run = db.transaction((): DemoResult => {
    // start clean so re-loading never duplicates
    clearDemoInternal();

    const counts: Record<string, number> = {};
    const trackStmt = db.prepare("INSERT INTO demo_rows (table_name, row_id) VALUES (?, ?)");
    const track: Tracker = (table, id) => {
      trackStmt.run(table, id);
      counts[table] = (counts[table] ?? 0) + 1;
    };

    seed(track);

    const inserted = Object.values(counts).reduce((a, b) => a + b, 0);
    return { inserted, byTable: counts };
  });

  return run();
}

/** Delete exactly the rows loadDemo() created — and only those. Returns count. */
export function clearDemo(): { removed: number } {
  const run = db.transaction(() => clearDemoInternal());
  return run();
}

/** True when any demo rows are currently present. */
export function hasDemo(): boolean {
  const row = db.prepare("SELECT COUNT(*) AS n FROM demo_rows").get() as { n: number };
  return row.n > 0;
}

/* ------------------------------------------------------------ clear internal */

// Child-before-parent so FK constraints (foreign_keys = ON) never block a
// delete. Tables not present in a given dataset are simply no-ops.
const DELETE_ORDER: string[] = [
  "agent_actions",
  "agent_runs",
  "error_issues",
  "deployments",
  "automation_runs",
  "automation_scenarios",
  "meetings",
  "payment_links",
  "invoices",
  "notes",
  "tasks",
  "projects",
  "deals",
  "contacts",
  "clients",
];

const PK_COLUMN: Record<string, string> = {
  invoices: "stripe_id",
  payment_links: "stripe_id",
  meetings: "calendly_uri",
  automation_scenarios: "make_id",
  automation_runs: "make_execution_id",
  deployments: "vercel_id",
  error_issues: "sentry_id",
};

// FK links pointing AT a demo-tracked parent table. All FKs are declared bare
// (no ON DELETE) with foreign_keys = ON, so default RESTRICT applies: a REAL
// (untracked) row referencing a demo parent would make the parent DELETE throw
// SQLITE_CONSTRAINT_FOREIGNKEY and roll back the whole clear, leaving demo data
// permanently un-clearable. Before deleting parents we NULL those links on any
// child that is NOT itself a demo row, so the promise to "remove EXACTLY what
// loadDemo created" holds even when the owner attached real records to demo
// entities. Demo children are removed wholesale by DELETE_ORDER, so we only
// touch non-demo rows here.
const PARENT_LINKS: Record<string, Array<{ child: string; column: string }>> = {
  clients: [
    { child: "contacts", column: "client_id" },
    { child: "deals", column: "client_id" },
    { child: "projects", column: "client_id" },
    { child: "tasks", column: "client_id" },
    { child: "invoices", column: "client_id" },
    { child: "meetings", column: "client_id" },
    { child: "automation_scenarios", column: "client_id" },
  ],
  contacts: [
    { child: "deals", column: "contact_id" },
    { child: "meetings", column: "contact_id" },
  ],
  deals: [{ child: "projects", column: "deal_id" }],
  projects: [
    { child: "tasks", column: "project_id" },
    { child: "automation_scenarios", column: "project_id" },
  ],
  agent_runs: [{ child: "agent_actions", column: "run_id" }],
};

/**
 * NULL the linking column on any NON-demo child that references one of these
 * demo parent ids, so the parent DELETE can't hit an FK RESTRICT. Demo children
 * are left alone (they get deleted by DELETE_ORDER); only real rows are unlinked.
 */
function unlinkNonDemoChildren(parentTable: string, parentIds: string[]): void {
  const links = PARENT_LINKS[parentTable];
  if (!links || parentIds.length === 0) return;
  const parentPlaceholders = parentIds.map(() => "?").join(",");
  for (const { child, column } of links) {
    const childPk = PK_COLUMN[child] ?? "id";
    const demoChildIds = (
      db
        .prepare("SELECT row_id FROM demo_rows WHERE table_name = ?")
        .all(child) as Array<{ row_id: string }>
    ).map((r) => r.row_id);
    const notDemoClause =
      demoChildIds.length > 0
        ? ` AND ${childPk} NOT IN (${demoChildIds.map(() => "?").join(",")})`
        : "";
    db.prepare(
      `UPDATE ${child} SET ${column} = NULL
        WHERE ${column} IN (${parentPlaceholders})${notDemoClause}`
    ).run(...parentIds, ...demoChildIds);
  }
}

function clearDemoInternal(): { removed: number } {
  let removed = 0;
  for (const table of DELETE_ORDER) {
    const pk = PK_COLUMN[table] ?? "id";
    const ids = db
      .prepare("SELECT row_id FROM demo_rows WHERE table_name = ?")
      .all(table) as Array<{ row_id: string }>;
    if (ids.length === 0) continue;
    // Detach any REAL child rows before deleting the demo parents (FK RESTRICT).
    unlinkNonDemoChildren(
      table,
      ids.map((r) => r.row_id)
    );
    const del = db.prepare(`DELETE FROM ${table} WHERE ${pk} = ?`);
    for (const { row_id } of ids) {
      const info = del.run(row_id);
      removed += info.changes;
    }
    db.prepare("DELETE FROM demo_rows WHERE table_name = ?").run(table);
  }
  return { removed };
}

/* ------------------------------------------------------------------- seeding */

interface ClientSpec {
  name: string;
  company: string;
  status: "prospect" | "active" | "past";
  domain: string;
  website: string;
  billing: string;
}

// All obviously-fake. Domains are *.example.com so the matcher never confuses
// them with a real client (and free-mail rules don't apply to .example.com).
const CLIENTS: ClientSpec[] = [
  { name: "Marlowe & Finch", company: "Marlowe & Finch Ltd", status: "active", domain: "marlowefinch.example.com", website: "https://marlowefinch.example.com", billing: "ap@marlowefinch.example.com" },
  { name: "Northwind Studio", company: "Northwind Studio", status: "active", domain: "northwind.example.com", website: "https://northwind.example.com", billing: "billing@northwind.example.com" },
  { name: "Brightwater Coffee", company: "Brightwater Coffee Co.", status: "active", domain: "brightwater.example.com", website: "https://brightwater.example.com", billing: "accounts@brightwater.example.com" },
  { name: "Vela Robotics", company: "Vela Robotics Inc.", status: "active", domain: "velarobotics.example.com", website: "https://velarobotics.example.com", billing: "finance@velarobotics.example.com" },
  { name: "Harbor & Pine", company: "Harbor & Pine", status: "prospect", domain: "harborpine.example.com", website: "https://harborpine.example.com", billing: "hello@harborpine.example.com" },
  { name: "Cobalt Fitness", company: "Cobalt Fitness", status: "past", domain: "cobaltfitness.example.com", website: "https://cobaltfitness.example.com", billing: "pay@cobaltfitness.example.com" },
];

function seed(track: Tracker) {
  const now = nowIso();

  // ---- clients ----
  const insClient = db.prepare(
    `INSERT INTO clients (id, name, company, status, website, email_domain, billing_email, notes, created_at, updated_at)
     VALUES (@id, @name, @company, @status, @website, @domain, @billing, @notes, @created, @updated)`,
  );
  const clientIds: Record<string, string> = {};
  CLIENTS.forEach((c, i) => {
    const id = uuid();
    clientIds[c.name] = id;
    insClient.run({
      id,
      name: c.name,
      company: c.company,
      status: c.status,
      website: c.website,
      domain: c.domain,
      billing: c.billing,
      notes: i === 0 ? "Retainer client — monthly automation upkeep." : null,
      created: daysAgo(120 - i * 12),
      updated: now,
    });
    track("clients", id);
  });

  // ---- contacts (1–2 per client) ----
  const insContact = db.prepare(
    `INSERT INTO contacts (id, client_id, name, email, phone, role, source, auto_email_ok, created_at, updated_at)
     VALUES (@id, @client_id, @name, @email, @phone, @role, @source, 0, @created, @updated)`,
  );
  type ContactSpec = { client: string; name: string; email: string; role: string; source: "manual" | "apollo" | "gmail" | "stripe" | "calendly" };
  const CONTACTS: ContactSpec[] = [
    { client: "Marlowe & Finch", name: "Priya Marlowe", email: "priya@marlowefinch.example.com", role: "Founder", source: "gmail" },
    { client: "Marlowe & Finch", name: "Devon Finch", email: "devon@marlowefinch.example.com", role: "Ops Lead", source: "manual" },
    { client: "Northwind Studio", name: "Sasha Lin", email: "sasha@northwind.example.com", role: "Creative Director", source: "apollo" },
    { client: "Brightwater Coffee", name: "Marcus Webb", email: "marcus@brightwater.example.com", role: "Owner", source: "stripe" },
    { client: "Vela Robotics", name: "Hana Okoro", email: "hana@velarobotics.example.com", role: "Head of Growth", source: "apollo" },
    { client: "Vela Robotics", name: "Ben Salt", email: "ben@velarobotics.example.com", role: "Engineering", source: "manual" },
    { client: "Harbor & Pine", name: "Rosa Quinn", email: "rosa@harborpine.example.com", role: "Co-founder", source: "calendly" },
    { client: "Cobalt Fitness", name: "Theo Vance", email: "theo@cobaltfitness.example.com", role: "Manager", source: "manual" },
  ];
  const contactIds: Record<string, string> = {};
  CONTACTS.forEach((c) => {
    const id = uuid();
    contactIds[c.email] = id;
    insContact.run({
      id,
      client_id: clientIds[c.client] ?? null,
      name: c.name,
      email: c.email,
      phone: null,
      role: c.role,
      source: c.source,
      created: daysAgo(90),
      updated: now,
    });
    track("contacts", id);
  });

  // ---- deals (across stages) ----
  const insDeal = db.prepare(
    `INSERT INTO deals (id, client_id, contact_id, title, value_cents, currency, stage, next_step, expected_close, lost_reason, stage_changed_at, created_at, updated_at)
     VALUES (@id, @client_id, @contact_id, @title, @value, 'USD', @stage, @next, @close, @lost, @changed, @created, @updated)`,
  );
  type DealSpec = {
    client: string; contact?: string; title: string; value: number;
    stage: "lead" | "qualified" | "proposal" | "negotiation" | "won" | "lost";
    next: string | null; closeInDays: number | null; lost?: string;
  };
  const DEALS: DealSpec[] = [
    { client: "Harbor & Pine", contact: "rosa@harborpine.example.com", title: "Website + booking flow", value: 1200000, stage: "lead", next: "Send intro deck", closeInDays: 40 },
    { client: "Northwind Studio", contact: "sasha@northwind.example.com", title: "Brand site refresh", value: 850000, stage: "qualified", next: "Scope call Thursday", closeInDays: 21 },
    { client: "Vela Robotics", contact: "hana@velarobotics.example.com", title: "Lead-gen automation buildout", value: 2400000, stage: "proposal", next: "Proposal v2 out", closeInDays: 14 },
    { client: "Brightwater Coffee", contact: "marcus@brightwater.example.com", title: "Loyalty CRM setup", value: 600000, stage: "proposal", next: "Awaiting sign-off", closeInDays: 10 },
    { client: "Marlowe & Finch", contact: "priya@marlowefinch.example.com", title: "Q3 automation retainer", value: 1800000, stage: "negotiation", next: "Agree on scope caps", closeInDays: 7 },
    { client: "Vela Robotics", contact: "ben@velarobotics.example.com", title: "Internal dashboard", value: 950000, stage: "negotiation", next: "Confirm budget", closeInDays: 18 },
    { client: "Marlowe & Finch", contact: "priya@marlowefinch.example.com", title: "Initial CRM migration", value: 1500000, stage: "won", next: null, closeInDays: -30 },
    { client: "Brightwater Coffee", contact: "marcus@brightwater.example.com", title: "POS integration", value: 700000, stage: "won", next: null, closeInDays: -55 },
    { client: "Northwind Studio", contact: "sasha@northwind.example.com", title: "Email campaign sprint", value: 400000, stage: "won", next: null, closeInDays: -12 },
    { client: "Cobalt Fitness", contact: "theo@cobaltfitness.example.com", title: "Membership portal", value: 1100000, stage: "lost", next: null, closeInDays: -20, lost: "Went with in-house build" },
  ];
  const dealIds: Record<string, string> = {};
  DEALS.forEach((d) => {
    const id = uuid();
    dealIds[d.title] = id;
    insDeal.run({
      id,
      client_id: clientIds[d.client] ?? null,
      contact_id: d.contact ? (contactIds[d.contact] ?? null) : null,
      title: d.title,
      value: d.value,
      stage: d.stage,
      next: d.next,
      close: d.closeInDays === null ? null : daysAgo(-d.closeInDays),
      lost: d.lost ?? null,
      changed: daysAgo(Math.floor(Math.random() * 10) + 1),
      created: daysAgo(45),
      updated: now,
    });
    track("deals", id);
  });

  // ---- projects (delivery board) ----
  const insProject = db.prepare(
    `INSERT INTO projects (id, client_id, deal_id, name, type, status, due_date, delivered_at, budget_cents, vercel_project_id, notes, created_at, updated_at)
     VALUES (@id, @client_id, @deal_id, @name, @type, @status, @due, @delivered, @budget, @vercel, @notes, @created, @updated)`,
  );
  type ProjSpec = {
    client: string; deal?: string; name: string;
    type: "crm_setup" | "website" | "automation" | "other";
    status: "planned" | "active" | "review" | "delivered" | "archived";
    dueInDays: number | null; budget: number; vercel?: string; notes?: string;
  };
  const PROJECTS: ProjSpec[] = [
    { client: "Marlowe & Finch", deal: "Q3 automation retainer", name: "Automation upkeep — June", type: "automation", status: "active", dueInDays: 6, budget: 1800000, vercel: "demo-marlowe-auto", notes: "Two scenarios flaky last week — watching." },
    { client: "Vela Robotics", deal: "Lead-gen automation buildout", name: "Lead-gen pipeline", type: "automation", status: "active", dueInDays: 2, budget: 2400000, vercel: "demo-vela-leadgen" },
    { client: "Brightwater Coffee", deal: "Loyalty CRM setup", name: "Loyalty CRM rollout", type: "crm_setup", status: "review", dueInDays: 9, budget: 600000 },
    { client: "Northwind Studio", deal: "Email campaign sprint", name: "Brand site v2", type: "website", status: "delivered", dueInDays: -8, budget: 850000, vercel: "demo-northwind-site" },
    { client: "Marlowe & Finch", deal: "Initial CRM migration", name: "CRM migration", type: "crm_setup", status: "delivered", dueInDays: -28, budget: 1500000 },
  ];
  const projectIds: Record<string, string> = {};
  PROJECTS.forEach((p) => {
    const id = uuid();
    projectIds[p.name] = id;
    const delivered = p.status === "delivered";
    insProject.run({
      id,
      client_id: clientIds[p.client] ?? null,
      deal_id: p.deal ? (dealIds[p.deal] ?? null) : null,
      name: p.name,
      type: p.type,
      status: p.status,
      due: p.dueInDays === null ? null : daysAgo(-p.dueInDays),
      delivered: delivered ? daysAgo(-(p.dueInDays ?? 0)) : null,
      budget: p.budget,
      vercel: p.vercel ?? null,
      notes: p.notes ?? null,
      created: daysAgo(60),
      updated: now,
    });
    track("projects", id);
  });

  // ---- tasks ----
  const insTask = db.prepare(
    `INSERT INTO tasks (id, project_id, client_id, title, details, status, priority, due_at, source, completed_at, created_at, updated_at)
     VALUES (@id, @project_id, @client_id, @title, @details, @status, @priority, @due, @source, @completed, @created, @updated)`,
  );
  type TaskSpec = {
    project?: string; client?: string; title: string;
    status: "todo" | "doing" | "done" | "blocked"; priority: number;
    dueInHours: number | null; source: "manual" | "agent";
  };
  const TASKS: TaskSpec[] = [
    { project: "Lead-gen pipeline", client: "Vela Robotics", title: "Fix failing enrichment scenario", status: "doing", priority: 3, dueInHours: 6, source: "agent" },
    { project: "Lead-gen pipeline", client: "Vela Robotics", title: "QA the new lead webhook", status: "todo", priority: 2, dueInHours: 30, source: "manual" },
    { project: "Automation upkeep — June", client: "Marlowe & Finch", title: "Retry 2 DLQ items", status: "todo", priority: 2, dueInHours: 20, source: "agent" },
    { project: "Loyalty CRM rollout", client: "Brightwater Coffee", title: "Import member list", status: "doing", priority: 2, dueInHours: 48, source: "manual" },
    { project: "Loyalty CRM rollout", client: "Brightwater Coffee", title: "Write welcome email copy", status: "todo", priority: 1, dueInHours: 72, source: "manual" },
    { client: "Harbor & Pine", title: "Send intro deck", status: "todo", priority: 2, dueInHours: 26, source: "manual" },
    { client: "Northwind Studio", title: "Schedule scope call", status: "todo", priority: 1, dueInHours: 50, source: "agent" },
    { project: "Brand site v2", client: "Northwind Studio", title: "Final deploy + handoff", status: "done", priority: 2, dueInHours: -40, source: "manual" },
    { project: "CRM migration", client: "Marlowe & Finch", title: "Verify migrated records", status: "done", priority: 2, dueInHours: -120, source: "manual" },
    { client: "Vela Robotics", title: "Follow up on proposal v2", status: "todo", priority: 3, dueInHours: 4, source: "agent" },
    { project: "Automation upkeep — June", client: "Marlowe & Finch", title: "Blocked on client API key", status: "blocked", priority: 2, dueInHours: 12, source: "manual" },
    { client: "Brightwater Coffee", title: "Chase overdue invoice", status: "todo", priority: 3, dueInHours: 2, source: "agent" },
  ];
  TASKS.forEach((t) => {
    const id = uuid();
    insTask.run({
      id,
      project_id: t.project ? (projectIds[t.project] ?? null) : null,
      client_id: t.client ? (clientIds[t.client] ?? null) : null,
      title: t.title,
      details: null,
      status: t.status,
      priority: t.priority,
      due: t.dueInHours === null ? null : hoursFromNow(t.dueInHours),
      source: t.source,
      completed: t.status === "done" ? daysAgo(2) : null,
      created: daysAgo(14),
      updated: now,
    });
    track("tasks", id);
  });

  // ---- notes (a sample brief + a pinned note) ----
  const insNote = db.prepare(
    `INSERT INTO notes (id, kind, title, body_md, entity_table, entity_id, pinned, created_by, created_at, updated_at)
     VALUES (@id, @kind, @title, @body, @etable, @eid, @pinned, @by, @created, @updated)`,
  );
  const briefId = uuid();
  insNote.run({
    id: briefId,
    kind: "brief",
    title: "Morning brief — sample",
    body: [
      "**Good morning, Jie.** Here's the lay of the land (sample data).",
      "",
      "- **2 invoices overdue** — Brightwater ($6,000) is 11 days late; consider a chase.",
      "- **Vela Robotics** proposal v2 is out; follow-up due today.",
      "- **Lead-gen pipeline** has 1 failing scenario — a fix task is queued.",
      "- 1 meeting on the calendar this week (Harbor & Pine intro).",
      "",
      "Nothing needs your sign-off right now. Dry-run is on, so I'm only preparing.",
    ].join("\n"),
    etable: null,
    eid: null,
    pinned: 0,
    by: "agent",
    created: daysAgo(0.3),
    updated: now,
  });
  track("notes", briefId);

  const noteId = uuid();
  insNote.run({
    id: noteId,
    kind: "note",
    title: "Marlowe retainer — scope",
    body: "Monthly: maintain 3 Make scenarios, weekly health check, one new automation/quarter. Cap at 12h/mo.",
    etable: "clients",
    eid: clientIds["Marlowe & Finch"] ?? null,
    pinned: 1,
    by: "user",
    created: daysAgo(30),
    updated: now,
  });
  track("notes", noteId);

  // ---- invoices (Stripe MIRROR — system of record for money, #5) ----
  // Spread paid_at across the last ~12 weeks so the revenue chart fills in.
  const insInvoice = db.prepare(
    `INSERT INTO invoices (stripe_id, client_id, number, customer_email, status, amount_due_cents, amount_paid_cents, currency, due_date, paid_at, hosted_invoice_url, raw_json, synced_at)
     VALUES (@id, @client_id, @number, @email, @status, @due_cents, @paid_cents, 'usd', @due, @paid, @url, NULL, @synced)`,
  );
  type InvSpec = {
    client: string; email: string; status: "paid" | "open" | "uncollectible";
    cents: number; paidDaysAgo?: number; dueInDays?: number;
  };
  const INVOICES: InvSpec[] = [
    // paid — spread across 12 weeks (revenue chart)
    { client: "Marlowe & Finch", email: "ap@marlowefinch.example.com", status: "paid", cents: 180000, paidDaysAgo: 3 },
    { client: "Northwind Studio", email: "billing@northwind.example.com", status: "paid", cents: 425000, paidDaysAgo: 9 },
    { client: "Brightwater Coffee", email: "accounts@brightwater.example.com", status: "paid", cents: 300000, paidDaysAgo: 16 },
    { client: "Vela Robotics", email: "finance@velarobotics.example.com", status: "paid", cents: 1200000, paidDaysAgo: 23 },
    { client: "Marlowe & Finch", email: "ap@marlowefinch.example.com", status: "paid", cents: 180000, paidDaysAgo: 31 },
    { client: "Northwind Studio", email: "billing@northwind.example.com", status: "paid", cents: 425000, paidDaysAgo: 40 },
    { client: "Vela Robotics", email: "finance@velarobotics.example.com", status: "paid", cents: 600000, paidDaysAgo: 47 },
    { client: "Brightwater Coffee", email: "accounts@brightwater.example.com", status: "paid", cents: 250000, paidDaysAgo: 58 },
    { client: "Marlowe & Finch", email: "ap@marlowefinch.example.com", status: "paid", cents: 180000, paidDaysAgo: 66 },
    { client: "Northwind Studio", email: "billing@northwind.example.com", status: "paid", cents: 400000, paidDaysAgo: 75 },
    // open — one current, one overdue
    { client: "Vela Robotics", email: "finance@velarobotics.example.com", status: "open", cents: 1200000, dueInDays: 9 },
    { client: "Brightwater Coffee", email: "accounts@brightwater.example.com", status: "open", cents: 600000, dueInDays: -11 },
    { client: "Marlowe & Finch", email: "ap@marlowefinch.example.com", status: "open", cents: 180000, dueInDays: -4 },
    // uncollectible — long overdue (past client)
    { client: "Cobalt Fitness", email: "pay@cobaltfitness.example.com", status: "uncollectible", cents: 220000, dueInDays: -75 },
  ];
  INVOICES.forEach((inv, i) => {
    const stripeId = `in_demo_${String(i + 1).padStart(3, "0")}`;
    const paid = inv.status === "paid";
    insInvoice.run({
      id: stripeId,
      client_id: clientIds[inv.client] ?? null,
      number: `DEMO-${1040 + i}`,
      email: inv.email,
      status: inv.status,
      due_cents: inv.cents,
      paid_cents: paid ? inv.cents : 0,
      due: inv.dueInDays !== undefined ? daysAgo(-inv.dueInDays) : daysAgo((inv.paidDaysAgo ?? 0) + 14),
      paid: paid ? daysAgo(inv.paidDaysAgo ?? 0) : null,
      url: null,
      synced: now,
    });
    track("invoices", stripeId);
  });

  // ---- payment links ----
  const insLink = db.prepare(
    `INSERT INTO payment_links (stripe_id, url, active, amount_cents, currency, created_by_action_id, raw_json, synced_at)
     VALUES (@id, @url, @active, @amount, 'usd', NULL, NULL, @synced)`,
  );
  [
    { active: 1, amount: 600000, slug: "loyalty-deposit" },
    { active: 1, amount: 180000, slug: "retainer-june" },
    { active: 0, amount: 250000, slug: "old-pos-setup" },
  ].forEach((l, i) => {
    const id = `plink_demo_${String(i + 1).padStart(3, "0")}`;
    insLink.run({
      id,
      url: `https://buy.stripe.example.com/demo/${l.slug}`,
      active: l.active,
      amount: l.amount,
      synced: now,
    });
    track("payment_links", id);
  });

  // ---- meetings (Calendly MIRROR — system of record for meetings) ----
  const insMeeting = db.prepare(
    `INSERT INTO meetings (calendly_uri, name, status, start_time, end_time, invitee_name, invitee_email, contact_id, client_id, location_json, reschedule_url, cancel_url, raw_json, synced_at)
     VALUES (@uri, @name, @status, @start, @end, @iname, @iemail, @contact_id, @client_id, NULL, NULL, NULL, NULL, @synced)`,
  );
  type MtgSpec = {
    name: string; status: "active" | "canceled"; startInHours: number; durMin: number;
    invitee: string; email: string; contact?: string; client?: string;
  };
  const MEETINGS: MtgSpec[] = [
    { name: "Intro call", status: "active", startInHours: 26, durMin: 30, invitee: "Rosa Quinn", email: "rosa@harborpine.example.com", contact: "rosa@harborpine.example.com", client: "Harbor & Pine" },
    { name: "Proposal review", status: "active", startInHours: 50, durMin: 45, invitee: "Hana Okoro", email: "hana@velarobotics.example.com", contact: "hana@velarobotics.example.com", client: "Vela Robotics" },
    { name: "Loyalty CRM check-in", status: "active", startInHours: 96, durMin: 30, invitee: "Marcus Webb", email: "marcus@brightwater.example.com", contact: "marcus@brightwater.example.com", client: "Brightwater Coffee" },
    { name: "Scope call", status: "active", startInHours: 8, durMin: 30, invitee: "Sasha Lin", email: "sasha@northwind.example.com", contact: "sasha@northwind.example.com", client: "Northwind Studio" },
    { name: "Kickoff", status: "canceled", startInHours: -48, durMin: 30, invitee: "Theo Vance", email: "theo@cobaltfitness.example.com", contact: "theo@cobaltfitness.example.com", client: "Cobalt Fitness" },
    { name: "Quarterly review", status: "active", startInHours: 30, durMin: 60, invitee: "Priya Marlowe", email: "priya@marlowefinch.example.com", contact: "priya@marlowefinch.example.com", client: "Marlowe & Finch" },
  ];
  MEETINGS.forEach((m, i) => {
    const uri = `https://api.calendly.example.com/scheduled_events/demo-${String(i + 1).padStart(3, "0")}`;
    insMeeting.run({
      uri,
      name: m.name,
      status: m.status,
      start: hoursFromNow(m.startInHours),
      end: hoursFromNow(m.startInHours + m.durMin / 60),
      iname: m.invitee,
      iemail: m.email,
      contact_id: m.contact ? (contactIds[m.contact] ?? null) : null,
      client_id: m.client ? (clientIds[m.client] ?? null) : null,
      synced: now,
    });
    track("meetings", uri);
  });

  // ---- automation scenarios + runs (Make / Ops) ----
  const insScenario = db.prepare(
    `INSERT INTO automation_scenarios (make_id, name, is_active, project_id, client_id, raw_json, synced_at)
     VALUES (@id, @name, @active, @project_id, @client_id, NULL, @synced)`,
  );
  const SCENARIOS = [
    { name: "Lead enrichment → CRM", active: 1, project: "Lead-gen pipeline", client: "Vela Robotics" },
    { name: "Invoice reminder cadence", active: 1, project: "Automation upkeep — June", client: "Marlowe & Finch" },
    { name: "New-member welcome", active: 1, project: "Loyalty CRM rollout", client: "Brightwater Coffee" },
  ];
  const scenarioIds: Record<string, string> = {};
  SCENARIOS.forEach((s, i) => {
    const id = `make_demo_${String(i + 1).padStart(3, "0")}`;
    scenarioIds[s.name] = id;
    insScenario.run({
      id,
      name: s.name,
      active: s.active,
      project_id: s.project ? (projectIds[s.project] ?? null) : null,
      client_id: s.client ? (clientIds[s.client] ?? null) : null,
      synced: now,
    });
    track("automation_scenarios", id);
  });

  const insRun = db.prepare(
    `INSERT INTO automation_runs (make_execution_id, scenario_id, status, started_at, finished_at, operations, dlq_id, raw_json, synced_at)
     VALUES (@id, @scenario_id, @status, @started, @finished, @ops, @dlq, NULL, @synced)`,
  );
  type RunSpec = { scenario: string; status: "success" | "warning" | "error" | "incomplete"; startedHoursAgo: number; ops: number; dlq?: boolean };
  const RUNS: RunSpec[] = [
    { scenario: "Lead enrichment → CRM", status: "error", startedHoursAgo: 3, ops: 14, dlq: true },
    { scenario: "Lead enrichment → CRM", status: "success", startedHoursAgo: 9, ops: 22 },
    { scenario: "Invoice reminder cadence", status: "warning", startedHoursAgo: 5, ops: 8, dlq: true },
    { scenario: "Invoice reminder cadence", status: "success", startedHoursAgo: 28, ops: 11 },
    { scenario: "New-member welcome", status: "success", startedHoursAgo: 2, ops: 6 },
  ];
  RUNS.forEach((r, i) => {
    const id = `exec_demo_${String(i + 1).padStart(3, "0")}`;
    const started = hoursFromNow(-r.startedHoursAgo);
    insRun.run({
      id,
      scenario_id: scenarioIds[r.scenario] ?? null,
      status: r.status,
      started,
      finished: new Date(Date.parse(started) + 90 * 1000).toISOString(),
      ops: r.ops,
      dlq: r.dlq ? `dlq_demo_${i + 1}` : null,
      synced: now,
    });
    track("automation_runs", id);
  });

  // ---- deployments (Vercel / Ops) ----
  const insDeploy = db.prepare(
    `INSERT INTO deployments (vercel_id, project_id_vercel, project_name, state, url, branch, commit_message, created_at_vercel, ready_at, redeployed_by_action_id, raw_json, synced_at)
     VALUES (@id, @pid, @name, @state, @url, 'main', @msg, @created, @ready, NULL, NULL, @synced)`,
  );
  type DepSpec = { project: string; pid: string; state: "READY" | "ERROR" | "BUILDING"; msg: string; agoH: number };
  const DEPLOYS: DepSpec[] = [
    { project: "demo-vela-leadgen", pid: "demo-vela-leadgen", state: "ERROR", msg: "fix: enrichment payload mapping", agoH: 3 },
    { project: "demo-northwind-site", pid: "demo-northwind-site", state: "READY", msg: "chore: ship brand site v2", agoH: 30 },
    { project: "demo-marlowe-auto", pid: "demo-marlowe-auto", state: "READY", msg: "feat: weekly health digest", agoH: 50 },
    { project: "demo-vela-leadgen", pid: "demo-vela-leadgen", state: "BUILDING", msg: "retry: enrichment hotfix", agoH: 0.5 },
  ];
  DEPLOYS.forEach((d, i) => {
    const id = `dpl_demo_${String(i + 1).padStart(3, "0")}`;
    const created = hoursFromNow(-d.agoH);
    insDeploy.run({
      id,
      pid: d.pid,
      name: d.project,
      state: d.state,
      url: `https://${d.project}.vercel.app`,
      msg: d.msg,
      created,
      ready: d.state === "READY" ? new Date(Date.parse(created) + 80 * 1000).toISOString() : null,
      synced: now,
    });
    track("deployments", id);
  });

  // ---- error issues (Sentry / Ops) ----
  const insIssue = db.prepare(
    `INSERT INTO error_issues (sentry_id, project_slug, title, culprit, level, status, event_count, user_count, first_seen, last_seen, permalink, acked_by_action_id, raw_json, synced_at)
     VALUES (@id, @slug, @title, @culprit, @level, @status, @events, @users, @first, @last, @perma, NULL, NULL, @synced)`,
  );
  type IssueSpec = { slug: string; title: string; culprit: string; level: string; status: string; events: number; users: number };
  const ISSUES: IssueSpec[] = [
    { slug: "demo-vela-leadgen", title: "TypeError: cannot read 'email' of undefined", culprit: "enrich/mapContact", level: "error", status: "unresolved", events: 37, users: 4 },
    { slug: "demo-vela-leadgen", title: "TimeoutError: webhook took >10s", culprit: "webhooks/leadIn", level: "warning", status: "unresolved", events: 6, users: 2 },
    { slug: "demo-northwind-site", title: "Hydration mismatch on /pricing", culprit: "app/pricing/page", level: "warning", status: "resolved", events: 12, users: 9 },
  ];
  ISSUES.forEach((s, i) => {
    const id = `sentry_demo_${String(i + 1).padStart(3, "0")}`;
    insIssue.run({
      id,
      slug: s.slug,
      title: s.title,
      culprit: s.culprit,
      level: s.level,
      status: s.status,
      events: s.events,
      users: s.users,
      first: daysAgo(6),
      last: hoursFromNow(-2),
      perma: `https://sentry.example.com/issues/${id}`,
      synced: now,
    });
    track("error_issues", id);
  });

  // ---- a couple of audit rows (agent_actions) so the Activity feed isn't empty ----
  // These are AUDIT rows only — no connector was called. One prepared refund
  // (prepare-only forever, #7) and one dry-run draft. status reflects reality.
  const insRun2 = db.prepare(
    `INSERT INTO agent_runs (id, conversation_id, trigger, prompt, status, model, num_turns, started_at, finished_at, summary)
     VALUES (@id, NULL, 'morning_brief', NULL, 'succeeded', 'opus', 4, @started, @finished, @summary)`,
  );
  const runId = uuid();
  insRun2.run({
    id: runId,
    started: daysAgo(0.3),
    finished: daysAgo(0.29),
    summary: "Sample morning brief: flagged 2 overdue invoices and a failing scenario.",
  });
  track("agent_runs", runId);

  const insAction = db.prepare(
    `INSERT INTO agent_actions (id, run_id, action_type, status, actor, summary, input_json, result_json, error, amount_cents, currency, recipient, entity_ref, scope_key, undo_type, undo_json, undone_at, created_at, finished_at)
     VALUES (@id, @run_id, @type, @status, @actor, @summary, @input, @result, NULL, @amount, @currency, @recipient, @entity, NULL, @undo, NULL, NULL, @created, @finished)`,
  );
  type ActSpec = {
    type: "gmail_create_draft" | "stripe_refund_prep" | "sentry_ack_issue" | "stripe_create_payment_link" | "local_create";
    status: "success" | "dry_run";
    summary: string; amount?: number; recipient?: string; entity?: string;
    undo: "none" | "api_call" | "manual_note"; agoH: number;
  };
  const ACTIONS: ActSpec[] = [
    { type: "stripe_refund_prep", status: "success", summary: "Prepared a $300 refund for Brightwater (overpayment) — review before sending.", amount: 30000, recipient: "accounts@brightwater.example.com", entity: "invoice:in_demo_003", undo: "manual_note", agoH: 5 },
    { type: "gmail_create_draft", status: "dry_run", summary: "Drafted an overdue-invoice chase to Brightwater Coffee.", recipient: "accounts@brightwater.example.com", entity: "invoice:in_demo_012", undo: "none", agoH: 4 },
    { type: "sentry_ack_issue", status: "success", summary: "Acknowledged a hydration warning on Northwind's pricing page.", entity: "sentry:sentry_demo_003", undo: "api_call", agoH: 26 },
    { type: "stripe_create_payment_link", status: "dry_run", summary: "Prepared a $1,800 retainer payment link for Marlowe & Finch.", amount: 180000, entity: "deal:retainer", undo: "none", agoH: 28 },
    { type: "local_create", status: "success", summary: "Created a follow-up task for the Vela proposal.", entity: "task:demo", undo: "none", agoH: 3 },
  ];
  ACTIONS.forEach((a, i) => {
    const id = uuid();
    const created = hoursFromNow(-a.agoH);
    insAction.run({
      id,
      run_id: i === 0 || i === 1 ? runId : null,
      type: a.type,
      status: a.status,
      actor: "agent",
      summary: a.summary,
      input: null,
      result: null,
      amount: a.amount ?? null,
      currency: a.amount ? "usd" : null,
      recipient: a.recipient ?? null,
      entity: a.entity ?? null,
      undo: a.undo,
      created,
      finished: created,
    });
    track("agent_actions", id);
  });
}
