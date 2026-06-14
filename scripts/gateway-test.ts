// Standalone gateway smoke test. RELATIVE imports only (no @/) so it runs under
// plain tsx without Next's path resolution. Seeds 'gwtest-' rows, exercises every
// guardrail branch, and cleans up. Run: npm run gateway-test
//
// Asserts: kill-switch deny · disabled-type deny · cap-exceeded deny · cooldown
// deny · wrong-currency deny · audit-row-exists-before-failed-exec · dry-run
// logs-not-executes · undo round-trip (local_restore). Prints PASS/FAIL per case;
// exits 1 on any FAIL.

import { db, uuid } from "../lib/db";
import { execute, undo, withRunContext, type ExecuteCtx } from "../lib/agent/gateway";

let failures = 0;
const results: string[] = [];

function check(name: string, ok: boolean, detail = ""): void {
  results.push(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  — ${detail}` : ""}`);
  if (!ok) failures++;
}

// ---- settings helpers (operate directly on the SQLite the gateway reads) ----

function setSetting(key: string, value: string): void {
  db.prepare(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  ).run(key, value);
}
function getSetting(key: string): string | undefined {
  return (db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined)
    ?.value;
}

// ---- snapshot + restore real settings/policies we mutate ----

const SAVED = {
  kill: getSetting("kill_switch"),
  dry: getSetting("dry_run"),
  currency: getSetting("default_currency"),
  moneyDay: getSetting("money_max_per_day_cents"),
};

function restoreSettings(): void {
  if (SAVED.kill !== undefined) setSetting("kill_switch", SAVED.kill);
  if (SAVED.dry !== undefined) setSetting("dry_run", SAVED.dry);
  if (SAVED.currency !== undefined) setSetting("default_currency", SAVED.currency);
  if (SAVED.moneyDay !== undefined) setSetting("money_max_per_day_cents", SAVED.moneyDay);
}

function cleanup(): void {
  db.prepare("DELETE FROM agent_actions WHERE summary LIKE 'gwtest-%' OR entity_ref LIKE 'gwtest-%'").run();
  // Denials now write a 'blocked' audit row (so the live-feed chip correlates
  // correctly). Those carry the deny reason as their summary (not 'gwtest-%'),
  // so sweep the blocked rows this test triggers, scoped to its action types.
  db.prepare(
    `DELETE FROM agent_actions
      WHERE status = 'blocked' AND run_id IS NULL
        AND action_type IN ('local_create','local_update','gmail_send_email','stripe_create_payment_link','sentry_ack_issue')`
  ).run();
  db.prepare("DELETE FROM tasks WHERE id LIKE 'gwtest-%' OR title LIKE 'gwtest-%'").run();
  restoreSettings();
}

// A trivial exec that records whether it actually ran.
function makeExec(state: { ran: boolean }): ExecuteCtx["exec"] {
  return async () => {
    state.ran = true;
    return { summary: "gwtest- executed", externalId: "gwtest-ext" };
  };
}

async function main(): Promise<void> {
  cleanup(); // start clean

  // Baseline: switch off, dry-run off, USD, generous money cap.
  setSetting("kill_switch", "off");
  setSetting("dry_run", "off");
  setSetting("default_currency", "USD");
  setSetting("money_max_per_day_cents", "1000000");

  // ---- 1. kill-switch deny ----
  setSetting("kill_switch", "on");
  {
    const s = { ran: false };
    const g = await execute({
      actionType: "local_create",
      summary: "gwtest-kill",
      exec: makeExec(s),
    });
    check("kill-switch deny", g.denied === true && g.status === "blocked" && !s.ran, g.reason);
  }
  setSetting("kill_switch", "off");

  // ---- 2. disabled-type deny ----
  // Explicitly disable an action for this check (don't rely on a seed default —
  // policy defaults change, e.g. Phase 2 enablement). Restore it after.
  {
    const prev = db
      .prepare("SELECT enabled FROM action_policies WHERE action_type = 'gmail_send_email'")
      .get() as { enabled: number } | undefined;
    db.prepare("UPDATE action_policies SET enabled = 0 WHERE action_type = 'gmail_send_email'").run();
    const s = { ran: false };
    const g = await execute({
      actionType: "gmail_send_email",
      summary: "gwtest-disabled",
      exec: makeExec(s),
    });
    check("disabled-type deny", g.denied === true && !s.ran, g.reason);
    db.prepare("UPDATE action_policies SET enabled = ? WHERE action_type = 'gmail_send_email'").run(
      prev?.enabled ?? 1,
    );
  }

  // ---- 3. cap-exceeded deny ----
  // Temporarily set local_create max_per_day to 0 → any attempt is over cap.
  const prevCap = db
    .prepare("SELECT max_per_day FROM action_policies WHERE action_type = 'local_create'")
    .get() as { max_per_day: number } | undefined;
  db.prepare(
    "UPDATE action_policies SET max_per_day = 0 WHERE action_type = 'local_create'"
  ).run();
  {
    const s = { ran: false };
    const g = await execute({
      actionType: "local_create",
      summary: "gwtest-cap",
      exec: makeExec(s),
    });
    check("cap-exceeded deny", g.denied === true && !s.ran, g.reason);
  }
  if (prevCap) {
    db.prepare("UPDATE action_policies SET max_per_day = ? WHERE action_type = 'local_create'").run(
      prevCap.max_per_day
    );
  }

  // ---- 4. cooldown deny ----
  // Insert a recent success for an entity, then attempt the same action_type+entity.
  const coolEntity = "gwtest-invoice:cool1";
  db.prepare(
    `INSERT INTO agent_actions (id, action_type, status, actor, summary, entity_ref, created_at)
     VALUES (?, 'sentry_ack_issue', 'success', 'agent', 'gwtest-prior', ?, ?)`
  ).run(uuid(), coolEntity, new Date().toISOString());
  {
    const s = { ran: false };
    const g = await execute({
      actionType: "sentry_ack_issue",
      summary: "gwtest-cooldown",
      entityRef: coolEntity,
      cooldownBusinessDays: 3,
      exec: makeExec(s),
    });
    check("cooldown deny", g.denied === true && !s.ran, g.reason);
  }

  // ---- 5. wrong-currency deny ----
  {
    const s = { ran: false };
    const g = await execute({
      actionType: "stripe_create_payment_link",
      summary: "gwtest-currency",
      amountCents: 1000,
      currency: "EUR", // ≠ default USD
      exec: makeExec(s),
    });
    check("wrong-currency deny", g.denied === true && !s.ran, g.reason);
  }

  // ---- 6. audit-row-exists-before-failed-exec ----
  // exec throws; the pending row must have been inserted BEFORE the throw and
  // then marked 'error' (never lost).
  {
    const marker = `gwtest-failrow-${uuid().slice(0, 8)}`;
    const g = await execute({
      actionType: "local_update",
      summary: marker,
      exec: async () => {
        throw new Error("gwtest- boom");
      },
    });
    const row = db
      .prepare("SELECT status FROM agent_actions WHERE summary = ?")
      .get(`Failed: gwtest- boom`) as { status: string } | undefined;
    // The summary gets rewritten to "Failed: …" on error; match by the action id.
    const byId = g.actionId
      ? (db.prepare("SELECT status FROM agent_actions WHERE id = ?").get(g.actionId) as
          | { status: string }
          | undefined)
      : undefined;
    void row;
    check(
      "audit-row-exists-before-failed-exec",
      g.status === "error" && byId?.status === "error",
      `actionId=${g.actionId} status=${byId?.status}`
    );
    // tidy this marker row
    if (g.actionId) db.prepare("DELETE FROM agent_actions WHERE id = ?").run(g.actionId);
  }

  // ---- 7. dry-run logs-not-executes ----
  setSetting("dry_run", "on");
  {
    const s = { ran: false };
    const g = await execute({
      actionType: "local_create",
      summary: "gwtest-dryrun",
      exec: makeExec(s),
    });
    const ok =
      g.status === "dry_run" &&
      !s.ran &&
      g.summary.startsWith("DRY RUN") &&
      g.actionId != null;
    const row = g.actionId
      ? (db.prepare("SELECT status FROM agent_actions WHERE id = ?").get(g.actionId) as
          | { status: string }
          | undefined)
      : undefined;
    check("dry-run logs-not-executes", ok && row?.status === "dry_run", `summary=${g.summary}`);
    if (g.actionId) db.prepare("DELETE FROM agent_actions WHERE id = ?").run(g.actionId);
  }
  setSetting("dry_run", "off");

  // ---- 8. undo round-trip (local_restore) ----
  // Create a real task via the gateway with a local_restore undo, then undo it
  // and confirm the row is soft-deleted.
  {
    const taskId = `gwtest-${uuid()}`;
    const now = new Date().toISOString();
    const runId = uuid();
    db.prepare(
      "INSERT INTO agent_runs (id, trigger, status, started_at) VALUES (?, 'manual', 'running', ?)"
    ).run(runId, now);

    const g = await withRunContext(runId, () =>
      execute({
        actionType: "local_create",
        summary: "gwtest-undo-task",
        exec: async () => {
          db.prepare(
            `INSERT INTO tasks (id, title, status, priority, source, created_at, updated_at)
             VALUES (?, 'gwtest-undo', 'todo', 1, 'agent', ?, ?)`
          ).run(taskId, now, now);
          return { externalId: taskId, summary: "gwtest- created task" };
        },
        undo: { kind: "local_restore", table: "tasks", id: taskId, prev: { __created: true } },
      })
    );

    const beforeUndo = db
      .prepare("SELECT deleted_at FROM tasks WHERE id = ?")
      .get(taskId) as { deleted_at: string | null } | undefined;

    const u = g.actionId ? await undo(g.actionId) : { ok: false, message: "no actionId" };

    const afterUndo = db
      .prepare("SELECT deleted_at FROM tasks WHERE id = ?")
      .get(taskId) as { deleted_at: string | null } | undefined;
    const actionRow = g.actionId
      ? (db.prepare("SELECT status FROM agent_actions WHERE id = ?").get(g.actionId) as
          | { status: string }
          | undefined)
      : undefined;

    const ok =
      g.status === "success" &&
      beforeUndo?.deleted_at == null &&
      u.ok === true &&
      afterUndo?.deleted_at != null &&
      actionRow?.status === "undone";
    check("undo round-trip (local_restore)", ok, u.message);

    // tidy
    db.prepare("DELETE FROM tasks WHERE id = ?").run(taskId);
    if (g.actionId) db.prepare("DELETE FROM agent_actions WHERE id = ?").run(g.actionId);
    db.prepare("DELETE FROM agent_runs WHERE id = ?").run(runId);
  }

  cleanup();
}

main()
  .then(() => {
    for (const line of results) console.log(line);
    console.log(`\n${failures === 0 ? "ALL PASS" : `${failures} FAILED`}`);
    process.exit(failures === 0 ? 0 : 1);
  })
  .catch((e) => {
    console.error("gateway-test crashed:", e);
    try {
      cleanup();
    } catch {
      /* ignore */
    }
    process.exit(1);
  });
